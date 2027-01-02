# Architecture

## 1. Architectural style

Local-first, single-user-first, offline-first web app (installable PWA / Tauri shell later), with
GitHub as an optional remote replica of the library. Each component has one clear boundary.

## 2. Source of truth

| Layer | What it owns | Authority |
| --- | --- | --- |
| Device store (IndexedDB via Dexie) | notebooks, items (chapters/pages), page documents (Tiptap JSON), assets (blobs), tags, outbox, settings, templates, sync metadata | **System of record for the user's work** on device |
| GitHub repository (per notebook) | `notebook.json`, `chapters/<slug>/<page>.json` (canonical), `chapters/<slug>/<page>.md` (projection), `assets/*` | Remotely versioned canonical copy, shared/backup |
| Optional FastAPI sync gateway (Phase 3) | OAuth token custody, GitHub API proxying, server-side sessions, optional Postgres mirror | Trusted boundary; never the authoring source |
| Postgres + pgvector (Phase 4) | optional server search index / semantic embeddings | Derived index only, rebuildable |

Canonical representation of a page: **ProseMirror/Tiptap JSON** (`PageDoc`), stored as
`*.json` in the repository. Markdown (`*.md`) is a **derived projection** regenerated from the
JSON on every push; never edited by the sync engine as source.

## 3. Component diagram

```mermaid
flowchart TB
  subgraph Client["Client app (Next.js + React + TS)"]
    UI["UI shell: 3-panel IDE layout"] --> Store["State (Zustand/React context)"]
    UI --> Editor["Editor: Tiptap/ProseMirror"]
    Editor --> DocFormat["Document model & serializers (domain)"]
    Store --> Repo["Repository layer (Dexie transactions)"]
    Repo --> IDB[("IndexedDB: notebooks, items, assets, outbox, settings, templates")]
    Repo --> Search["Search index (token table)"]
    DocFormat --> MD["Markdown projection + lossy report"]
    MD --> Sync["Sync engine (conflict detection, outbox replay)"]
    Repo --> Sync
    Sync --> Github["GitHub REST API"]
    UI --> Export["Exporters: PDF / HTML / DOCX / Markdown / backup archive"]
  end
  subgraph Optional["Optional backend (Phase 3, FastAPI)"]
    Auth["OAuth session + token vault"] --> Github
    Sync -.->|"via gateway (recommended in web)"| Auth
  end
  subgraph Desktop["Tauri shell (Phase 3)"]
    Tauri["Tauri webview + keychain"] -.-> Client
  end
```

## 4. Layer boundaries

