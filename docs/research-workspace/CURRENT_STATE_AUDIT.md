# Current State Audit — RW-00.0

**Método:** auditoría de solo lectura sobre el working tree en `/home/judainho/Desktop/my-notes`.
No se modificó código fuente, no se ejecutaron comandos de git que muten el repo, no se instalaron
dependencias y no se hicieron llamadas reales a GitHub/Google Drive.

## 1. Estado del repositorio (verificado)

| Dato | Valor |
| --- | --- |
| Rama activa | `main` |
| Commit HEAD | `6debc93b9ceffb331401051632867e7ef77cfd71` — `feat(editor): collapsible toggle block with markdown details projection and toolbar option` |
| Working tree (tracked) | 3 archivos modificados, 0 staged |
| Archivos modificados | `src/editor/EditorPane.tsx`, `src/editor/Toolbar.tsx`, `src/editor/extensions.tsx` |
| Archivos nuevos sin trackear | `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx`, `src/editor/blockActions.ts`, `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts` |
| Diff tracked | `src/editor/EditorPane.tsx` +3, `src/editor/Toolbar.tsx` -39/+1, `src/editor/extensions.tsx` +2 |
| Archivos staged | ninguno |
| Repositorio remoto configurado | `origin` → `https://github.com/whoisaliaga/my-notes.git` (ver `docs/plan-options-1-4.md`, sección final) |

NINGUNO de los cambios preexistentes del propietario fue descartado, movido ni modificado durante la
auditoría. Los únicos archivos creados por esta fase están bajo `docs/research-workspace/`.

### 1.1 Cambios pendientes del editor (preservados, no modificados)

Los cinco archivos no trackeados + tres modificados implementan la **Option 3 parcial**
(`docs/plan-options-1-4.md` §3.1–3.3):

- `src/editor/blockActions.ts`: exporta `applyBlock(editor, value)`, extraído de
  `Toolbar.tsx` (la Toolbar ahora lo importa en `Toolbar.tsx:31`). Mapea tipos de bloque
  (`paragraph`, `heading:N`, `callout:N`, listas, `blockquote`, `codeBlock`, `definition`,
  `toggleBlock`, `blockMath`, `mermaid`).
- `src/editor/slashMenu.ts` (296 líneas): extensión Tiptap `SlashMenu` con `@tiptap/suggestion`,
  comandos agrupados (`Basic` / `Blocks` / `Insert`), filtro por label/keywords, guardas de
  disparo (`/` al inicio o tras espacio, no dentro de code block). Registrada en
  `src/editor/extensions.tsx:212`.
- `src/editor/InlineMenus.tsx`: `EditorBubbleMenu` (negrita, itálica, subrayado, tachado,
  highlight, código, link) sobre selección de texto fuera de code blocks, y `TableToolbar`
  (agregar/borrar fila/columna, merge/split, cabecera, borrar tabla). Montados en
  `EditorPane.tsx:252` y `EditorPane.tsx:354`.
- Tests nuevos: `src/editor/slashMenu.test.ts` (14 casos) y `src/editor/InlineMenus.test.tsx`
  (12 casos), ambos verdes en la corrida de la sección 2.
- Estado: **funcional y con tests verdes, pero sin commitear** (hallazgo H-03).

## 2. Verificaciones ejecutadas

| Comando | Resultado |
| --- | --- |
| `pnpm typecheck` (`tsc --noEmit`) | exit 0, sin errores |
| `pnpm test` (`vitest run`) | exit 0 — **33 archivos de test, 360 tests passed**, 4.14 s |
| `git status --short` | 3 modificados + 5 sin trackear (sección 1) |
| `git log --oneline -20` | HEAD `6debc93`; últimos 20 commits en `main` |
| `find src -name '*.test.*'` | 33 archivos de test |
| `grep` de capacidades ausentes | sin coincidencias para PDF.js, Google Drive/PKCE, BibTeX/RIS/CSL/Crossref, `@tauri-apps/plugin-fs`/watcher, flashcards/SRS, IA/embeddings |

