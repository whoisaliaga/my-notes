# PRD — Personal Knowledge Management System (PKMS)

Status: draft v1 · Owner: el Gentleman (architect) · Feature doc: `odd/tasks/pkms.md`

## 1. Product vision

A personal, local-first knowledge base for engineering students, researchers and teachers that
borrows the hierarchy of OneNote, the block editor of Notion, the link graph of Obsidian and the
versioned history of GitHub. The user owns the data: everything works offline, lives in an open
on-disk format (IndexedDB locally, JSON + Markdown in a Git repository remotely), and can be
exported in full at any time without a vendor account.

**Success statement:** a person can take lecture notes, attach images/PDFs, write code, math and
diagrams, search everything offline, back up/restore the whole library, and version it in a GitHub
repository they own — with an explicit, never-silent conflict flow.

## 2. Target users / jobs

| Persona | Job to be done | Pain today |
| --- | --- | --- |
| Engineering student | Lecture + lab notes per course, code snippets, formulas, diagrams | Notes scattered across apps, lost when a service dies, no versioning |
| Researcher (master/PhD) | Literature notes with citations, experiment logs, figures, PDFs | Citations and notes are separate tools; export is lossy |
| Teacher | Course material, exercises, templates, printable PDF | Reusing structure is manual; publishing is manual |

## 3. Goals and non-goals

Goals (MVP → Phase 3):
- G1 Hierarchical library (notebook → chapter → subchapter → page) with rich metadata and trash.
- G2 Block editor that covers text formatting, code, math, Mermaid, tables, callouts, images, files.
- G3 Local-first persistence with autosave and a visible save status; full offline operation.
- G4 Global search over titles, content and tags.
- G5 Explicit, lossless-canonical GitHub sync (JSON canonical, Markdown projection) with history.
- G6 Portability: complete backup/restore and export (Markdown, HTML, PDF, DOCX, notebook archive).

Non-goals for MVP:
- Real-time multi-user collaboration, AI assistant, semantic search, mobile apps, Kubernetes.

## 4. Functional requirements

### FR-1 Library & organisation
- FR-1.1 Notebooks have title, description, category, color, cover image, logo (image | emoji | icon), tags, favorite flag, archive timestamp, trash timestamp, order.
- FR-1.2 Chapters nest arbitrarily (chapter → subchapter → …); pages can live in a chapter or at notebook root.
- FR-1.3 Create, edit, delete (soft → trash), duplicate (deep copy of subtree incl. pages), move (re-parent), reorder (drag & drop, persisted order).
- FR-1.4 Tags are free-form strings, normalized (trim, lowercase key, max 64 chars); filterable.
- FR-1.5 Favorites flag on notebooks, chapters and pages.
- FR-1.6 Archive hides an item from the tree without deleting; restore from archive.
- FR-1.7 Trash: deleting moves the item (and its subtree) to trash; restore puts it back to its previous parent; permanent delete only from trash after explicit confirmation.
- FR-1.8 Hierarchical navigation in the left panel and an automatic table of contents in the right panel.

### FR-2 Block editor
- FR-2.1 Marks: bold, italic, underline, strike, inline code, text color, highlight, link; font family; font size.
- FR-2.2 Blocks: paragraph, H1–H6, bullet list, ordered list, task list (checkboxes), blockquote, horizontal rule, code block with syntax highlight, math (inline + block via KaTeX), Mermaid diagram, table (editable rows/cols), definition block, callout (warning / observation / note).
- FR-2.3 Block alignment, indent (list levels / block indent), line height and spacing controls.
- FR-2.4 Undo/redo, keyboard shortcuts, copy/paste, drag handle to reorder blocks.
- FR-2.5 Footnotes (reference + definition).
- FR-2.6 Autosave (debounced ~800 ms) with status indicator: `saved` / `saving` / `unsaved changes` / `error`.
- FR-2.7 Reordering blocks via drag handle (ProseMirror drag handle must move the node in the doc).

### FR-3 Images & files
- FR-3.1 Insert image from device, clipboard paste, drag & drop into editor.
- FR-3.2 Image node: resize (width %), alignment (left/center/right), caption, alt text, replace, delete.
- FR-3.3 Notebook logo/cover from uploaded image, emoji or icon.
- FR-3.4 PDF attachments as file blocks; opens in a viewer.
- FR-3.5 Assets are content-addressed (sha-256) and referenced by id from the document, so moving/renaming pages never breaks references.
- FR-3.6 Validation: MIME allow-list, magic-byte sniff, per-file size limit (images ≤ 10 MB, PDF ≤ 25 MB), total quota warning.

### FR-4 GitHub integration
- FR-4.1 Authenticate with GitHub (OAuth Device Flow). Token never stored in the repo or in exported data; stored in the OS keychain (Tauri) or in an HttpOnly server session (web).
- FR-4.2 List / create repositories (public or private); minimal scopes (`repo` for private repos only when needed, `public_repo` otherwise).
- FR-4.3 Link a notebook to `{owner, repo, branch, path}`.
- FR-4.4 Manual sync and configurable automatic sync (on save idle / on interval / on reconnect).
- FR-4.5 Commit messages describe the change set (e.g. `sync: 3 pages updated, 1 asset added`).
- FR-4.6 History (commits touching the notebook path) and restore of a previous version of a page/notebook.
- FR-4.7 Import a notebook from a repository (or any folder following the layout).
- FR-4.8 Conflict resolution is explicit: per-page three-way detection; user chooses local, remote, or duplicate-as-conflict-copy. Remote changes are never overwritten silently.
- FR-4.9 Serialization: page JSON is canonical; Markdown is generated. A lossy-projection report lists constructs Markdown cannot represent (text color, highlight, font family/size, merged cells, image resize, callouts as typed blocks, Mermaid except as fence, footnotes if unsupported).
- FR-4.10 Confirm before publishing content to a public repository (and on first sync to a public repo).

