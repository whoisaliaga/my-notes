# Editor Consolidation Report — Option 3.1–3.3 + correcciones E-01..E-05

**Fase:** RW-01.1
**Rama:** `feat/research-workspace-rw01` (creada en esta fase)
**Base:** `main` en `6debc93b9ceffb331401051632867e7ef77cfd71`
**Estado:** consolidación y correcciones implementadas y verificadas por tests + build; pruebas
interactivas nativas de Tauri pendientes (RW-01.4).

## 1. Commits que contienen los datos

| Commit | Mensaje | Archivos |
| --- | --- | --- |
| `f144412` | `docs(research-workspace): establish architecture baseline and accept ADRs` | 32 documentos de `docs/research-workspace/**`, ADRs a `ACCEPTED` |
| `fe27753` | `refactor(editor): share block mapping between toolbar and menus` | `src/editor/blockActions.ts` (nuevo), `src/editor/Toolbar.tsx` |
| `2405f43` | `feat(editor): consolidate slash and contextual editor menus` | `src/editor/EditorPane.tsx`, `src/editor/extensions.tsx`, `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx`, `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts` |
| `bf5c0ca` | `fix(editor): improve bubble menu focus handling` | `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx` |
| `5e413d8` | `fix(editor): harden slash menu dismissal, positioning, accessibility and add media commands` | `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`, `src/editor/extensions.tsx` |
| `c4f25af` | `test(editor): cover slash menu activation and undo` | `src/editor/slashMenu.test.ts` |

La secuencia sugerida en el pedido agrupaba los fixes en tres commits (focus/posicionamiento,
accesibilidad, multimedia). Se adaptó a dos commits de fixes (`bf5c0ca` y `5e413d8`) más un commit
de tests (`c4f25af`) porque los cambios de E-02/E-03/E-04/E-05 comparten `slashMenu.ts` y no se
pueden separar sin crear estados intermedios artificiales; ambos commits intermedios compilan y
mantienen la suite verde.

## 2. Arquitectura resultante del editor

```
src/editor/
  blockActions.ts      applyBlock(): único mapeo bloque → comando (Toolbar + SlashMenu)
  slashMenu.ts          SlashMenu (extensión Tiptap), SLASH_COMMANDS, filtro, guardas,
                         interacción de archivos (Media), posicionamiento, popup DOM
  InlineMenus.tsx      EditorBubbleMenu (formato sobre selección) + TableToolbar
  extensions.tsx        Registra SlashMenu.configure({ insertFiles }) y el resto del schema
  EditorPane.tsx       Monta <TableToolbar> (bajo Toolbar) y <EditorBubbleMenu> (antes de EditorContent)
  Toolbar.tsx          Importa applyBlock; los 3 inputs ocultos de imagen/PDF se mantienen
```

- Sin dependencias nuevas: `@tiptap/suggestion`, `@tiptap/react/menus` y `@tiptap/extension-table`
  ya estaban en `package.json` (`@tiptap/core`, `@tiptap/react`, `@tiptap/suggestion` `^3.35.3`).
- El schema Tiptap no cambió: no se agregaron nodos ni marcas; el allow-list de
  `validateDoc` (`src/domain/validation.ts:58-92,123-147`) sigue intacto.
- La serialización Markdown no se modificó.
- La persistencia documental no se modificó: los comandos del editor siguen produciendo JSON
  ProseMirror que pasa por `updateDoc` → autosave (800 ms) → `PkmsRepository.saveDoc`
  (`src/state/workspace.ts:128`, `src/data/repository.ts:666-696`).

## 3. Estado por funcionalidad consolidada

### 3.1 Slash menu (`/`)
- Disparo con `/` al inicio de un bloque o después de un espacio (`allowedPrefixes: [" "]`,
  `startOfLine: false`), bloqueado dentro de code blocks y marcas `code`
  (`isSlashTriggerAllowed`).
- 20 comandos agrupados en `Basic` (H1–H3, listas viñeta/numerada/tareas, cita, bloque de
  código), `Blocks` (callouts note/warning/observation, definición, toggle block, bloque math,
  Mermaid), `Insert` (tabla 3×3, regla horizontal, nota al pie) y `Media` (imagen, adjunto PDF).
- Filtro con normalización de diacríticos y mayúsculas sobre label + keywords; el espacio en el
  query devuelve lista vacía.
- Popup DOM propio con `role="listbox"`, `aria-label="Insert block"`, opciones `role="option"`,
  `aria-selected`, `id` único por opción, navegación ArrowUp/ArrowDown/Enter/Tab/Escape, cierre
  por blur y limpieza de listeners al salir.