**Limitaciones de la verificación:** no se ejecutó la aplicación de forma interactiva, ni
`pnpm build`, ni el binario Tauri; no se probaron flujos reales contra GitHub (no hay credenciales
ni red autorizada en esta fase); no existe suite E2E en el repo. Por eso las capacidades de UI y
las integraciones externas se clasifican como PASS a nivel de código + tests unitarios/integración
y NOT VERIFIED para validación interactiva/real (ver §4).

### 2.1 Cobertura de tests (archivos y cantidad de casos)

| Área | Archivos (casos) |
| --- | --- |
| Data layer | `backup.test.ts` (3), `links.test.ts` (13), `migration.test.ts` (1), `repository.test.ts` (24) |
| Domain | `domain.test.ts` (27), `exportDocx.test.ts` (10), `graph.test.ts` (12), `markdownImport.test.ts` (22), `notebookZip.test.ts` (7), `renderHtml.test.ts` (22), `searchQuery.test.ts` (8) |
| Editor | `editor.test.ts` (14), `findReplace.test.ts` (8), `InlineMenus.test.tsx` (12), `slashMenu.test.ts` (14) |
| State | `sync.test.ts` (12), `workspace.test.ts` (7) |
| Sync | `auth.test.ts` (11), `githubTransport.test.ts` (11), `importRepo.test.ts` (9), `syncEngine.test.ts` (28), `tokenStore.test.ts` (7), `transportFactory.test.ts` (3) |
| UI | `ConflictDialog.test.tsx` (5), `ExportDialog.test.tsx` (5), `GitHubDialog.test.tsx` (10), `GraphDialog.test.tsx` (5), `HistoryDialog.test.tsx` (2), `ImportDialog.test.tsx` (5), `InspectorPanel.test.tsx` (11), `LibraryPanel.test.tsx` (7), `SearchDialog.test.tsx` (6), `usePanels.test.tsx` (5) |

**Sin tests:** E2E de navegador, accesibilidad automatizada, performance con 1.000 páginas,
seguridad (path traversal / fuga de secretos), migraciones más allá de v1→v2, Tauri runtime
(keychain, clipboard). Confirmado: `package.json` no incluye Playwright/Cypress.

## 3. Stack y versiones reales

| Componente | Versión declarada (`package.json` / `Cargo.toml`) |
| --- | --- |
| Next.js | `^16.5.3` |
| React / React DOM | `^19.3.1` |
| TypeScript | `^7.1.2` (strict, `noUncheckedIndexedAccess`) |
| Tiptap | `@tiptap/core`, `@tiptap/react`, extensiones `^3.35.3` |
| ProseMirror | `@tiptap/pm` `^3.35.3` |
| Dexie | `^4.4.7` |
| Zustand | `^5.1.1` |
| Zod | `^4.6.7` |
| Marked | `^18.4.4` |
| DOCX | `docx` `^9.21.0` |
| ZIP | `fflate` `^0.8.4` |
| Mermaid | `^13.0.0` |
| KaTeX | `^0.19.1` |
| Tauri API | `@tauri-apps/api` `^2.13.0` |
| Vitest | `^5.1.2` |
| Tailwind | `^4.3.5` |
| Rust | edition 2021, `rust-version = "1.77"`; `tauri = "2"`; `keyring = "3"` (features `async-secret-service`, `async-io`, `crypto-rust`) |
| Bundle Tauri | `targets: ["deb"]`, `identifier: dev.mynotes.pkms`, `version: 0.1.0` |

## 4. Matriz de funcionalidades existentes

Clasificación: **PASS** = implementada y verificada por tests/código en esta auditoría;
**PARTIAL** = implementada parcialmente o sin validación suficiente;
**FAIL** = implementada con error comprobado; **NOT IMPLEMENTED** = no existe;
**NOT VERIFIED** = evidencia insuficiente para afirmar comportamiento real.

