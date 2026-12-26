# Security strategy & GitHub sync strategy

## Part A — Security strategy

### 1. Threat model (single-user local-first app)

| Threat | Mitigation |
| --- | --- |
| Malicious content in imported Markdown/HTML | No raw HTML node in the editor schema; import parses Markdown to fixed node/mark set; unknown nodes rejected or mapped; never `dangerouslySetInnerHTML` on user content |
| Uploaded file attack (XSS via SVG, MIME spoofing, zip bomb) | Allow-list MIME by magic bytes (PNG, JPEG, WebP, GIF, PDF); SVG rejected by default (can contain scripts); size limits; images rendered through blob URLs, PDFs via `<iframe sandbox>` / download |
| Token leakage | Token never written to IndexedDB, localStorage, exports, backups, logs, or repositories; Tauri: OS keychain; web: HttpOnly server session (FastAPI gateway); redaction in error messages |
| Accidental publish of private notes | Linking a repo carries visibility; before first push to a **public** repo require explicit confirmation dialog; default `private` when creating repos; never push `settings`, tokens or outbox files |
| Data loss | Dexie transactions; trash instead of hard delete; autosave with error surfacing; backups; GitHub history |
| Sync clobbering remote work | Three-way hash comparison per page; conflicts block until explicit choice; GitHub 409 handled as conflict, not retry-overwrite |
| Secrets in repo | Repo content is strictly the notebook layout; a test scans exported/serialized artifacts and repo payloads for token-like strings and `settings`/`outbox` names |
| Path traversal in imported notebook paths | Slug + path validation: reject `..`, absolute paths, backslashes, control chars; only `[a-z0-9-_./]` under `chapters/` and `assets/` |
| Dependency supply chain | Lockfile committed, minimal deps, `npm audit` in CI, no postinstall scripts trusted blindly |
| XSS via Mermaid/KaTeX | Mermaid `securityLevel: 'strict'`; KaTeX `trust: false` (`\href` disabled or restricted), no `html` extension enabled by default |
| CSRF (gateway) | SameSite=Lax cookie + `X-CSRF-Token`; state-changing routes require it |
| Denial of service (large docs) | Size caps on docs (5 MB JSON), assets quota warning at 80% of IndexedDB estimate, pagination in tree rendering |

### 2. Permissions & access control

- Local app: single user; OS-level protection only (device encryption). No app login required offline.
- Gateway (Phase 3): session-scoped access to the user's own GitHub; no multi-tenant data shared.
- GitHub scopes: request `public_repo` when only public repos are needed; request `repo` only if the
  user selects/creates private repos (device flow scope is fixed per request — the UI explains the
  difference and lets the user pick "public only" vs "include private" before the OAuth flow).
- AI features (Phase 4): per-notebook opt-in flag; sending any page content requires a confirmation
  showing what will be sent; default OFF.

### 3. Input validation & sanitization

- Zod schemas at every boundary: notebook/item/doc/asset input, import files, settings, backup archives.
- Markdown import: parse with a strict AST (marked/micromark tokenizer → mapped to schema); strip
  scripts, event handlers, `javascript:` URLs; allow `https`, `http`, `mailto`, internal `#` anchors.
- Docs validated against a JSON-schema-like node allow-list before render and before save.
- Asset validation: magic-byte sniff (PNG `89 50 4E 47`, JPEG `FF D8 FF`, GIF `47 49 46 38`, WebP
  `RIFF…WEBP`, PDF `%PDF-`); reject mismatched declared MIME; cap sizes (image 10 MB, PDF 25 MB).
- Notebook paths/slugs sanitized (lowercase, diacritics folded, `[a-z0-9-]`, max 60 chars, collision
  suffix `-2`).

### 4. Data protection

- No telemetry by default. No third-party scripts in MVP.
- CSP in Next.js config: `default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'`
  (adjusted as needed for Next dev).
- Backups: user-initiated download; warn that backups contain all content in plain JSON (base64 assets).

---

## Part B — GitHub sync strategy

### 1. Canonical vs projection

- **Canonical:** `PageDoc` JSON (`chapters/<slug>/<page>.json`, `notebook.json`).
- **Projection:** `chapters/<slug>/<page>.md` (GFM) + `README.md` index, regenerated from JSON on every push.
- Pull direction: the sync engine reads `*.json` as truth. During **import** of a foreign repo, if
  only `*.md` exists, it is parsed into a doc with the lossy-importer; if both exist, JSON wins and a
  warning notes that Markdown was stale.

### 2. Per-page sync state

Local `syncBase` per linked notebook: map `itemId → {path, contentHash, remoteSha}` captured after
the last successful sync. Also `notebook.json` hash.

### 3. Sync algorithm (manual or auto)

1. If offline or no token → schedule (`outbox` retained), status `offline-queued`.
2. Ensure notebook metadata in repo: create `notebook.json` if absent (or import if repo non-empty
   and not linked).