- Selección de comando: elimina el rango `/query` y ejecuta el comando en el mismo gesto.

### 3.2 Bubble menu
- Acciones: Bold, Italic, Underline, Strikethrough, Inline code, Highlight, Link.
- Se muestra solo con selección de texto no vacía (`TextSelection` con `from !== to`) fuera de
  `codeBlock`; no se muestra en node selections ni en code blocks.
- `BubbleMenu` de `@tiptap/react/menus` con `pluginKey` propio (`editorBubbleMenu`),
  `role="toolbar"`, `aria-label="Text formatting"`, botones con `aria-label`, `aria-pressed` y
  `title` con atajo.
- `link` usa `window.prompt` con la misma normalización que `Toolbar.tsx:252-263` y pasa por la
  validación de `@tiptap/extension-link` + `validateDoc`/`isSafeUrl` al guardar.

### 3.3 Barra contextual de tablas
- 10 acciones: agregar fila arriba/abajo, agregar columna izquierda/derecha, borrar fila/columna,
  unir/dividir celdas, alternar fila de encabezado, borrar tabla.
- `role="toolbar" aria-label="Table tools"`, botones deshabilitados según `editor.can()`; se
  muestra solo con la selección dentro de una tabla.

### 3.4 Toggle block (ya existente)
- Commiteado en `6debc93`, sin cambios en esta fase.

## 4. Resolución de E-01 a E-05