> Nota honesta: no se ejecutó la app interactivamente en esta fase, por lo que "PASS" significa
> "implementada y cubierta por tests automatizados o por artefactos verificables en el repo", y
> "NOT VERIFIED" se reserva para las partes que requieren ejecución real (UI, GitHub remoto,
> desktop runtime). No se encontraron defectos funcionales comprobados (FAIL) dentro del alcance
> de la auditoría.

| # | Funcionalidad | Estado | Evidencia |
| --- | --- | --- | --- |
| F-01 | Jerarquía libreta → capítulo → subcapítulo → página | PASS | `src/domain/types.ts:57-87` (`Item.kind: "chapter" \| "page"`, `parentId`), `src/data/repository.ts`, `src/ui/LibraryPanel.tsx`, `src/data/repository.test.ts` (`describe("items (chapters, subchapters, pages)")` 24 tests) |
| F-02 | Etiquetas, favoritos, archivo y papelera con restauración | PASS | `Item.tags/favorite/archivedAt/trashedAt/trashedFrom` (`src/domain/types.ts`), `LibraryPanel.tsx` (Favorites, Archived, Trash, Tags), `repository.test.ts` |
| F-03 | Plantillas | PASS | `src/data/repository.ts:894-914` (`listTemplates`, `saveTemplate`, `deleteTemplate`), `src/ui/Dialogs.tsx`, `repository.test.ts` (`settings & templates`) |
| F-04 | Editor Tiptap (marcas, títulos, listas, checklists, citas, HR) | PASS | `src/editor/extensions.tsx` (`StarterKit`, `TextStyle`, `Color`, `FontFamily`, `FontSize`, `LineHeight`, `Highlight`, `TextAlign`, `TaskList`, `Table`), `src/editor/editor.test.ts` |
| F-05 | Tablas editables | PASS | `Table.configure({ resizable: true })` + `TableRow/Header/Cell` (`extensions.tsx`), `editor.test.ts` "supports table commands" |
| F-06 | Callouts, bloques de definición | PASS | `src/editor/nodes/Callout.ts`, `src/editor/nodes/Definition.tsx`, `validateDoc` allow-list (`src/domain/validation.ts:58-92`), tests de proyección |
| F-07 | Notas al pie | PASS | `src/editor/nodes/Footnote.ts`; nodos `footnoteRef`/`footnoteDef` en `validation.ts` |
| F-08 | Bloques de código con resaltado de sintaxis | PASS | `CodeBlockLowlight.configure({ lowlight })` con `lowlight` `common` (`extensions.tsx:36,172`), toolbar de lenguajes en `Toolbar.tsx` |
| F-09 | KaTeX (inline y bloque) | PASS | `InlineMath`/`BlockMath` con `MATH_KATEX_OPTIONS = { throwOnError: false, trust: false, strict: "ignore" }` (`extensions.tsx:38`) |
| F-10 | Mermaid | PASS | `src/editor/nodes/Mermaid.tsx`, nodo `mermaid` en allow-list; export HTML/DOCX con fallback a código fuente (`renderHtml.ts:25`, `exportDocx.ts:47`) |
| F-11 | Imágenes (upload/paste/drop, caption, alt, ancho, alineación, reemplazo, borrado) | PASS | `src/editor/nodes/PkmsImage.tsx`, `src/data/assets.ts` (`putAsset`, sha256, dedupe por notebook), `validation.ts:164-172` (PNG/JPEG/WebP/GIF ≤ 10 MB) |
| F-12 | Adjuntos PDF en notas | PARTIAL | Existe el nodo `FileAttachment` y el asset `application/pdf` ≤ 25 MB (`validation.ts:171`), pero **no** hay visor PDF integrado (solo tarjeta/adjunto). Ver F-26 |
| F-13 | Toggle blocks (colapsables) | PASS | Commit `6debc93`; `src/editor/nodes/ToggleBlock.tsx`; `editor.test.ts:201-253`; proyección Markdown a `<details>` (`markdown.ts:212-222`) |
| F-14 | Wiki links `[[...]]` con sugerencias | PASS | `src/editor/nodes/WikiLink.ts`, `src/editor/wikiSuggestion.ts`, `editor.test.ts:154-198`, `domain.test.ts:415-473` |
| F-15 | Backlinks y outgoing links | PASS | Tabla Dexie v2 `links` (`src/data/db.ts:65-89`), `src/data/links.ts`, `src/ui/InspectorPanel.tsx` (`RefsTab`), `src/data/links.test.ts` (13 tests), `migration.test.ts` |
| F-16 | Grafo de conocimiento | PASS | `src/domain/graph.ts` (`buildGraph`, `layoutGraph` con Fruchterman–Reingold determinista, tope por defecto 800 nodos), `src/ui/GraphDialog.tsx`, `graph.test.ts` (12 tests) |
| F-17 | Búsqueda global (título, contenido, tags) | PASS | `src/data/searchIndex.ts` (score título 100 / tag 50 / contenido 30), `src/ui/SearchDialog.tsx`, `src/state/workspace.ts` |
| F-18 | Búsqueda con filtros `tag:` / `notebook:` | PASS | `src/domain/searchQuery.ts`, `searchQuery.test.ts` (8 tests), `SearchDialog.test.tsx` |
| F-19 | Find & replace dentro de la página | PASS | `src/editor/findReplace.ts`, `findReplace.test.ts` (8 tests), `EditorPane.tsx` |
| F-20 | Importación Markdown (archivos y carpeta) | PASS | `src/domain/markdownImport.ts` (usa `marked` lexer), `src/ui/ImportDialog.tsx`, `markdownImport.test.ts` (22 tests). Soporta negrita/itálica/tachado/código/enlaces/imágenes, títulos, listas, tareas, citas, code fences (incl. `mermaid`), tablas, HR, `$$…$$` block math, wiki links; **descarta HTML crudo** con nota (`RAW_HTML_NOTE`) y no importa assets que no sean imágenes |
| F-21 | Exportación Markdown | PASS | `src/domain/markdown.ts` (`renderMarkdown`), tests `domain.test.ts:172+`; reporta `lossy` |
| F-22 | Exportación HTML / DOCX / PDF / ZIP de notebook | PASS (con limitaciones documentadas) | `src/domain/renderHtml.ts` (22 tests, Mermaid como fuente, KaTeX requiere stylesheet del host), `src/domain/exportDocx.ts` (10 tests; PDF embebido/OTROS formatos no soportados como imagen; notas al pie como texto; Mermaid como fuente; ecuaciones como texto LaTeX), `src/domain/notebookZip.ts` (7 tests), `src/ui/ExportDialog.tsx` (PDF vía `window.print()`, solo PNG/JPEG/GIF en DOCX) |
| F-23 | Backup y restore JSON | PASS | `src/data/backup.ts` (`BACKUP_SCHEMA_VERSION = 1`, valida con Zod, incluye assets base64 y settings), `src/ui/BackupDialog.tsx`, `backup.test.ts` (3 tests) |
| F-24 | Integración GitHub: repos, linking, sync, conflictos, historial | PASS (código + tests) / NOT VERIFIED (contra GitHub real) | `src/sync/githubTransport.ts` (`https://api.github.com`, endpoints `/user`, `/user/repos`, etc.), `src/sync/syncEngine.ts` (`syncNotebook:915`, `resolveConflict:1165`, `restorePageFromCommit:1301`, `confirmPublicPublish:1336`), `src/ui/GitHubDialog.tsx`, `ConflictDialog.tsx`, `HistoryDialog.tsx` |
| F-25 | OAuth Device Flow de GitHub | PASS (unit) / NOT VERIFIED (real) | `src/sync/auth.ts` (`startDeviceFlow`, `pollDeviceFlow`, `connectGitHub`; `SLOW_DOWN_STEP_MS = 5_000`), `auth.test.ts` (11 tests). Requiere `NEXT_PUBLIC_GITHUB_CLIENT_ID` (`CLIENT_ID_MISSING_MESSAGE`, auth.ts:41) |
| F-26 | Resolución explícita de conflictos | PASS | `syncEngine.ts:1165` (`resolveConflict`), `src/ui/ConflictDialog.tsx`, `ConflictDialog.test.tsx` (5 tests), `syncEngine.test.ts:231` + `:519` (metadatos de notebook) |
| F-27 | Historial y restauración | PASS | `restorePageFromCommit` (`syncEngine.ts:1301`), `HistoryDialog.tsx`, `HistoryDialog.test.tsx` (2 tests), `syncEngine.test.ts:591` |
| F-28 | Auto-sync | PASS | `src/state/sync.ts`: modos `manual`/`after-save`/`interval` (default `manual`, intervalo 5 min, debounce 30 s `AFTER_SAVE_DEBOUNCE_MS`), listener `online`, guard `inFlight`; `state/sync.test.ts` (12 tests) |
| F-29 | Aplicación de escritorio Tauri 2 (Linux) | PASS (artefacto) / NOT VERIFIED (runtime en esta auditoría) | `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs` (solo comandos `keychain_set/get/delete`), `docs/desktop.md`; artefactos presentes en `src-tauri/target/release/bundle/deb/my-notes_0.1.0_amd64.deb` y binario `src-tauri/target/release/my-notes` |
| F-30 | Persistencia IndexedDB/Dexie con migraciones | PASS | `src/data/db.ts` (v1 en línea 51, v2 con upgrade en línea 65), `migration.test.ts` (v1→v2) |
| F-31 | Slash menu, bubble menu y barra de tablas | PASS (working tree, **sin commit**) | `src/editor/slashMenu.ts`, `src/editor/InlineMenus.tsx`, `src/editor/blockActions.ts`, `slashMenu.test.ts` (14), `InlineMenus.test.tsx` (12) |
| F-32 | Modo lectura / tipografía configurable / numeración de secciones | NOT IMPLEMENTED | `docs/plan-options-1-4.md:200-211` (§3.6, §3.7); `grep` de `readingMode`/`sectionNumbering` sin coincidencias en `src` |
| F-33 | Vault de archivos reales y explorador de archivos | NOT IMPLEMENTED | Sin `@tauri-apps/plugin-fs`, sin plugin `dialog`/`opener`; `src-tauri/capabilities/default.json` solo `core:default`; solo assets image/PDF (`validation.ts:164-172`) |
| F-34 | Visor PDF integrado | NOT IMPLEMENTED | `grep` de `pdfjs|pdf.js|PDFDocumentProxy|getDocument` sin coincidencias en `src` ni dependencias |
| F-35 | Anotaciones sobre PDF | NOT IMPLEMENTED | Ídem anterior |
| F-36 | Gestor de referencias académicas (BibTeX/RIS/CSL/DOI/IEEE/APA) | NOT IMPLEMENTED | `grep` de `bibtex|\.ris|csl|crossref|zotero` sin coincidencias en `src`; `docs/plan-options-1-4.md:214-256` (Option 4 pendiente) |
| F-37 | Google Drive / OAuth PKCE | NOT IMPLEMENTED | `grep` de `googleapis|drive.google|pkce|code_verifier` sin coincidencias; CSP solo permite GitHub (`next.config.ts:19`, `src-tauri/tauri.conf.json:26`) |
| F-38 | Abstracción de proveedores de sincronización / coexistencia | NOT IMPLEMENTED | `syncEngine.ts` habla directamente con `GitHubTransport`; no hay `SyncProvider`/`SyncCoordinator` |
| F-39 | Learning Engine (flashcards/SRS) | NOT IMPLEMENTED | `grep` de `flashcard|spaced|anki|srs` sin coincidencias |
| F-40 | AI Research Engine | NOT IMPLEMENTED | `grep` de `openai|anthropic|ollama|embedding|semantic` sin coincidencias |
| F-41 | Builds Windows/macOS/Android/iOS | NOT IMPLEMENTED | `tauri.conf.json` bundle targets `["deb"]`; sin configuración móvil |
| F-42 | E2E / accesibilidad / performance / security tests | NOT IMPLEMENTED | `package.json` scripts solo `typecheck`, `test`, `build`; sin Playwright/Cypress; sin CI (ADR-9) |
| F-43 | API de plugins / temas de comunidad | NOT IMPLEMENTED | Sin código de plugins |

