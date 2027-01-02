# Editor Regression Matrix — RW-01.1

**Fase:** RW-01.1
**Base de comparación:** `main` en `6debc93` (baseline RW-01.0: 33 archivos de test, 360 tests
passed, `pnpm typecheck` exit 0, `pnpm build` exit 0).
**Estado final:** 33 archivos de test, **389 tests passed**, `pnpm typecheck` exit 0,
`pnpm build` exit 0.
Sin tests eliminados, sin `.skip`, `.only` ni `.todo` (verificado con grep en `src/**/*.test.*`).
## 1. Matriz por capacidad del editor
| Capacidad | Implementación | Cobertura automatizada | Resultado RW-01.1 | Notas |
| --- | --- | --- | --- | --- |
| Registro del schema Tiptap (nodos/marcas requeridos) | `src/editor/extensions.tsx` | `src/editor/editor.test.ts` → "registers every block/mark required by the spec" | PASS | Sin cambios de schema en RW-01.1 |
| Round-trip de documento rico (JSON → editor → JSON) | `extensions.tsx`, nodos custom | `editor.test.ts` → "round-trips a rich document through the editor preserving nodes and attributes" | PASS | Sin cambios |
| Tablas: comandos básicos y celdas | `@tiptap/extension-table` + `Toolbar.tsx` | `editor.test.ts` → "supports table commands and task item toggling" | PASS | Además `InlineMenus.test.tsx` (tabla 3×3: agregar fila, borrar columna, header, borrar tabla, merge/split) |
| Wiki links (registro, inserción, round-trip) | `src/editor/nodes/WikiLink.ts` | `editor.test.ts` → 5 tests `describe("wiki links in the editor")` | PASS | `SlashMenu` convive con `WikiSuggestion` (plugins con distinto pluginKey; browser smoke de `/`; `[[` no reverificado en esta sesión) |
| Toggle block | `src/editor/nodes/ToggleBlock.tsx` | `editor.test.ts` → 5 tests `describe("toggle block (3.4) in the editor")` | PASS | Commiteado en `6debc93`, sin cambios |
| Find & replace en la página | `src/editor/findReplace.ts` | `src/editor/findReplace.test.ts` (8 tests) | PASS | Sin cambios |
| Proyección Markdown y reporte lossy | `src/domain/markdown.ts` | `src/domain/domain.test.ts` (`describe("markdown projection")`, `describe("toggle block (3.4)")`) | PASS | Sin cambios de serialización en RW-01.1 |
| Importación Markdown | `src/domain/markdownImport.ts` | `src/domain/markdownImport.test.ts` (22 tests) | PASS | Sin cambios |
| Render HTML de exportación | `src/domain/renderHtml.ts` | `src/domain/renderHtml.test.ts` (22 tests) | PASS | Sin cambios |
| Exportación DOCX | `src/domain/exportDocx.ts` | `src/domain/exportDocx.test.ts` (10 tests) | PASS | Sin cambios |
| Exportación ZIP de notebook | `src/domain/notebookZip.ts` | `src/domain/notebookZip.test.ts` (7 tests) | PASS | Sin cambios |
| Guardado de documentos, búsqueda y links | `src/data/repository.ts` (`saveDoc` 666-696) | `src/data/repository.test.ts` (24), `links.test.ts` (13), `migration.test.ts` (1) | PASS | Sin cambios |
| Backup/restore | `src/data/backup.ts` | `src/data/backup.test.ts` (3) | PASS | Sin cambios |
| Autosave / cambio de página | `src/state/workspace.ts` | `src/state/workspace.test.ts` (7) | PASS | `AUTOSAVE_DELAY_MS = 800` sin cambios |
| Mapeo de bloques compartido | `src/editor/blockActions.ts` | `slashMenu.test.ts` (commands run) + `editor.test.ts` | PASS | `applyBlock` extraído sin cambios de comportamiento; Toolbar siguen usando el mismo mapeo |
| Slash menu: filtro, comandos, guardas | `src/editor/slashMenu.ts` | `slashMenu.test.ts`: `filterSlashCommands` (7), `slash command run` (4), `slash trigger guards` (3) | PASS | Base de 2405f43 |
| Slash menu: popup DOM, ARIA, teclado, posicionamiento | `slashMenu.ts` (`createSlashPopup`, `computeSlashPopupPosition`) | `slashMenu.test.ts`: popup DOM (6), `computeSlashPopupPosition` (5), activación (2), undo/redo (1) | PASS | Nuevo en `bf5c0ca`/`5e413d8`/`c4f25af` |
| Slash menu: comandos Media (imagen/PDF) | `slashMenu.ts`, `extensions.tsx` | `slashMenu.test.ts`: `describe("media slash commands (E-05)")` (9 tests) | PASS (lógica) — selector nativo Tauri NOT VERIFIED | Usa `insertFilesAtSelection` existente y validación de `AssetRepository` |
| Bubble menu: acciones y visibilidad | `src/editor/InlineMenus.tsx` | `InlineMenus.test.tsx`: bubble menu (4 originales) + focus E-01 (5 puros + 1 render) | PASS | Nuevo en `2405f43`/`bf5c0ca` |
| Barra de tablas | `InlineMenus.tsx` | `InlineMenus.test.tsx`: `describe("table strip")` (8) | PASS | Nuevo en `2405f43` |
| Toolbar existente (bloques, marcas, colores, tipografía, inputs ocultos imagen/PDF) | `src/editor/Toolbar.tsx` | Sin tests de UI dedicados; cubierta por `editor.test.ts` + browser smoke previos | PASS (typecheck/build + suite general) | Único cambio: importa `applyBlock` desde `blockActions.ts`; el bloque eliminado era idéntico (diff revisado) |
| Sync GitHub (fuera del editor, no debe romperse) | `src/sync/**` | `syncEngine.test.ts` (28), `state/sync.test.ts` (12), `auth.test.ts` (11), `githubTransport.test.ts` (11), `importRepo.test.ts` (9), `tokenStore.test.ts` (7), `transportFactory.test.ts` (3) | PASS | No se tocó código de sync |