| ID | Hallazgo original | Causa raíz | Decisión y cambio aplicado | Evidencia / pruebas | Resultado |
| --- | --- | --- | --- | --- | --- |
| **E-01** | El bubble menu se ocultaba al recibir foco por teclado porque `shouldShow` exigía `view.hasFocus()`. | `EditorBubbleMenu` pasaba `shouldShow={({editor, state, view}) => view.hasFocus() && shouldShowBubbleMenu(...)}`; al tabular desde el editor hacia el menú, el editor perdía foco y la siguiente evaluación ocultaba el menú. | `src/editor/InlineMenus.tsx`: se agregó `BUBBLE_MENU_PLUGIN_KEY`, `isElementFocusWithin`, `isBubbleMenuVisible(editor, state, {editorFocused, menuFocused})` y `shouldHideBubbleMenuOnBlur(relatedTarget, menu, editorDom)`. `EditorBubbleMenu` guarda un `ref` al elemento `BubbleMenu`, usa `pluginKey`, `role="toolbar"`, `aria-label="Text formatting"`, y `shouldShow` mantiene visible el menú si el foco está en el editor **o dentro del menú**. Al salir del menú hacia fuera del editor/menú, se despacha `setMeta(pluginKey, "hide")`. No se intercepta Tab: no hay focus trap. | Tests nuevos en `InlineMenus.test.tsx`: 5 tests puros (foco en menú, foco en ninguno, reglas de selección, `isElementFocusWithin`, `shouldHideBubbleMenuOnBlur`) + 1 test de render real con `BubbleMenu` en jsdom (7 botones). Browser smoke real: el toolbar `role="toolbar" aria-label="Text formatting"` apareció con 7 botones; al enfocar el botón Bold y hacer click, el toolbar permaneció visible y el editor recuperó foco. | **CORREGIDO** (lógica y render testeados; verificación manual en ventana Tauri pendiente de RW-01.4) |
| **E-02** | Escape cerraba el popup con `dismissed=true` y no volvía a abrirse hasta reiniciar la sugerencia. | `dismissed` se resetea solo en `onStart`, que solo corre cuando la sugerencia se inicia de nuevo. | Se determinó que el comportamiento es **intencional y correcto** según el requisito: Escape cierra; no se reabre involuntariamente mientras se sigue escribiendo la misma invocación; una nueva invocación (`onExit` → nuevo `/`) lo reabre; no bloquea futuras invocaciones. Se extrajo `createSlashPopup` como export testeable y se fijó el comportamiento con tests (incluyendo reset en `onStart` y cierre por blur). | Tests en `slashMenu.test.ts`: "Escape hides the popup and keeps it hidden for the current suggestion; a new onStart reopens it (E-02)" y "hides when the editor blurs and reopens on a new invocation". Browser smoke real: `/head` + Escape quedó oculto al seguir escribiendo; `/` nueva invocación lo reabrió con 20 opciones. | **VERIFICADO / CUBIERTO CON TESTS** |
| **E-03** | El popup podía desbordar el viewport. | `paint()` posicionaba con `rect.left`/`rect.bottom + 4` sin clamp ni flip. | `src/editor/slashMenu.ts`: se agregaron `computeSlashPopupPosition(anchor, viewport, popup, {margin=8,gap=4})` y listeners de `resize`/`scroll` mientras el popup está abierto. Estrategia: clamp horizontal a `[8, viewport.width - popup.width - 8]`; preferencia debajo del caret; si no cabe debajo y cabe arriba, se coloca arriba (`placement:"above"`); si no cabe en ninguno, se clampea al viewport. Se mide `popup.offsetWidth/offsetHeight` y se recalcula en `onUpdate` y en resize/scroll. | Tests unitarios/puros (5 casos: debajo normal, bordes horizontales, flip arriba, viewport chico, flip + clamp horizontal) y test DOM con `offsetWidth=220`, `offsetHeight=200`, viewport 400×400 y caret en (380,380) → `left:"172px"`, `top:"176px"`. Browser smoke real con viewport 522×339: el popup (220×320) quedó en `top:11px`, `bottom:331px ≤ 339`, dentro del viewport. | **CORREGIDO** (lógica y DOM testeados; validación visual real en Tauri pendiente) |
| **E-04** | Relación ARIA del slash menu con el editor incompleta. | El popup tenía roles pero el editor no tenía `aria-controls`/`aria-expanded`/`aria-activedescendant`; faltaba id de opción activa. | `src/editor/slashMenu.ts`: `popup.id = "pkms-slash-menu-N"` único; cada opción `id="${popupId}-option-${i}"`, `role="option"`, `aria-selected`, `tabIndex=-1`; al mostrar se setea en `editor.view.dom` `aria-controls=<popupId>`, `aria-expanded="true"`, `aria-activedescendant=<activeOptionId>`; al ocultar/salir se limpian `aria-controls`/`aria-activedescendant` y se setea `aria-expanded="false"`. Se mantiene el foco en el editor (patrón listbox + `aria-activedescendant`), sin mover el foco al popup ni alterar la semántica del contenteditable. | Tests en `slashMenu.test.ts`: "shows a listbox with options and wires aria-controls/expanded/activedescendant to the editor", "moves the active option with ArrowDown/ArrowUp and keeps aria-activedescendant in sync", y verificación de limpieza al salir. Browser smoke real: tras `/head`, `aria-controls="pkms-slash-menu-1"`, `aria-expanded="true"`, `aria-activedescendant="pkms-slash-menu-1-option-0"`; tras Enter, `aria-expanded="false"` y sin `aria-controls`/`aria-activedescendant`; tras ArrowDown, `aria-activedescendant` pasó a `option-1`. | **CORREGIDO** |
| **E-05** | Option 3.1 incompleta respecto del plan §3.1: faltaban comandos Multimedia (imagen/PDF). | No se habían agregado al array `SLASH_COMMANDS`. | `src/editor/slashMenu.ts`: nuevo grupo `Media` con `insert-image` ("Image", accept `image/png,image/jpeg,image/webp,image/gif`) y `attach-pdf` ("PDF attachment", accept `application/pdf`). Se reutiliza `insertFilesAtSelection` de `extensions.tsx` vía `SlashMenu.configure({ insertFiles })` (una sola tubería de validación/almacenamiento: `AssetRepository.putAsset` → `validateAsset` magic bytes/límites → `pkmsImage`/`fileAttachment`). Picker por defecto `pickFilesWithInput()` (input file oculto; cancelación vía evento `cancel`). Cancelación → no hace nada; error de picker o de inserción → `onError`; elegibilidad inyectada para tests (`pickFiles`). | Tests en `slashMenu.test.ts`: presencia de comandos y grupo Media, inserción con pipeline inyectado, cancelación `[]`/`null`, error de picker, error de inserción, ausencia de pipeline, delegación desde el comando, `pickFilesWithInput` con selección y con cancelación. Browser smoke real: `/pdf` mostró la opción `attach-pdf:PDF attachmentPDF`. El selector nativo real de archivos en Tauri queda **NOT VERIFIED** hasta RW-01.4 (la apertura de diálogos nativos no se probó en ventana Tauri). | **CORREGIDO** (lógica testeada; selector nativo en Tauri pendiente) |

## 5. Comportamiento de undo/redo

- `applyBlock`, las acciones de tabla y los comandos de bloque usan `editor.chain()…run()` /
  comandos ProseMirror estándar, por lo que participan del historial normal.
- La inserción de archivos reutiliza `insertFilesAtSelection` (`src/editor/extensions.tsx`), que
  inserta nodos con `view.dispatch(...)`, por lo que también queda en el historial.