## 5. Arquitectura actual (verificada en código)

```mermaid
flowchart TB
  subgraph Web["Next.js 16 + React 19 (src/app, src/ui)"]
    UI["UI: 3 paneles + diálogos"]
    Store["Zustand workspace (src/state/workspace.ts)"]
    Editor["Tiptap v3 (src/editor)"]
    UI --> Store
    UI --> Editor
    Editor --> Store
  end

  subgraph Domain["Dominio puro (src/domain)"]
    Types["types.ts / validation.ts (allow-list)"]
    Layout["layout.ts (repo layout v1/v2)"]
    MD["markdown.ts (JSON -> MD + lossy)"]
    Import["markdownImport.ts (MD -> JSON)"]
    Export["renderHtml.ts / exportDocx.ts / notebookZip.ts"]
  end

  subgraph Data["Persistencia local (src/data)"]
    Repo["PkmsRepository (transacciones)"]
    DB[("IndexedDB / Dexie v2: notebooks, items, docs, assets, search, outbox, conflicts, settings, templates, syncState, links")]
    Assets["AssetRepository (sha256, ArrayBuffer)"]
    Search["searchIndex (tokens)"]
    Backup["backup.ts (JSON + base64)"]
    Repo --> DB
    Assets --> DB
    Search --> DB
  end

  subgraph Sync["Sincronización GitHub (src/sync, src/state/sync.ts)"]
    Engine["syncEngine.ts: syncNotebook / resolveConflict / restorePageFromCommit"]
    Auth["auth.ts device flow + tokenStore.ts"]
    Transport["githubTransport.ts (REST API v3)"]
    Engine --> Transport
    Auth --> Transport
  end

  subgraph Desktop["Tauri 2 (src-tauri)"]
    Rust["lib.rs: ventana + keychain_set/get/delete"]
    Keychain[("OS keychain: dev.mynotes.pkms / github_token")]
    Rust --> Keychain
  end

  Store --> Repo
  Repo --> Layout
  Layout --> MD
  Import --> Repo
  Export --> Repo
  Engine --> Repo
  Auth --> Rust
  Transport --> GH["GitHub REST API"]
  Web --> Desktop
```

