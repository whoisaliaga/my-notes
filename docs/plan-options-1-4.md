# Implementation plan — Options 1–4

Scope: (1) GitHub sync UI + portability/export, (2) knowledge links (wiki links, backlinks,
graph, tags, find/replace), (3) editor quality-of-life, (4) academic references.
Out of scope for this plan: AI assistant, semantic search, real-time collaboration, macOS/Windows
bundles (Phase 4 / later).

Effort unit: **S** ≈ 1 reviewable commit slice (≤ ~400 authored lines), **M** ≈ 2 slices,
**L** ≈ 3–4 slices. Every slice: tests first (RED→GREEN), browser smoke, `pnpm typecheck`,
`pnpm test`, `pnpm build`; desktop-affecting slices also `pnpm desktop:build`; commit on `main`
and push to `origin` (no GitHub Actions workflows).

---

## Global data-model changes (foundation, do first where needed)

| Migration | Change | Used by |
| --- | --- | --- |
| Dexie v2 | `links` table: `{id: fromItemId+toItemId+kind, fromItemId, toItemId, kind: "wiki"\|"link"\|"citation", createdAt}` + index `toItemId`, `fromItemId`; upgrade reindexes all existing docs | Option 2, 4 |
| Dexie v3 | `references` table: `{id, type, title, authors[], year, venue, doi, url, bibtexKey, rawBibtex, tags[], createdAt, updatedAt}` | Option 4 |
| Settings | add `editorFontFamily`, `editorFontSize`, `editorLineHeight`, `sectionNumbering`, `autoSyncMode`, `syncIntervalMinutes` (defaults in `DEFAULT_SETTINGS`; `getSettings()` merges defaults so no migration needed) | Option 1, 3 |
| Repo layout v2 | `notebook.json.schemaVersion = 2` adds `assets: {assetId: path}[]` manifest; importer/sync accepts v1 and v2 (v1 = no remote asset map) | Option 1 |
| Doc JSON | no schema break; new node types are additive (`wikiLink`, `citation`, `bibliography`, `toggleBlock`) and must be added to `ALLOWED_DOC_NODES`/markdown projection | Option 2, 3, 4 |

---

## Option 1 — GitHub sync UI + portability & export

### 1.1 Harden the sync engine (`src/sync/`) — M — **DONE** `c1b5ad8`
Gaps reported when the engine landed; fix before exposing UI:
- **Asset manifest**: `buildNotebookFiles` computes `assets: {assetId, path}` and writes it in
  `notebook.json` (schemaVersion 2); on pull, download remote-only assets into `db.assets`
  (hash check, validation via `validateAsset`-equivalent magic byte check).
- **Notebook metadata conflict**: currently reported as `conflicts: ["notebook.json"]` without a
  ConflictRecord. Store a `ConflictRecord` with `itemId = "notebook"` (or a dedicated field) and
  resolve with local/remote/both policy; `resolveConflict` handles it.
- **Reset `publicPublishConfirmed`** whenever the repo link changes (link/repo/branch).
- **Restore helper**: `restorePageFromCommit({db, transport, token, notebookId, itemId, sha})`
  → fetch `*.json` at sha, write a new local revision (revision+1, outbox `doc.update`).
- **Large files**: use the Git Blobs API (`POST /git/blobs`, base64) for files > 900 KiB instead of
  Contents API (keeps >1 MB pages working).
- Optional (defer to 1.9): batch changes into one commit via Git Data API (trees/commits).
- Tests: manifest round-trip, remote asset download, notebook conflict resolution, relink resets
  confirmation, restore-from-commit, blob fallback.

### 1.2 Token storage + OAuth device flow (`src/sync/auth.ts`, `src-tauri/src/keychain.rs`) — M — **DONE** `4957264`
- `TokenStore` interface: `get()/set()/delete()`.
- Desktop: Rust command using OS keyring (`keyring` crate, Secret Service on Linux) exposed as
  Tauri commands `keychain_get/set/delete`; capabilities updated (only these commands, no generic
  fs/shell plugins).
- Web (dev only): in-memory/session store; never IndexedDB/localStorage. If a web deployment is
  ever wanted, use the FastAPI gateway from `docs/api-contracts.md` (decision D1).
- `ghDeviceFlow` orchestration: `requestDeviceCode` → show user code + verification URI →
  poll (`authorization_pending/slow_down`) → `getViewer` → store token + login.
- CSP: add `https://api.github.com`, `https://github.com` to `connect-src` for the desktop config
  (web config already allows them).

