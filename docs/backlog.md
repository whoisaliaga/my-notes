# Assumptions, open decisions & prioritized backlog

## 1. Assumptions

| # | Assumption | Impact if wrong |
| --- | --- | --- |
| A1 | Single user per device for Phase 1–3; no accounts, no server in MVP | Multi-user would require backend/auth earlier |
| A2 | Modern Chromium/Firefox/Safari with IndexedDB blob support; desktop via Tauri later | Older browsers/limit storage need fallback |
| A3 | GitHub is the only remote target in Phase 3 | Other remotes (GitLab, WebDAV) are plug-in later via transport interface |
| A4 | Notebook per repository path (one notebook ↔ one repo, or sub-path) | Multiple notebooks per repo supported via `path` |
| A5 | Markdown fidelity is best-effort; JSON is canonical | Acceptable per request (lossy report) |
| A6 | PDF export uses the browser print engine (offline, WYSIWYG with KaTeX/Mermaid/images) | Server-side PDF (Playwright) is an alternative if typography control required |
| A7 | Asset sizes: images ≤ 10 MB, PDF ≤ 25 MB; notebook JSON ≤ 5 MB | Limits configurable in settings |
| A8 | English for technical artifacts/code; UI copy English (i18n-ready, strings centralised) | Can add Spanish locale |
| A9 | No AI provider in MVP; when added, user brings own API key stored outside repo | Needs key management design |
| A10 | Docker/CI used for tests only; Kubernetes documented but not deployed | — |

## 2. Pending decisions (need user input before/at the named phase)

| # | Decision | Options | Recommended default | Needed by |
| --- | --- | --- | --- | --- |
| P1 | Desktop distribution target | Tauri bundling for Linux/macOS/Windows vs PWA only | **Decided: Tauri 2 on Linux** (Ubuntu 26.10); prerequisites in docs/desktop.md | done |
| P2 | Web deployment model for GitHub OAuth | A) FastAPI gateway with token vault (recommended, secure) B) pure client device-flow with token in memory/keychain | A | Phase 3 |
| P3 | PDF export engine | A) browser print (offline, no deps) B) server Playwright rendering | A for MVP, revisit | Phase 2 |
| P4 | AI provider & key storage (Phase 4) | OpenAI/Anthropic/local Ollama; key in OS keychain vs gateway | User-owned key, opt-in per notebook | Phase 4 |
| P5 | Citation formatting depth | IEEE + APA 7 core types vs full CSL engine | Core types + BibTeX/DOI lookup | Phase 4 |
| P6 | Collaboration model | CRDT (Yjs) + relay vs Git-only async | Git-only async until real demand | Phase 4 |
| P7 | Repo path convention | `<notebook-slug>/` at repo root vs configurable sub-path | configurable `path`, default root | Phase 3 |
| P8 | Locale of interface | English only vs Spanish/English | English, strings extracted for i18n | MVP |

## 3. Prioritized backlog

Priorities: **P0** MVP-critical, **P1** next, **P2** later, **P3** future.

### Phase 1 — MVP (P0)
| ID | Item | Spec | Est. |
| --- | --- | --- | --- |
| B1 | App shell with 3-panel layout, collapse/resize, theme light/dark/system | S7 | M |
| B2 | Dexie schema + repositories + transactions + migrations | S1, S8, S10 | L |
| B3 | Notebook CRUD + metadata form (color, cover, logo image/emoji/icon, tags, category) | S1 | M |
| B4 | Chapter/subchapter/page tree with create/rename/duplicate/move/drag-reorder/trash/restore/favorite/archive | S1 | L |
| B5 | Tiptap editor: marks, headings, lists, checklists, quotes, links, tables, callouts, definition, horizontal rule | S2 | L |
| B6 | Autosave controller + save status indicator | S2, S10 | M |
| B7 | Images: upload/paste/drag, caption, alt, resize, align, replace, delete; content-addressed assets | S3 | L |
| B8 | Global search (title/content/tags) with token index | S5 | M |
| B9 | Empty states, error toasts, destructive confirmations, keyboard shortcuts | S7, S10 | M |
| B10 | Unit + integration tests for repo, tree logic, autosave, search | S10 | M |