## 6. Discrepancias entre documentación e implementación

| # | Documento | Afirmación | Realidad verificada | Impacto |
| --- | --- | --- | --- | --- |
| D-01 | `README.md:25` | "OAuth UI, repo link/create UI, conflict UI, history/restore UI, auto-sync, remote asset download, foreign repo import — **not implemented** — Phase 3" | Implementado y commiteado: `state/sync.ts`, `GitHubDialog.tsx`, `ConflictDialog.tsx`, `HistoryDialog.tsx`, `syncEngine.ts` (`putLargeFile`, descarga de assets, `importNotebookFromRepo`), tests verdes | Documental — confunde el punto de partida real |
| D-02 | `README.md:27` | "PDF/DOCX/HTML export, Markdown import, wiki links/backlinks, AI, citations, knowledge graph — **not implemented**" | Export PDF/HTML/DOCX, import Markdown, wiki links, backlinks y grafo están implementados y testeados; solo **AI** y **citations** siguen pendientes | Documental |
| D-03 | `README.md:29` | "the UI shows 'Phase 3' placeholders instead of fake sync buttons" | No existen dichos placeholders en `src/ui` (solo `src/domain/sample.ts:50` menciona "GitHub (Phase 3)" en texto de ejemplo) | Documental |
| D-04 | `docs/architecture.md:116` | ADR-2: "Tiptap v2 (ProseMirror)" | `package.json` usa `@tiptap/core ^3.35.3` (Tiptap v3) | Documental |
| D-05 | `odd/tasks/pkms.md:63-67` | T9 "in progress (worker)", T12/T13 pendientes; el Log termina en L7 (Sprint F) | T9 está implementado y commiteado; el commit `6debc93` (toggle block, Sprint G) no figura en el Log; el plan `docs/plan-options-1-4.md` no marca DONE las opciones 3/4 ni el Sprint G | Documental / trazabilidad |
| D-06 | `odd/tasks/pkms.md:67` | T12 agrupa referencias + enlaces bidireccionales + grafo | Enlaces bidireccionales y grafo ya están implementados; referencias siguen pendientes | Documental |
| D-07 | `README.md:76` | "No environment variables are required for the MVP (no network calls at all)" | Hay llamadas de red a GitHub en `src/sync/auth.ts` y `src/sync/githubTransport.ts` (requieren `NEXT_PUBLIC_GITHUB_CLIENT_ID`); el MVP original no las tenía, el estado actual sí | Documental |