- **domain/** — pure TypeScript: types, ordering/move/reorder logic, clustering of items, slugify, markdown projection, conflict resolution decisions, validation. No I/O. Fully unit-testable.
- **data/** — Dexie schema + migrations + repositories (notebooks, items, assets, outbox, settings, templates, search index). The only module that touches IndexedDB.
- **sync/** — outbox, three-way conflict engine, GitHub client interface (transport injected), import/export of notebook trees. Pure logic testable with an in-memory transport; real GitHub HTTP client in `github/client.ts`.
- **editor/** — Tiptap extensions (custom nodes: callout, definition, math, mermaid, image w/ caption+alt+resize, file/PDF attachment, footnote), toolbar, autosave controller.
- **ui/** — panels (LibraryTree, EditorPane, InspectorPane), dialogs, command palette/search, theming.
- **app/** — Next.js App Router pages; thin composition of ui components.

## 5. Request/data flows

### 5.1 Edit → autosave

```mermaid
sequenceDiagram
  participant U as User
  participant E as Editor (Tiptap)
  participant A as Autosave controller
  participant R as Repository (Dexie)
  participant S as Search index
  U->>E: types / formats
  E->>A: onUpdate(doc)
  A->>A: debounce 800ms, status=saving
  A->>R: savePage(itemId, doc, plainText, revision+1)
  R->>S: update tokens
  R-->>A: ok(contentHash)
  A-->>U: status=saved
```

### 5.2 GitHub sync (manual or auto)

```mermaid
sequenceDiagram
  participant Sync as Sync engine
  participant L as Local repo (Dexie)
  participant G as GitHub REST API
  participant R as Repo (remote tree)
  Sync->>L: read linked notebook + syncBase (path→hash)
  Sync->>G: GET tree (branch, path) — remote hashes
  alt remote == base and local changed
    Sync->>G: commit changed pages (json + md) + assets
  else local == base and remote changed
    Sync->>L: apply remote pages/assets (no conflict)
  else both changed
    Sync->>Sync: per-page 3-way detection → conflict records
    Sync-->>User: explicit resolution UI (local / remote / duplicate)
  end
  Sync->>L: record new syncBase + clear outbox entries
```

### 5.3 Offline queue recovery

```mermaid
flowchart LR
  A[User edits offline] --> B[Write local doc + outbox op]
  B --> C{Network back?}
  C -- no --> A
  C -- yes --> D[Replay outbox in order]
  D --> E[Sync with GitHub]
  E --> F{conflict?}
  F -- yes --> G[Explicit resolution]
  F -- no --> H[Mark synced, clear base]
```

## 6. Stack decisions (ADRs)

| # | Decision | Rationale |
| --- | --- | --- |
| ADR-1 | Next.js (App Router) + React + TypeScript strict + Tailwind + shadcn-style primitives | Matches request; server components not required for local-first, but same framework supports future backend routes |
| ADR-2 | Tiptap v3 (ProseMirror) for the editor with custom extensions | Request; indispensable for block model + JSON canonical (implemented with `@tiptap/core ^3.35.3`; see `package.json:19`) |
| ADR-3 | IndexedDB via Dexie as local system of record; no backend in the MVP | "evita introducir servicios innecesarios en el MVP"; local-first is the product requirement; Postgres/MinIO/S3 add ops cost without user value at single-user scale |
| ADR-4 | Assets stored as blobs in IndexedDB, content-addressed by SHA-256; exported to repo as `assets/<slug-name>-<hash8>.<ext>` (`assetRepoPath`, `src/domain/layout.ts:80-88`) | No MinIO/S3 needed; portable; references survive page moves |
| ADR-5 | No FastAPI/Postgres in MVP; introduce a thin FastAPI sync gateway in Phase 3 for OAuth token custody when running as a web app; Tauri build uses OS keychain instead | Avoids exposing GitHub tokens to browser JS unnecessarily; avoids backend in Phase 1 |
| ADR-6 | Postgres/pgvector deferred to Phase 4 semantic search; Phase 1–3 search uses local token index in IndexedDB | Avoid unnecessary services; local search is offline-capable |
| ADR-7 | JSON is canonical, Markdown is a generated projection with a lossy report | Satisfies "JSON como representación canónica y genera Markdown legible"; avoids round-trip loss |
| ADR-8 | Sync granularity: per-page files + per-page content hash; three-way compare (base/local/remote); explicit conflict resolution | "No sobrescribas cambios remotos silenciosamente" |
| ADR-9 | No CI workflows in the repository (GitHub Actions workflow removed on request); verification runs locally (`pnpm typecheck`, `pnpm test`, `pnpm build`). Kubernetes only documented as optional and not deployed | Request: k8s only when scale justifies |
| ADR-10 | Exports: PDF via browser print pipeline (print CSS of the rendered document, images + KaTeX included); HTML via renderer; DOCX via `docx` library mapping block JSON | Works offline; no external service |
| ADR-11 | State: lightweight Zustand stores over repositories (no server state cache) | Simplicity; single-user local data |
| ADR-12 | Slug-based paths `chapters/<NN-slug>/<page-slug>.json` derived deterministically from item ids/titles | Human-readable repo layout like the example |

## 7. Limits between components

- The **editor** never writes to IndexedDB; it emits documents to the autosave controller which calls the repository.
- The **repository** is the only module with Dexie access; all multi-table writes are transactions.
- The **sync engine** receives a `GitHubTransport` interface and a repository instance; it never touches DOM/UI.
- **Exporters** are pure functions from domain types + asset loader to file bytes; they never read IndexedDB directly.
- **UI** components consume hooks that wrap stores/repositories.

## 8. Research Workspace evolution (accepted architecture)

The RW-00/RW-01 design lives under [`docs/research-workspace/`](research-workspace/README.md).
The owner accepted D-01..D-09 and ADR-0001..ADR-0008 on 2027-01-02 (all `ACCEPTED`), as proposed
architecture for future phases; only the editor Option 3.1–3.3 consolidation is implemented so far.
Key accepted directions: hybrid vault (ProseMirror JSON canonical for notes + on-disk vault +
Markdown projection + Dexie index/rebuildable cache), PDF.js viewer with non-destructive sidecar
annotations, academic references via CSL engine, Google Drive sync as a separate `SyncProvider`
with single-writer-per-path coexistence with GitHub, and platform adapters keeping the web build
working. Implementation phases are defined in
[`docs/research-workspace/DEVELOPMENT_ROADMAP.md`](research-workspace/DEVELOPMENT_ROADMAP.md);
RW-01.1 status in
[`docs/research-workspace/RW_01_1_REPORT.md`](research-workspace/RW_01_1_REPORT.md).