### Phase 2 — Technical documentation (P1)
| ID | Item | Spec |
| --- | --- | --- |
| B11 | Code blocks with syntax highlight + language picker + copy | S2 |
| B12 | KaTeX math (inline/block) | S2, S6 |
| B13 | Mermaid diagrams with error display | S2, S6 |
| B14 | Footnotes, block drag handle reorder, indent/line-height/spacing, font family/size | S2 |
| B15 | PDF attachments (file block) | S3 |
| B16 | Markdown import/export + lossy report | S5, S4 |
| B17 | PDF / HTML / DOCX export | S5 |
| B18 | Templates | S5 |
| B19 | Wiki links `[[...]]` + backlinks panel | S5, S6 |
| B20 | Backup/restore archive; notebook zip export | S5 |
| B21 | Focus mode | S5 |

### Phase 3 — GitHub & portability (P1)
| ID | Item | Spec |
| --- | --- | --- |
| B22 | GitHub device-flow auth through gateway/keychain | S4 |
| B23 | Repo list/create/select + notebook linking | S4 |
| B24 | Sync engine: push/pull, commits, assets, public-repo guard | S4, S10 |
| B25 | Conflict detection & explicit resolution UI | S4 |
| B26 | History & restore | S4 |
| B27 | Import notebook from repo | S4 |
| B28 | Offline outbox queue + reconnect replay | S5, S10 |
| B29 | Auto-sync settings | S4 |
| B30 | Tauri desktop shell + keychain token + PWA manifest | S5, S8 |

### Phase 4 — Academic & intelligent (P2/P3)
| ID | Item | Spec |
| --- | --- | --- |
| B31 | DOI lookup + BibTeX import + IEEE/APA formatting + cite command | S6 |
| B32 | Knowledge graph view + bidirectional links | S6 |
| B33 | AI assistant (summarize/explain/analyze/exam) with per-notebook opt-in & user key | S6 |
| B34 | Semantic search (pgvector or local embeddings) | S6, S8 |
| B35 | Real-time collaboration (CRDT) | S6 |

### Non-functional / engineering (P0–P1 throughout)
| ID | Item |
| --- | --- |
| B36 | ~~CI (GitHub Actions)~~ removed on request (2026-12-24): run `pnpm typecheck`, `pnpm test`, `pnpm build` locally |
| B37 | Security tests: file validation, sanitization, no-secret-in-artifacts, path traversal |
| B38 | A11y checks (axe in E2E), keyboard navigation tests |
| B39 | Performance test: 1 000-page notebook search/tree |
| B40 | Docker dev environment + env example, README run instructions |

## 4. Definition of done (per item)

1. Behaviour implemented through the repository/domain boundaries (no UI-only buttons).
2. Unit or integration test covering the rule (RED observed first where testable).
3. Applicable docs/help updated.
4. `pnpm typecheck`, `pnpm test` green; E2E for UI flows that are claimed complete.
5. Risk line stated; high-risk items get independent verification.

## 5. Estado de implementación (actualizado 2027-01-02 en RW-01.1)

- **Implementados:** B1–B16 (incluye export PDF/HTML/DOCX y import Markdown), B17–B21 (plantillas,
  wiki links, backlinks, grafo, backup/restore, zip de notebook, modo foco), B22–B30 (GitHub
  device flow, linking, sync engine, conflictos, historial/restore, import repo, outbox, auto-sync,
  Tauri desktop Linux). Option 3.1–3.4 del editor (slash menu, bubble menu, barra de tablas, toggle
  block) también implementadas.
- **Pendientes:** B31 (referencias DOI/BibTeX/citas; RW-06), B33 (IA; RW-10), B34 (búsqueda
  semántica; RW-10), B35 (colaboración en tiempo real; futura), B37–B39 (seguridad, a11y,
  performance; RW-01.3 y transversales), Option 3.5–3.7 del editor (RW-01.2), vault local /
  explorador de archivos / visor PDF / Google Drive (RW-02 a RW-07).
- El detalle por fase y estado está en `docs/research-workspace/DEVELOPMENT_ROADMAP.md` y
  `docs/research-workspace/RW_01_1_REPORT.md`.