## 7. Deuda técnica observada

- **DT-01 (ALTA):** el estado local depende exclusivamente del IndexedDB del webview
  (`docs/architecture.md:117` ADR-3; `src/data/db.ts`). No hay vault en disco ni reconstrucción
  desde archivos.
- **DT-02 (ALTA):** la sincronización está acoplada a GitHub (`syncEngine.ts` importa y usa
  `GitHubTransport`; no existe interfaz de proveedor). Agregar Google Drive como segundo escritor
  sin coordinación puede pisar datos.
- **DT-03 (ALTA):** la cobertura de formatos de adjuntos es solo imagen (PNG/JPEG/WebP/GIF ≤ 10 MB)
  y PDF ≤ 25 MB (`src/domain/validation.ts:164-172`); `.svg`, `.txt`, `.bib`, `.ris`, `.json`,
  `.csv`, `.docx`, `.pptx`, `.xlsx`, `.zip` no se pueden almacenar ni abrir.
- **DT-04 (MEDIA):** la proyección Markdown es lossy por diseño (`src/domain/markdown.ts`):
  underline como `<u>`, highlight como `==text==`, se descartan color/fuente/tamaño/interlineado
  (`markdown.ts:64-73`), ancho/alineación de imagen (`markdown.ts:102-115`), título de callout
  (`markdown.ts:204-205`), toggle como `<details>` HTML (`markdown.ts:212-222`, línea 219), definición aplanada
  (`markdown.ts:227-232`), celdas de tabla aplanadas a texto (`markdown.ts:181-200`).