- Test nuevo: `slash menu undo/redo` en `slashMenu.test.ts` verifica que tras ejecutar un comando
  desde el slash menu, `editor.commands.undo()` revierte el cambio de bloque y restaura el
  documento previo (ProseMirror agrupa transacciones adyacentes dentro de la ventana de historia).
- Limitación: no se ejecutó un test E2E de Ctrl+Z en el navegador; se cubrió con el test del
  editor headless.

## 6. Seguridad

- El popup del slash menu se construye con `document.createElement` y `textContent`; no hay
  `innerHTML`, `dangerouslySetInnerHTML` ni evaluación de contenido del documento.
- Los comandos Media reutilizan `insertFilesAtSelection` → `AssetRepository.putAsset` →
  `validateAsset` (`src/domain/validation.ts:164-172`): allow-list de MIME por magic bytes, límite
  10 MB imagen / 25 MB PDF, rechazo de SVG/ejecutables, nada se almacena si falla la validación.
- No se agregaron permisos de Tauri (`src-tauri/capabilities/default.json` sigue solo con
  `core:default`), ni dependencias, ni código Rust.
- Los links del bubble menu se validan dos veces: extensión Link de Tiptap (`isAllowedUri`) y
  `validateDoc`/`isSafeUrl` al guardar (`src/domain/validation.ts:123-158`).
- No se encontraron usos nuevos de `innerHTML` en el diff.
- No se modificó CSP ni configuración de red.

## 7. Pruebas agregadas en RW-01.1

Total nuevo: **29 tests** (la suite pasó de 360 a **389 tests** en 33 archivos):
- `src/editor/slashMenu.test.ts`: 14 → **37 tests** (+23):
  - popup DOM/ARIA (6): listbox y atributos, limpieza, ArrowDown/ArrowUp, Enter, Escape/reopen,
    blur/reopen, clamp/flip.
  - `computeSlashPopupPosition` (5).
  - media commands (9).
  - activación de la sugerencia (2): `/` en párrafo vacío y al inicio de párrafo con texto
    existente.
  - undo/redo (1).
- `src/editor/InlineMenus.test.tsx`: 12 → **18 tests** (+6):
  - `isBubbleMenuVisible` y reglas de foco (5) + render real del toolbar de burbuja con
    selección (1).

## 8. Verificación interactiva (browser smoke en localhost)
Ejecutada el 2027-01-02 con el servidor `pnpm dev` (Next.js 16.5.3) y el navegador de Gentle
Shell (viewport real 522×339 en la sesión):
1. Crear notebook de ejemplo → página editable.
2. Escribir `/head` → popup visible con 3 opciones (Heading 1–3), atributos ARIA correctos
   (`aria-controls=pkms-slash-menu-1`, `aria-expanded=true`, `aria-activedescendant=...-option-0`).
3. ArrowDown → `aria-selected` en la segunda opción y `aria-activedescendant=...-option-1`.
4. Enter → se creó un `<h2>` y el popup se cerró limpiando ARIA (`aria-expanded=false`).
5. `/` + Escape + seguir escribiendo → el popup no se reabre; nueva invocación con espacio + `/` →
   se reabre con 20 opciones. El popup quedó dentro del viewport (top 11, bottom 331 de 339).
6. Seleccionar todo y ver el bubble menu → `role="toolbar" aria-label="Text formatting"` con 7
   botones (Bold, Italic, Underline, Strikethrough, Inline code, Highlight, Link). Al enfocar
   Bold y hacer click, el toolbar permaneció visible y el editor recuperó foco. (El resaltado en
   negrita no se aplicó porque la selección incluía un code block, donde la marca no aplica.)
7. Insertar tabla 3×3 con `/table` → apareció `role="toolbar" aria-label="Table tools"` con 10
   botones; Merge/Split deshabilitados con una celda; "Add row below" cambió filas de 3 a 4.
8. `/pdf` → opción `attach-pdf:PDF attachmentPDF` visible en el popup.
Limitaciones de esta verificación: no se abrió el selector nativo de archivos (se testean selección,
cancelación y errores con picker inyectado; diálogo nativo Tauri queda para RW-01.4); no se ejecutó
la ventana Tauri; no se probó tabulación real desde el editor hacia el bubble menu en el navegador
(el foco del menú se cubre con tests unitarios/componente y queda pendiente de verificación
interactiva en RW-01.4).
## 9. Regresiones conocidas
- No se detectaron regresiones: `pnpm typecheck` exit 0; `pnpm test` 33 archivos / 389 tests
  passed; `pnpm build` exit 0.
- La matriz de regresión por capacidad está en `EDITOR_REGRESSION_MATRIX.md`.
