# my-notes — local-first PKMS

A personal knowledge management system for engineering study, research and teaching: a
hierarchical notebook library (notebook → chapter → subchapter → page), a block-based rich-text
editor, images and PDF attachments, global search — all stored locally on your device, working
offline, with the data model designed for GitHub sync, backups and export.

Design deliverables first (see [`docs/`](docs)) and implementation by phases (see
[`docs/backlog.md`](docs/backlog.md) and [`odd/tasks/pkms.md`](odd/tasks/pkms.md)).

## Status (honest, verified)

| Area | State | Verified by |
| --- | --- | --- |
| PRD, requirements, acceptance criteria | done | docs/PRD.md |
| Architecture + ADRs, data model, API contracts, wireframes, security & sync strategy, backlog | done | docs/*.md and docs/research-workspace/*.md |
| Local data layer (Dexie schema v1→v2, repositories, ordering, trash/restore, duplicate, search index, links index, content-addressed assets) | done | `src/data/*.test.ts` |
| Autosave state machine + page switching flush | done | `src/state/workspace.test.ts` |
| Backup export/import (archive round-trip, validation, merge mode) + UI | done | `src/data/backup.test.ts` + `src/ui/BackupDialog.tsx` |
| Markdown projection + lossy report (domain) | done | `src/domain/domain.test.ts` |
| UI shell (3 panels, library tree, dialogs, search, inspector, themes, compact overlay layout, templates, focus mode) | implemented | `pnpm build` + browser smoke |
| Block editor (Tiptap v3: marks, headings, lists, task list, tables, callouts, definitions, footnotes, code highlight + language picker, KaTeX, Mermaid, toggle blocks, drag handle, block reorder, slash menu, bubble menu, table toolbar) | implemented (Option 3.1–3.3 consolidated in RW-01.1; Option 3.5–3.7 pending) | `src/editor/editor.test.ts`, `slashMenu.test.ts`, `InlineMenus.test.tsx` + browser smoke |
| Images (upload/paste/drop, caption, alt, resize width, align, replace, delete) & PDF attachments | implemented | `src/data/*.test.ts` + browser smoke |
| GitHub sync engine + UI: device flow, repo create/link, manual/auto sync, conflict resolution, history/restore, remote assets, foreign repo import, public-repo guard | implemented (unit/integration tested; live GitHub flow NOT VERIFIED in the RW-00/RW-01 audits) | `src/sync/*.test.ts`, `src/state/sync.test.ts`, `src/ui/*Dialog.test.tsx` |
| Desktop app (Tauri 2, Linux): native window, static frontend embed, persistent IndexedDB in the app data dir, `.deb` bundle (AppImage not built, see docs/desktop.md) | done | docs/desktop.md; `.deb` and binary artifacts under `src-tauri/target/release/` |
| Markdown import, HTML/DOCX/PDF/ZIP export, wiki links/backlinks, knowledge graph, find & replace | done | `src/domain/*.test.ts`, `src/ui/ExportDialog.test.tsx`, `ImportDialog.test.tsx`, `GraphDialog.test.tsx`, browser smoke |
| Automated E2E, accessibility, security and performance suites | pending (planned RW-01.3; Playwright/axe not installed) | `docs/research-workspace/TESTING_STRATEGY.md` |
| PDF viewer/annotations, academic references (citations), AI, local file vault/file explorer, Google Drive sync, Windows/macOS/mobile builds | **not implemented** (planned RW-02..RW-11) | `docs/research-workspace/DEVELOPMENT_ROADMAP.md` |

As of RW-01.1 the automated suite has 33 test files and 388 passing tests (`pnpm test`).
Untested runtime behaviour is reported as NOT VERIFIED, not as done.

## Stack (and justified deviations from the brief)

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript (strict, `noUncheckedIndexedAccess`), Tailwind CSS v4.
- **Editor:** Tiptap v3 / ProseMirror with custom nodes (callout, definition, footnote, image, PDF attachment, Mermaid, indentation) + `@tiptap/extension-mathematics` (KaTeX) + `highlight.js` via lowlight.
- **Local persistence:** IndexedDB via Dexie 4 (source of record on device).
- **State:** Zustand.
- **Validation:** Zod.
- **Tests:** Vitest + Testing Library + fake-indexeddb.

**Not used in the MVP, on purpose** (see `docs/architecture.md` ADR-3..ADR-6): FastAPI, PostgreSQL,
MinIO/S3, pgvector, Docker services, Kubernetes. A single-user offline-first app does not benefit
from a server; the GitHub sync gateway (FastAPI) and Postgres/pgvector arrive only where they are
needed (token custody in Phase 3, semantic search in Phase 4).

## Source of truth

- **Device (IndexedDB):** notebooks, items (chapters/pages), page documents as ProseMirror JSON, assets (content-addressed by SHA-256), search index, outbox, settings, templates.
- **GitHub repo (Phase 3):** `notebook.json` (metadata + tree), `chapters/<NN-slug>/<page>.json` (canonical), `<page>.md` (generated projection), `assets/*` — layout in `docs/data-model.md` §2. `src/domain/layout.ts` already builds it and `src/domain/markdown.ts` reports lossy constructs.
- **Sync model:** per-page three-way hash decision table (`src/domain/sync.ts`, `decidePageSync`) where any divergent double-change is a conflict requiring an explicit user choice; offline outbox replay collapses repeated doc updates (`planOutboxReplay`).

## Getting started (web)

Requirements: Node ≥ 20 (tested with Node 26), pnpm ≥ 9.

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm test       # unit + integration tests (Vitest)
pnpm typecheck  # tsc --noEmit
pnpm build      # production build
```

## Desktop app (Linux, Tauri 2)

The same frontend is packaged as a native desktop window with Tauri 2 (`src-tauri/`):

```bash
# one-time system prerequisites (Ubuntu): see docs/desktop.md
pnpm desktop:dev      # dev window against localhost:3000
pnpm desktop:build    # static export + release binary + .deb / AppImage bundles
```

Details, install commands, data location and limitations: [`docs/desktop.md`](docs/desktop.md).

The offline core needs no environment variables. GitHub integration uses the OAuth Device Flow
with a public client id (`NEXT_PUBLIC_GITHUB_CLIENT_ID`) and no client secret; see
`docs/architecture.md` ADR-5 and `docs/api-contracts.md` §3. The web build keeps the token in
memory; the Tauri build stores it in the OS keychain. Never put tokens in the repository,
IndexedDB, backups or exports.

## Project structure

```
src/
  app/                 Next.js App Router shell (layout, page, global CSS tokens)
  domain/              Pure TypeScript: types, ordering, tree logic, text, toc, hash,
                       validation (Zod + magic-byte asset checks), markdown projection,
                       sync decision table, repository layout
  data/                Dexie schema, repositories, search index, assets, backup
  state/               Zustand workspace store (autosave controller, dialogs, toasts)
  sync/                GitHub transport (fetch), in-memory transport, sync engine
  editor/              Tiptap extensions, custom node views, toolbar, editor pane
  ui/                  Workspace shell, library tree, dialogs, search, inspector, toasts
docs/                  PRD, architecture, data model, API contracts, wireframes,
                       security & sync strategy, backlog, assumptions
odd/tasks/pkms.md      Feature specification (S1–S11) and task log
```

## Security notes

- Rich content is validated against a node/mark allow-list (`validateDoc`); links restricted to `http`, `https`, `mailto`, `#`, `/`.
- Uploads are validated by magic bytes (PNG/JPEG/WebP/GIF/PDF), size limits (images ≤ 10 MB, PDF ≤ 25 MB), SVG/executables rejected; nothing is stored on rejection.
- No raw HTML node in the editor; Mermaid renders with `securityLevel: "strict"`; KaTeX with `trust: false`.
- CSP + security headers configured in `next.config.ts`.
- Backups contain all content in plain JSON/base64 — handle the file as sensitive.

## Licences / data ownership

Your data stays in your browser profile's IndexedDB; export/backup produces open JSON archives.
No account, no telemetry, no third-party scripts.