- **DT-05 (MEDIA):** `README.md` y `odd/tasks/pkms.md` están desactualizados (D-01..D-07).
- **DT-06 (MEDIA):** el working tree tiene trabajo útil sin commitear (slash/bubble/tabla + tests);
  un checkout o limpieza accidental lo perdería.
- **DT-07 (MEDIA):** no hay E2E ni pruebas de rendimiento/accesibilidad/seguridad; los objetivos
  NFR-4 (1.000 páginas < 200 ms) no tienen verificación ejecutable en el repo.
- **DT-08 (BAJA):** `src/domain/validation.ts:275-280` (`isSafeRepoPath`) restringe a
  `[A-Za-z0-9._\-/]`; los nombres con caracteres no ASCII se normalizan vía `slugify`
  (`src/domain/text.ts:33-41`). A tener en cuenta al adoptar nombres de archivo arbitrarios del
  vault (no es un bug actual, pero sí un límite de diseño).

## 8. Conclusión del estado actual

El proyecto es un PKMS local-first funcional y bien testeado a nivel unitario/integrado (360
tests, typecheck limpio), con un editor Tiptap v3 muy completo, búsqueda, grafo, wiki links,
exportación/importación, backup y una integración GitHub completa con resolución de conflictos.
Lo que falta para el Research Workspace es de otra naturaleza: **sistema de archivos real (vault),
explorador, visor/anotador PDF, referencias bibliográficas, sincronización con Google Drive,
abstracción de proveedores de sync y distribución multiplataforma**.