### 1.3 GitHub settings & repo linking UI (`src/ui/GitHubDialog.tsx`) — M — **DONE** `676b4f3`
- Top bar/Tools: "GitHub…" opens dialog: disconnected state (Connect → device flow steps),
  connected state (login, Sign out), repo list (`listRepos`, filter public/private), create repo
  (`createRepo`, default **private**), select notebook link target (`owner/repo`, branch, path).
- Linking a notebook: `setNotebookSync`; unlink; changing link resets publish confirmation.
- Public-repo guard: when sync returns `needsPublicConfirmation`, show confirm dialog ("This
  repository is public…") → `confirmPublicPublish` → retry sync. Confirmation per notebook+repo.
- Tests: UI store actions (link/unlink/confirm), dialog validation, no token persisted.

### 1.4 Sync UX (`InspectorPanel` sync card, `src/state/sync.ts`) — M — **DONE** `0f1f9ec`, `676b4f3`
- Store actions: `syncNow(notebookId)`, `resolveConflictAction`, `confirmPublic`, auto-sync
  scheduler: modes `manual | after-save | interval` (+ reconnect via `online` event and outbox
  presence), debounce ≥ 30 s, never overlapping (in-flight guard).
- Sync card states: unlinked (badge as now) / linked (repo, branch, last sync, pending outbox
  count) / syncing spinner / conflicts badge / error with retry. Toasts show `SyncReport` counts
  and the lossy list (rendered as info tooltip).
- Offline: queue retained, status "Offline — changes queued (N)".
- Tests: scheduler with fake timers (no overlap, debounce), report mapping, error surfacing.

### 1.5 Conflicts UI (`src/ui/ConflictDialog.tsx`) — M — **DONE** `3636237`
- List `db.conflicts` for the notebook: page title, local vs remote preview (rendered plain text
  or sanitized doc preview), actions **Keep local / Use remote / Keep both** → `resolveConflict`.
- Notebook-metadata conflict variant (from 1.1).
- After resolution: refresh docs/items, rerun sync if queued, badge decrements.
- Tests: store integration with in-memory transport (reuse `InMemoryGitHubTransport` pattern).

### 1.6 History & restore UI (`src/ui/HistoryDialog.tsx`) — S–M — **DONE** `3636237`
- `listCommits(owner, repo, branch, path)` listed per notebook; per page show commits touching its
  path; "Restore this version" → `restorePageFromCommit` → push; toast with result.
- Tests: engine restore helper + UI mapping.

### 1.7 Import an existing repository (`src/sync/importRepo.ts` + dialog) — M — **DONE (JSON; md-only fallback with 1.8)** `dc42888`
- Read `notebook.json` (v1/v2) + pages JSON; Markdown-only fallback: parse `.md` into docs and
  report rejected/unknown nodes. Download assets from manifest (1.1).
- Create local notebook (new id), items tree, docs (reindexed), assets; conflict-free (new ids).
- Tests: in-memory transport fixtures (repo produced by `buildNotebookFiles`), v1 repo, md-only.

### 1.8 Markdown import (files / folder) (`src/domain/markdownImport.ts`, `src/ui/ImportDialog.tsx`) — M — **DONE** `55aeec5`, `673d939`
- Pure parser (`micromark`/`marked` AST → DocNode allow-list): headings, paragraphs, bold/italic/
  strike/code, links, bullet/ordered/task lists, code fences (language), blockquotes, GFM tables,
  `$$` math, ```` ```mermaid ````, images resolved against imported files.
- Folder import (`<input webkitdirectory>`): folders → chapters (nested folders → subchapters),
  `*.md` → pages, `assets/` images → `putAsset`; report of dropped constructs.
- Single-file import → new page in selected chapter.
- Tests: parser fixtures (each construct, unsafe HTML stripped, javascript: links rejected),
  folder tree mapping.

### 1.9 Notebook bundle export (zip) (`src/domain/notebookZip.ts` via `fflate`, UI in export dialog) — S — **DONE** `55aeec5`, `673d939`
- Export dialog: page / notebook: Markdown, HTML, DOCX, PDF, **notebook zip** (layout generated by
  `buildNotebookFiles` + binary assets), plus lossy report display before/after.
- Tests: zip entry list matches layout, asset bytes equal, lossy list propagated.

### 1.10 Export PDF / HTML / DOCX — M–L — **DONE** `55aeec5`, `673d939` (PDF = print pipeline; DOCX/HTML limitations documented in dialog)
- **HTML**: `renderDocHtml(doc)` (same node map as Markdown, inline minimal CSS, images as data
  URLs or blob URLs resolved via asset lookup) → download `.html`.
- **PDF**: print pipeline (decision D2, default browser print): build a printable root (clone of
  the rendered doc HTML with KaTeX/Mermaid already rendered + print CSS), open a hidden iframe/
  window, call `print()`; title as document title. Verified by unit tests on generated HTML and a
  browser smoke of the print root; desktop uses WebKit print dialog.
- **DOCX**: `docx` library mapping DocNode → Paragraph/Heading/Table/List/Image runs; KaTeX as
  text fallback + note; Mermaid image if rendered SVG available else code block.
- Tests: node-mapping unit tests per node type; no crash on unknown nodes; lossy report.

---

## Option 2 — Knowledge links (wiki links, backlinks, graph, tags, find/replace)

### 2.1 Wiki links `[[Page]]` (`src/editor/nodes/WikiLink.ts`) — M — **DONE** `c6e2b0b`
- Inline atom node `wikiLink` attrs `{targetItemId|null, label}`; input rule/typing `[[` opens a
  suggestion popup (install `@tiptap/suggestion`) listing pages by title (fuzzy via `containsFolded`),
  Enter/click inserts link; unresolved links render muted with "Create page" tooltip.
- Click on a resolved link (mod-click or direct click) navigates via store `selectNotebook` +
  `selectItem`.
- Parse `[[...]]` in Markdown export/import (`[label](relative.md)` out; `[[label]]` in).
- Tests: node parse/render round-trip, suggestion filtering, markdown projection.

### 2.2 Links index + Dexie v2 migration (`src/data/db.ts`, `src/data/links.ts`) — S–M — **DONE** `c6e2b0b`
- On `saveDoc`: extract outbound links (wikiLink targets + internal `#page`/`my-notes:` links +
  citation refs) → replace rows in `links`.
- Dexie `version(2)` upgrade reindexes existing docs; test upgrade with seeded v1 fixture.
- `listBacklinks(itemId)`, `listOutbound(itemId)` in repository; `search` can include linked titles.

### 2.3 Refs tab: Backlinks & outgoing — S — **DONE** `7f61dd8`
- `InspectorPanel` Refs tab: "Linked from" (page path + context snippet) and "Links in this page"
  (existing external links + wiki links); empty states; click navigates.
- Tests: store/repo backlinks + component rendering.

### 2.4 Knowledge graph (`src/domain/graph.ts`, `src/ui/GraphDialog.tsx`) — M–L — **DONE** `c26e30c`
- Nodes = pages (optionally chapters collapsed), edges = wiki links + citations; force-directed
  layout implemented in pure TS (simple spring/repulsion iteration, ~150 lines) rendered as SVG;
  zoom/pan; node click opens page; filter by notebook/tag; cap at ~800 nodes with "showing first N";
  isolated nodes toggle. No heavy dependency.
- Tests: layout determinism (seeded initial positions), graph data builder (edges/nodes from DB).

### 2.5 Tags navigation + search filters — S — **DONE** `c26e30c`
- Left panel section "Tags" (counts across notebooks) when tags exist; click tag → filter results
  list across notebooks.
- Search/command palette: `tag:foo` and `notebook:bar` filters; tags clickable in results.
- Tests: query parser + repository filter.

### 2.6 Find & replace in page (`src/editor/findReplace.ts`, Ctrl+F) — M — **DONE** `c26e30c` (matches inside single text nodes)
- ProseMirror plugin: highlight matches (decorations), find bar (input, next/prev, match count),
  replace + replace all (transaction per match, undoable as one step group); Esc closes.
- Tests: pure match/replace helpers + plugin transaction test on headless Editor (like
  `src/editor/editor.test.ts`).

---

## Option 3 — Editor quality-of-life

> Estado tras RW-01.1 (2027-01-02): **3.1, 3.2, 3.3 y 3.4 implementadas**; **3.5, 3.6 y 3.7
> pendientes** en RW-01.2 (ver `docs/research-workspace/RW_01_EXECUTION_PLAN.md`). Detalle en
> `docs/research-workspace/EDITOR_CONSOLIDATION_REPORT.md`.

### 3.1 Slash menu `/` — M — **DONE** `2405f43`, `5e413d8`
- Install `@tiptap/suggestion`; trigger `/` at start/after whitespace; floating list grouped
  (Basic / Lists / Blocks / Insert / Media) reusing `applyBlock` actions + image/PDF pickers;
  keyboard navigation; fuzzy filter on label+keywords; closes on Esc/blur.
- Tests: suggestion items list, applyBlock mapping (extend existing `applyBlock` to pure helper).

### 3.2 Bubble menu on selection (`@tiptap/react/menus` BubbleMenu) — S — **DONE** `2405f43`, `bf5c0ca`
- Compact floating toolbar (Bold, Italic, Underline, Strike, Highlight, Code, Link) shown on text
  selection; same `useEditorState` pattern as the toolbar; hidden in code blocks where N/A.
- Tests: component renders actions for a selection (RTL with headless editor is limited → verify
  in browser smoke + unit for snapshot/labels).

### 3.3 Table context toolbar — S–M — **DONE** `2405f43`
- When cursor is in a table: small floating bar in the toolbar (or under the table) with add
  row/col above/below, delete row/col, merge/split cells, toggle header row, delete table; commands
  already exist in Tiptap table extension.
- Tests: command availability on a headless editor with a table.

### 3.4 Collapsible (toggle) block — S–M — **DONE** `6debc93`
- New block node `toggleBlock` (`content: "block+"`, attr `open`, header summary via `toggleSummary`
  or first paragraph as summary) with CSS disclosure triangle; command in block select + slash
  menu; markdown projection as `<details><summary>…</summary> … </details>` (lossy note) and import
  fallback to blockquote/callout.
- Tests: node round-trip, open/close command, markdown projection.

### 3.5 Desktop clipboard image paste verification + fallback — S — **PENDING (RW-01.2)**
- Verify in the Tauri window (`ctrl+v` of a real image); if WebKitGTK does not expose clipboard
  files, add `tauri-plugin-clipboard-manager` readImage/readText command path: toolbar "Paste
  image" or `handlePaste` fallback calling a Tauri command returning base64 → `putAsset`.
- Verify with the desktop build (launch + AT-SPI can't type; document manual check + automated
  browser check already existing).

### 3.6 Reading/presentation mode + editor typography settings — S–M — **PENDING (RW-01.2)**
- Settings: `editorFontFamily`, `editorFontSize`, `editorLineHeight` (persisted) applied as CSS
  vars on `[data-pkms-editor]`; settings entry in command palette or small popover in More menu.
- Reading mode toggles: hides toolbar, breadcrumb quick buttons and title chrome (keeps TOC via
  inspector); shortcut `Ctrl+Shift+R`; `presentation` uses Fullscreen API.
- Tests: settings persistence (existing pattern), CSS var application in EditorPane.

### 3.7 Section numbering — S — **PENDING (RW-01.2)**
- Optional `sectionNumbering` setting: CSS counters on h1–h3 in `.pkms-editor` (no doc mutation);
  markdown export unaffected; toggle in editor settings/palette.
- Tests: settings + class toggle presence.

---

## Option 4 — Academic references & citations

> Estado: **PENDIENTE (RW-06)**. Diseño ampliado en
> `docs/research-workspace/ACADEMIC_REFERENCE_DESIGN.md` (D-07: evaluar Citation.js y usar motor
> CSL compatible; IEEE y APA 7; BibTeX y RIS; Crossref en fase posterior).

### 4.1 Reference library store (Dexie v3 + repository) — S–M
- `references` table (see global changes); repository CRUD, search by title/author/key, list.
- Inspector "Refs" tab gets a "Citations in this page" section + "References" library shortcut.
- Tests: repository CRUD, upgrade v2→v3 preserving data.

### 4.2 BibTeX import/export (`src/domain/bibtex.ts`) — M
- Pure parser: `@article{key, title={}, author={A and B}, year=..., journal=..., doi=...}` handling
  braces/quotes/concatenation; maps to reference records; unknown fields preserved in rawBibtex.
- Export selected/all references back to `.bib`.
- Tests: fixtures (article/book/inproceedings/online, nested braces, accents, malformed entry
  reported not crashing).

### 4.3 DOI lookup (Crossref) — S–M
- `lookupDoi(doi)` → `GET https://api.crossref.org/works/<doi>` → map title/authors/year/venue/
  type; explicit user action only, graceful offline error; CSP connect-src add crossref (web +
  Tauri) or make optional setting.
- Tests: mapping with mocked fetch; error paths (404, network) — no live network in tests.

### 4.4 Citation node + bibliography block — M
- Inline atom `citation` attrs `{refIds: string[], style: "ieee"|"apa"}` rendering `[1]` (IEEE) or
  `(Author, year)` (APA); command "Insert citation" opens picker (search library, multi-select).
- Block node `bibliography` (attrs `style`) rendered from cited refs in document order (IEEE) or
  alphabetically (APA); updates when citations change (node view reads store/doc).
- Formatters in `src/domain/citationStyles.ts`: IEEE & APA 7 for article/book/inproceedings/
  online; authors (initials, "et al." for >6 IEEE / >20 APA), italics for venue names via markdown.
- Tests: formatter snapshots per type/style, ordering, duplicate citation grouping `[1,2]`→`[1], [2]`? define rule: `[1]–[3]` ranges, `[1], [3]`.

### 4.5 References UI (`src/ui/ReferencesDialog.tsx`) — M
- Library manager: list/search/edit/delete references, "Add by DOI", "Import .bib", "Export .bib";
  insert citation into the page at cursor; choose style IEEE/APA per page or globally.
- Tests: store actions + dialog validation.

### 4.6 Markdown projection for citations — S
- Wiki/citation export: citation → `[n]` or `(Author, year)` + references list appended at end of
  page Markdown; lossy report notes style fidelity. Import understands `[@key]` optionally.

### 4.7 Academic templates (built-in) — S
- Add built-in templates seeded on demand (not stored until used): "Lab report", "Lecture notes",
  "Paper reading notes" — documents using headings, callouts, definition blocks, task lists,
  table and a bibliography block. Button in Templates dialog → "Built-in".
- Tests: each template doc passes `validateDoc`.

---

## Recommended delivery order (slices)

| Sprint | Content | Effort |
| --- | --- | --- |
| A | 1.1 engine hardening + 1.2 token/OAuth core (tests with in-memory transport) | L |
| B | 1.3 repo linking UI + 1.4 sync UX/auto-sync | M |
| C | 1.5 conflicts UI + 1.6 history/restore + 1.7 repo import | L |
| D | 1.8 Markdown import + 1.9 notebook zip export + 1.10 HTML/DOCX/PDF export | L |
| E | 2.1 wiki links + 2.2 links index (Dexie v2) + 2.3 backlinks | M–L |
| F | 2.4 graph + 2.5 tags/search filters + 2.6 find & replace | M–L |
| G | 3.1 slash menu + 3.2 bubble menu + 3.3 table toolbar + 3.4 toggle block | L |
| H | 3.5 desktop clipboard verification/fallback + 3.6 reading mode/typography + 3.7 numbering | S–M |
| I | 4.1–4.4 references store, BibTeX, DOI, citation node/bibliography + formatters | L |
| J | 4.5–4.7 references UI + markdown projection + academic templates | M |

Dependencies: A → B → C; D independent of C after 1.1 (uses engine for import). E → F (F graph
needs links); G/H independent; I → J independent of E–H except the Refs tab layout.

## Decisions needed before starting (recommendations in parentheses)

| # | Decision | Recommended |
| --- | --- | --- |
| D1 | Where the GitHub token lives for the web build | Desktop only for now (OS keyring); web build via FastAPI gateway later |
| D2 | PDF engine | Browser print pipeline (offline, no backend, images/KaTeX/Mermaid included); revisit if typography control needed |
| D3 | Allow online DOI lookup (Crossref) | Yes, explicit action only; CSP allowlist + offline fallback |
| D4 | Graph implementation | Custom lightweight force layout in SVG (no new heavy dependency) |
| D5 | Order | Sprints A→J as above; can run E–J in parallel with A–D if desired |

## Verification & delivery rules for every slice

1. RED test first for domain/data logic; pure functions before UI.
2. `pnpm typecheck`, `pnpm test`, `pnpm build` (web) — all green.
3. Browser smoke on a dev-server port with fresh origin for new UI states; screenshot/check via
   DOM + command palette.
4. `pnpm desktop:build` when UI/frontend or Tauri changed; desktop-sensitive features (keychain,
   clipboard, print) checked in the Tauri window (AT-SPI tree / manual note in the report).
5. Commit slice on `main` (Conventional Commit, work unit ≤ ~400 authored lines) and push to
   `origin` (`https://github.com/whoisaliaga/my-notes.git`) — no GitHub Actions workflows.
6. Update `odd/tasks/pkms.md` task row and `docs/backlog.md` statuses with commit evidence.