### FR-5 Productivity & portability
- FR-5.1 Global search across titles, content, tags (ranked: title > tag > content).
- FR-5.2 Offline operation: all reads/writes against local store; no network required.
- FR-5.3 Backup (single JSON archive incl. assets base64) and restore with validation; optional scheduled export.
- FR-5.4 Markdown import (files/folders → notebook/pages) and export (single page / notebook).
- FR-5.5 Export PDF (images, equations, formatting), HTML, DOCX.
- FR-5.6 Wiki links `[[Page title]]` between notes + backlinks panel.
- FR-5.7 Custom templates (create from a page, insert into a new page).
- FR-5.8 Focus mode (hide side panels), theme light/dark/system.
- FR-5.9 Pending-operation queue recovered after reconnect.
- FR-5.10 Export whole notebook with its assets (zip).

### FR-6 Academic & technical
- FR-6.1 Reference manager: DOI lookup, BibTeX import, IEEE and APA citation formatting, cite in text.
- FR-6.2 Equations, matrices (KaTeX), network diagrams, cloud/architecture diagrams (Mermaid), code docs.
- FR-6.3 Bidirectional links + knowledge graph view.
- FR-6.4 (Phase 4) AI assistant, semantic search, exam generation, real-time collaboration. Any AI call requires explicit user authorization per notebook; private notes never sent by default.

## 5. Non-functional requirements

| ID | Requirement | Target / verification |
| --- | --- | --- |
| NFR-1 | Data integrity | All writes go through repository layer inside Dexie transactions; schema migrations versioned; backup/restore round-trips byte-identical JSON |
| NFR-2 | Security | Allow-list MIME + magic bytes; sanitize/validate rich content on import/render (no raw HTML nodes); tokens never persisted in IndexedDB/repo/export; CSP; no secrets in repo |
| NFR-3 | Accessibility | Keyboard operable tree/editor/toolbar, ARIA roles, focus visible, contrast AA, skip links |
| NFR-4 | Performance | Notebook with 1 000 pages: tree renders < 200 ms (virtualized/lazy), search < 300 ms, editor typing remains smooth (debounced persistence) |
| NFR-5 | Maintainability | Modular layers (domain / persistence / sync / ui), TypeScript strict, pure functions for serialization |
| NFR-6 | Recoverability | Crash-safe autosave (debounced writes, last write wins per page), trash, backups, sync history |
| NFR-7 | Migrations | Dexie versioned schema with upgrade functions; page JSON `schemaVersion` field |
| NFR-8 | Tests | Unit (domain, serializers, search), integration (repositories, sync conflict engine), E2E (autosave, offline recovery, export, images, GitHub conflicts mocked at HTTP boundary) |
| NFR-9 | Honesty | A feature is "done" only when a test exercises its real behavior; no mocked-in-app integrations presented as real |

## 6. Acceptance criteria (measurable, per area)

| AC | Criterion | Test |
| --- | --- | --- |
| AC-1 | Creating notebook/chapter/subchapter/page persists and survives reload | integration repo test + E2E reload |
| AC-2 | Dragging a page into another chapter updates `parentId` and order deterministically | unit test on reorder/move functions |
| AC-3 | Deleting a parent moves the whole subtree to trash; restore returns it to original parent | repo test |
| AC-4 | Autosave writes changes ≤ 1 s after last keystroke and status returns to `saved` | E2E with fake timers/status assertion |
| AC-5 | Editor round-trip: doc JSON → editor → doc JSON preserves all node types | unit + integration |
| AC-6 | Image paste/upload stored content-addressed; moving page keeps image visible | E2E + repo test |
| AC-7 | Invalid MIME or oversize file rejected with visible error and no asset stored | unit test |
| AC-8 | Search finds page by title, tag and body text, offline | unit + E2E |
| AC-9 | Backup then restore into empty DB reproduces notebook tree + docs + assets | integration test |
| AC-10 | Markdown export contains headings/tables/code fences/math; lossy report lists color/highlight | unit test |
| AC-11 | Sync: local edit + remote edit on same page → conflict reported, no overwrite until user chooses | sync engine unit tests |
| AC-12 | Offline edits queue and replay on reconnect in order | engine test |
| AC-13 | Public-repo publish requires explicit confirmation | unit/E2E |
| AC-14 | No token/secret appears in any IndexedDB table, export or repository artifact | unit test scanning serialized outputs |
| AC-15 | Schema migration v1→v2 preserves data | migration test |

## 7. Risks

- R1 Rich-text canonical JSON vs Markdown projection mismatch → mitigated by lossy report and JSON canonical.
- R2 GitHub sync conflict semantics → per-page three-way compare with content hashes, never blind overwrite.
- R3 Editor performance with huge docs → Tiptap node views + debounced persistence.
- R4 Token exposure in a browser app → Phase 3 requires server-side session (FastAPI) or Tauri keychain; MVP ships GitHub-free.
- R5 Scope creep → phased backlog; MVP excludes backend, AI, collaboration.