3. Fetch remote tree for `path` and each remote file's sha.
4. For each page/chapter present locally or remotely compute:
   - `localHash` (current), `baseHash` (last sync), `remoteHash` (remote JSON content hash).
   - Cases:
     - `local == base == remote` → nothing.
     - `local != base`, `remote == base` → **push** (write json + md + new assets).
     - `local == base`, `remote != base` → **pull** (apply remote doc, asset, metadata).
     - `local != base`, `remote != base`, `local == remote` → already converged, update base.
     - both changed and differ → **conflict** (record `conflicts` row with local doc + remote doc + base; do NOT push that page).
     - only local exists → push; only remote exists → pull (new page).
     - local trashed, remote unchanged → push deletion (delete json + md); remote changed → conflict.
5. Push changes as individual `PUT /contents` calls grouped into one commit by using the Git Data
   API (create blob/tree/commit) where volume warrants; commit message summarises counts.
6. Assets: push `assets/<slug>-<hash8>.<ext>`; already-present path → skip. The `assets` manifest in
   `notebook.json` (schemaVersion 2, `assetId → path/hash`) lets a pull download remote-only assets,
   validate magic bytes/size/hash and store them in IndexedDB under the same assetId (implemented;
   see `syncEngine.ts`). A tampered asset aborts the sync with a VALIDATION error instead of being
   stored. Files larger than 900 KiB are uploaded through the Git Blobs API (`putLargeFile`) with a
   sha precondition, avoiding the Contents API 1 MB limit; concurrent changes surface as CONFLICT.
   Fresh-device rule: a notebook that never synced and has no live items pulls the remote structure
   instead of reporting a metadata conflict.
7. Update `syncBase` only for files successfully pushed/pulled; store `lastCommitSha`.
8. Return `SyncReport { pushed, pulled, conflicts, lossyReport }`; UI shows summary toast.

Never: force-push, delete remote files not represented locally without a prior pull, or push over a
remote that changed since the tree was fetched (GitHub's sha precondition returns 409 → conflict).

### 4. Conflict resolution

- UI lists conflicts with Local vs Remote preview.
- **Keep local**: push local doc over remote sha (explicit user action) → new commit.
- **Use remote**: replace local doc with remote doc (outbox entry cleared).
- **Keep both**: local page stays; remote content saved as a new page `"<title> (conflict <date>)"`.
- Resolution writes an outbox/operation record and completes sync; conflicts table row deleted.

### 5. Offline operation queue

- Every mutating repository operation (saveDoc, create/update/move/trash item, notebook meta,
  asset put) appends an `outbox` row `{seq, op, notebookId, itemId, payload, createdAt}` in the same
  Dexie transaction.
- On reconnect/sync, outbox is replayed in `seq` order to build the push set, then sync algorithm
  runs. Successfully synced ops are removed; failed ops stay with `lastError`.
- Deduplication: multiple `doc.update` for one page collapse to the latest doc at replay time.

### 6. Version history & restore

- History: `GET /repos/{o}/{r}/commits?path=<notebookPath>` listed in the Sync panel.
- Restore page (`restorePageFromCommit`): validate the 40/64-hex sha, read `notebook.json` at that
  commit to locate the page path, fetch `<path>.json`, validate the document, save a new local
  revision (+ outbox `doc.update`) and restore title/tags; the next sync pushes it as a new commit
  (history stays append-only). Notebook metadata conflicts are stored as ConflictRecords with
  `itemId: "notebook"` and resolved with keep-local / use-remote (keep-both is rejected).

### 7. Public repo guard

- `sync.checkPublishGuard(notebook)`: if repo `private === false` and there is content to push and
  `confirmedPublicPublish !== true`, sync stops and returns `needsPublicConfirmation`; UI shows the
  dialog; user confirms → store confirmation per notebook+repo (reset if repo changes) → retry.

### 8. Lossy-projection report

Computed by `renderMarkdown(doc)` returning `{markdown, lossy: LossyNote[]}`. Known losses:

| Construct | Markdown representation | Reported |
| --- | --- | --- |
| text color / highlight | dropped | yes |
| font family / size | dropped | yes |
| block alignment / line-height / spacing | dropped | yes |
| image width/alignment | dropped (caption → italic line) | yes |
| callout type | `> [!WARNING]` style blockquote (GFM alert) | partial |
| definition block | `**Term** — definition` list | partial |
| math block | `$$…$$` (GitHub renders) | no |
| mermaid | ```` ```mermaid ```` fence (GitHub renders) | no |
| footnotes | GFM footnotes `[^1]` | no |
| page wiki-links | `[title](relative.md)` | no |

The report is surfaced in the sync toast and in the export dialog before/after export.

### 9. Test strategy for sync

- Unit: conflict decision table (all cases above), outbox replay ordering/dedup, markdown projection
  + lossy report, path/slug validation, public-publish guard.
- Integration: in-memory `GitHubTransport` fake that models a repository tree + commits; scenario
  tests: push, pull, delete, conflict → keep local/remote/both, offline queue then reconnect.
- E2E (later, real network optional): against a dedicated test repo with a token from env; skipped
  when absent. Never use a user's real notes repo in CI.
