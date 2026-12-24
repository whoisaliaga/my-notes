# Wireframes & UI/UX specification

Minimalist, professional, IDE-like. Three panels; language: restrained neutral surfaces, one
accent color, no decorative chrome. Layout is CSS grid with resizable columns persisted in settings.

## 1. Desktop layout (≥ 1024px)

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ Top bar:  [☰] [🔍 Search…  Ctrl+K]        Notebook › Chapter › Page     [● Saved] [☀] [⛶] │
├───────────────────────┬─────────────────────────────────────────┬────────────────────────┤
│ LEFT (260–360px)      │ CENTER (flex)                            │ RIGHT (240–340px)      │
│ ┌ Library ───────────┐│ ┌ Toolbar (sticky, wraps) ────────────┐ │ ┌ Tabs ──────────────┐ │
│ │ [+ Notebook] [⚙]   ││ │ B I U S H1▾ •≡ ☑ ❝ {} ƒx ▦ ⎘ ─═     │ │ │ Index │ Props │ Refs │ │
│ ├ Favorites ─────────┤│ │ Aa▾ 12▾  A●  🖍  ≡  ↕  🔗           │ │ ├────────────────────┤ │
│ │ ★ Linux 101        ││ └──────────────────────────────────────┘ │ │ On this page       │ │
│ │ ★ Lecture 3        ││ Breadcrumb: Linux 101 › Filesystem › …   │ │  • Intro           │ │
│ ├ Notebooks ─────────┤│                                          │ │  • Mounting        │ │
│ │ ▾ 📘 Linux 101     ││  [H1] Filesystem                        │ │  • Permissions     │ │
│ │   ▾ 01 Introducción││  Paragraph text with **bold** …          │ │                    │ │
│ │     • Apuntes      ││  ┌ callout: warning ─────────────────┐   │ │ Tags: [linux] [+]  │ │
│ │   ▾ 02 Filesystem  ││  │ ⚠ Be careful with rm -rf          │   │ │ Words: 1 240       │ │
│ │     • apuntes      ││  └────────────────────────────────────┘  │ │ Updated: 2 min ago │ │
│ │   ▸ 03 Comandos    ││  ┌ code python ──────────────────────┐  │ │                    │ │
│ │                    ││  │ def hi():                         │  │ │ GitHub sync         │ │
│ │                    ││  └────────────────────────────────────┘  │ │ ● linked  main      │ │
│ ├ Trash / Archive ──┤│  ⠿ drag-handle appears on block hover    │ │ Last: 2 h ago [Sync]│ │
│ │ 🗑 Trash (2)       ││                                          │ │                    │ │
│ └────────────────────┘│                                          │ └────────────────────┘ │
└───────────────────────┴─────────────────────────────────────────┴────────────────────────┘
```

## 2. Interactions

### Left panel — Library
- Header: `+ Notebook`, search field (filters tree), `☆` filter toggle.
- Sections: Favorites (starred items), Notebooks (tree), collapsible "Archived" and "Trash" drawers at bottom.
- Tree rows: disclosure caret (▸/▾), logo/icon, title, hover actions (⋯ menu: Rename, Duplicate, Move…, Archive, Delete). Keyboard: ↑/↓ move, →/← expand/collapse, Enter open, F2 rename, Delete → trash, Ctrl/Cmd+Z undo toast.
- Drag & drop: pointer-based (mouse/touch/keyboard via menu "Move to…"): drop above/below = reorder, drop onto chapter = re-parent. Drop indicator line 2px accent. Invalid targets (page as parent, descendant move) show `not-allowed` cursor.
- Notebook form dialog: Title*, Description, Category, Color swatches, Cover image (upload/remove), Logo (segmented: Image | Emoji | Icon with picker), Tags input (chips, Enter/comma), Save/Cancel.
- Deletion always opens a confirm dialog that names the item and states whether it goes to Trash (recoverable) or is permanent (from within Trash).

### Center — Editor
- Breadcrumb; editable page title (large, placeholder "Untitled page"); save status pill: `● Saved` (green) / `◌ Saving…` / `● Unsaved changes` / `⚠ Save failed — retry`.
- Toolbar groups (wrap, dividers, tooltips with shortcut):
  1. Undo/Redo · 2. Block type select (Text, H1–H6, Bullet, Numbered, Checklist, Quote, Code, Math, Mermaid, Table, Callout, Definition) · 3. Marks B I U S code · Highlight color · Text color · 4. Font family · Font size · 5. Align (left/center/right/justify) · Indent/Outdent · Line height · Block spacing · 6. Link, Image, File/PDF, Footnote, Horizontal rule.
- Block hover: drag handle `⠿` (reorder) and `+` insert below. Drag handle drags node to new position.
- Slash command `/` menu for block insertion (code, math, mermaid, callout, definition, table, footnote).
- Images: selected image shows floating bar (align L/C/R, width slider 25–100 %, caption, alt, replace, delete).
- Code block: language select (Plain, Bash, Python, Go, JSON, YAML, TypeScript, SQL, C, Rust, Markdown, HTML, CSS), copy button, monospace, line numbers optional.
- Math: inline `$…$` and block `$$…$$` rendered by KaTeX; invalid TeX shows inline error, never crashes.
- Mermaid: split view (source ⇄ rendered diagram); parse error panel with message.
- Empty states: no page selected → centered "Select or create a page"; page empty → placeholder "Start writing, or type / for blocks".
- Focus mode (`⛶` / F11-like shortcut): hides left/right panels, centers editor at 800px measure.

### Right panel — Inspector
- Tabs: **Index** (auto TOC from headings H1–H6, click scrolls; active heading highlighted; major sections only, expandable), **Properties** (title, tags editor, favorite, archive, word count, updated at, created at), **Refs** (references list from citations; outbound/inbound links / backlinks), plus a **Sync** card at the bottom (state: not linked / linked / syncing / conflict / error; buttons: Link repository…, Sync now, History…, Resolve conflict…).
- Conflicts show count badge; clicking opens the conflict dialog.

### Dialogs
- **Confirm destructive**: title, description naming the item and recovery possibility, Cancel (default focus) + Destructive button.
- **Search (Ctrl/Cmd+K)**: overlay with input, results grouped by notebook; each hit shows title, matched path, snippet with highlighted term, matched-in chips (title/tag/content). Keyboard ↑↓ Enter Esc.
- **Conflict resolution**: lists conflicting page with side-by-side preview (Local / Remote) and three actions: "Keep local", "Use remote", "Keep both (copy)". Nothing applied until chosen.
- **Publish to public repo**: explicit checkbox "I understand this repository is public and this content will be visible to everyone" + Confirm.
- **Backup/Restore**: export JSON archive; import with choose replace/merge and a preview summary.
- **Export**: page/notebook → Markdown, HTML, PDF (print), DOCX; shows lossy-projection report when applicable.

## 3. Responsive / small screens

- < 1024px: left panel becomes a drawer (☰), right panel an overlay sheet; editor full width. Touch targets ≥ 44px; drag handle hit area enlarged.
- Panels resizable by dragging the 4px separators (double-click separator resets); collapse buttons in each panel header; widths persist in `settings`.

## 4. Accessibility

- Landmarks: `header`, `nav` (library with `role="tree"` / `treeitem`, `aria-expanded`, `aria-level`, `aria-current`), `main` (editor `aria-label="Page editor"`), `aside`.
- Focus visible ring 2px accent on all interactive elements; skip link to editor.
- All icon buttons have `aria-label` + tooltips; dialogs use `role="dialog" aria-modal` with focus trap, Esc to close, focus restored.
- Color contrast ≥ 4.5:1 in both themes; never color-only state (status has text label).
- Keyboard shortcuts: Ctrl/Cmd+K search, Ctrl/Cmd+S force save, Ctrl/Cmd+B/I/U, Ctrl/Cmd+Alt+1..6 headings, Ctrl/Cmd+Shift+7/8 lists, Ctrl/Cmd+Enter save/exit, Alt+1/2/3 focus panels, Ctrl/Cmd+\\ collapse side panels, F2 rename, Delete trash, Ctrl/Cmd+Z/Y undo/redo.

## 5. Visual tokens

- Themes: `system` | `light` | `dark` via `prefers-color-scheme` + `data-theme` attribute.
- Surfaces: background, panel, border, muted; one accent (user-selectable notebook color stays on notebook only).
- Typography: UI sans (Inter/system-ui), editor content uses chosen font family; editor measure max 760px; line-height controls 1.2–2.0.
- Motion: 120ms ease for panel collapse; none for editor typing; respects `prefers-reduced-motion`.

## 6. Error & empty states catalogue

| Situation | UI |
| --- | --- |
| No notebooks | Empty library: illustration-less card "Create your first notebook" + button |
| No pages | "Create a page to start writing" |
| Save failure (quota/IO) | Status pill red + toast with "Retry" and error code |
| Search no results | "No results for “term”" + suggestion to clear filters |
| Offline (no GitHub) | Sync card shows "Offline — changes saved locally and queued" |
| GitHub 401 | "Session expired — sign in again" (no token shown) |
| Conflict | Badge + dialog, blocks sync of that page only |
| Invalid file | Toast "Unsupported file type: application/x-msdownload (allowed: PNG, JPEG, WebP, GIF, PDF)" |