## 2. Matriz de los hallazgos E-01..E-05
| ID | Requisito | Prueba automatizada | Verificación interactiva | Estado |
| --- | --- | --- | --- | --- |
| E-01 | Navegación por teclado del bubble menu sin ocultarse al recibir foco | `InlineMenus.test.tsx`: `describe("bubble menu focus (E-01)")` — 5 tests puros + 1 render | Browser smoke: toolbar visible con 7 botones; foco en Bold + click → toolbar permanece y editor recupera foco. Tabulación real desde el editor: no ejecutada en esta sesión | **CORREGIDO** (interactive Tauri/browser Tab NOT VERIFIED) |
| E-02 | Escape cierra, no reabre involuntariamente, nueva invocación reabre | `slashMenu.test.ts`: Escape/reopen, blur/reopen | Browser smoke: `/head` + Escape + tipeo → oculto; nueva invocación `/` → 20 opciones | **VERIFICADO** |
| E-03 | Posicionamiento dentro del viewport | `slashMenu.test.ts`: 5 tests puros + 1 DOM con clamp/flip | Browser smoke viewport 522×339: popup 220×320 en `top:11`, `bottom:331 ≤ 339` | **CORREGIDO** |
| E-04 | ARIA del listbox y del editor | `slashMenu.test.ts`: atributos `role`, `aria-label`, `aria-selected`, `aria-controls`, `aria-expanded`, `aria-activedescendant`, sincronización y limpieza | Browser smoke: atributos observados y limpiados tras Enter | **CORREGIDO** |
| E-05 | Insertar imagen / adjuntar PDF desde slash menu | `slashMenu.test.ts`: 9 tests de comandos, selección, cancelación, errores y picker por input | Browser smoke: `/pdf` muestra `attach-pdf:PDF attachmentPDF`. Diálogo nativo no abierto | **CORREGIDO** (nativo Tauri NOT VERIFIED) |

## 3. Comandos y resultados de verificación
| Comando | Exit code | Resultado | Fecha/hora |
| --- | --- | --- | --- |
| `pnpm typecheck` | 0 | Sin errores | 2027-01-02 |
| `pnpm test` | 0 | `Test Files 33 passed (33)`, `Tests 389 passed (389)` | 2027-01-02 |
| `pnpm build` | 0 | Next.js 16.5.3 build OK (rutas `/` y `/_not-found`) | 2027-01-02 |
| `pnpm vitest run src/editor/InlineMenus.test.tsx src/editor/slashMenu.test.ts` | 0 | `Test Files 2 passed (2)`, `Tests 52 passed (52)` antes del test de undo; luego 55 con el agregado en `c4f25af` (ver suite final) | 2027-01-02 |
| Browser smoke (`pnpm dev` + Gentle Shell browser) | n/a | Slash popup/ARIA/ArrowDown/Enter/Escape/reopen/clamp, table toolbar 3→4 rows, bubble menu 7 buttons | 2027-01-02 |

No se ejecutó `cargo check` en RW-01.1 porque no se modificó `src-tauri/` ni dependencias Rust (el baseline de RW-01.0 fue exit 0).
No se ejecutó `pnpm desktop:build` (corresponde a RW-01.4).

## 4. Limitaciones y elementos NOT VERIFIED
- Tabulación real desde el editor hacia el bubble menu en un navegador/Tauri: la lógica está cubierta por tests unitarios y de render; la interacción física de Tab no se ejecutó.
- Selector nativo de archivos en Tauri (imagen/PDF): los tests usan `pickFiles` inyectado y `pickFilesWithInput` en jsdom; el diálogo nativo real en WebKitGTK se valida en RW-01.4.
- Pegado de imágenes desde el portapapeles en Tauri (Option 3.5): pendiente de RW-01.2.
- Modo lectura, tipografía configurable y numeración de secciones (Option 3.6/3.7): pendientes de RW-01.2.
- E2E Playwright/axe: pendientes de RW-01.3 (no instalados por indicación expresa).
