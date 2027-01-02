# Editor Pending Changes Review — Option 3.1–3.3

**Fase:** RW-01.0 (solo lectura; no se modificó ninguno de estos archivos).
**Objetivo:** documentar de forma verificable qué hay en el working tree antes de consolidarlo en
commits atómicos en RW-01.1.

## 1. Inventario de archivos (baseline reproducible)

Estado de git al inicio de RW-01.0: rama `main`, HEAD
`6debc93b9ceffb331401051632867e7ef77cfd71`, sin cambios staged.

| Archivo | Estado git | Líneas | SHA-256 |
| --- | --- | --- | --- |
| `src/editor/EditorPane.tsx` | modificado (+3) | 361 | `53ecd334d56791cd6972d49dcb30cd97db60c7710198387426df26282dd4fe25` |
| `src/editor/Toolbar.tsx` | modificado (-39/+1) | 518 | `7706932165b247716b2c3759c657426552ddd5a2274c264ef2e0a338bc94fa9f` |
| `src/editor/extensions.tsx` | modificado (+2) | 253 | `9f85a7344efc7bd7e7ad1383424fdfdaa487f49881f8790c705c9a2502a1e42e` |
| `src/editor/blockActions.ts` | nuevo, sin trackear | 40 | `f4f4bd75609175166a4b8ee960bbb930d297e900f43a1713f7623631625de31d` |
| `src/editor/InlineMenus.tsx` | nuevo, sin trackear | 250 | `45cd4f63ffed2bb66a7bc791077df00c643abd7b04855671be7a957d35e44041` |
| `src/editor/InlineMenus.test.tsx` | nuevo, sin trackear | 160 | `b436c3ba7a91c4657f9877d0b4adf4cc43cbe73fe4b1e6976668007d6a604b60` |
| `src/editor/slashMenu.ts` | nuevo, sin trackear | 296 | `13c860336950016b8ecd669fb24f5143eeff75546afd15db2772dbe018c24e43` |
| `src/editor/slashMenu.test.ts` | nuevo, sin trackear | 136 | `2eb58086e7d2e141a49de3cc170177d16c22707006a4d0e652ffaa6c90bcaa4b` |

Verificación de la suite con estos cambios presentes: `pnpm typecheck` exit 0; `pnpm test` 33
archivos / 360 tests passed (incluye los 26 tests nuevos de `slashMenu.test.ts` y
`InlineMenus.test.tsx`).

## 2. Qué cambia, archivo por archivo

### 2.1 `src/editor/blockActions.ts` (nuevo)
- Extrae la función `applyBlock(editor, value)` que antes vivía en `Toolbar.tsx` (diff: se
  eliminan 39 líneas de `Toolbar.tsx` y se importa en `Toolbar.tsx:31`).
- Mapea: `paragraph`, `heading:1..6`, `callout:note|warning|observation`, `bulletList`,
  `orderedList`, `taskList`, `blockquote`, `codeBlock`, `definition`, `toggleBlock`, `blockMath`,
  `mermaid`.
- La lógica es idéntica a la eliminada de `Toolbar.tsx` (diff revisado). Objetivo: que la Toolbar
  y el slash menu compartan el mismo mapeo y se testeen una sola vez.

### 2.2 `src/editor/slashMenu.ts` (nuevo; Option 3.1)
- Extensión Tiptap `SlashMenu` (`Extension.create({ name: "slashMenu" })`), registrada en
  `extensions.tsx:212`.
- Usa `@tiptap/suggestion` con `char: "/"`, `allowSpaces: false`, `allowToIncludeChar: false`,
  `allowedPrefixes: [" "]`, `startOfLine: false`.
- 18 comandos agrupados en `Basic` (headings 1–3, bullet/ordered/task list, quote, code block),
  `Blocks` (3 callouts, definition, toggle block, math block, mermaid) e `Insert` (table 3×3,
  horizontal rule, footnote).
- Filtro `filterSlackCommands` normaliza diacríticos (`NFD`, quita `\u0300-\u036f`), matchea
  label o keywords, devuelve lista vacía si el query tiene espacios.
- Guardas `isSlashTriggerAllowed`: no dispara dentro de code block (`parent.type.spec.code`) ni con
  marca `code`; el matcher de suggestion ya rechaza `/` en medio de palabra (test con `and/or`).
- Popup DOM propio (sin tippy) con `role="listbox"`, `aria-label="Insert block"`, opciones
  `role="option"` con `aria-selected`; navegación ArrowUp/ArrowDown/Enter/Tab/Escape; cierre por
  blur y `onExit`; usa `textContent` (sin `innerHTML`).
- Tests (`slashMenu.test.ts`, 14):
  - `filterSlashCommands`: lista completa, case-insensitive, diacríticos, keywords, espacios,
    sin match, ids únicos/grupos válidos.
  - ejecución real sobre un editor headless con `buildExtensions`: heading 1, toggle block, table
    3×3, horizontal rule.
  - guardas de trigger: code block, párrafo normal, slash en medio de palabra.

**Gap respecto del texto del plan (`docs/plan-options-1-4.md` §3.1):** el plan mencionaba grupos
`Basic / Lists / Blocks / Insert / Media` y reutilizar pickers de imagen/PDF. La implementación
actual tiene 3 grupos (`Basic / Blocks / Insert`) y **no** incluye comandos de imagen/PDF. Es una
funcionalidad parcial respecto del plan, no un bug.

### 2.3 `src/editor/InlineMenus.tsx` (nuevo; Option 3.2 y 3.3)
**Bubble menu (3.2):**
- `BUBBLE_ACTIONS`: bold, italic, underline, strike, inline code, highlight, link. Cada uno con
  `label`, `shortcut` informativo, `isActive` y `run`.
- `EditorBubbleMenu` usa `BubbleMenu` de `@tiptap/react/menus` (Tiptap v3) con
  `options={{ placement: "top", offset: 8 }}` y
  `shouldShow={({ editor: ed, state, view }) => view.hasFocus() && shouldShowBubbleMenu(ed, state)}`.
- `shouldShowBubbleMenu`: solo `TextSelection` no vacía y fuera de `codeBlock` (los node
  selections, p. ej. una imagen o HR, no muestran el menú).
- Botones con `aria-label`, `aria-pressed` y `title` con shortcut; `onMouseDown`
  `preventDefault()` para no perder la selección.
- Acción `link`: `window.prompt` (mismo patrón y normalización de URL que `Toolbar.tsx:252-263`),
  usa `extendMarkRange("link").setLink(...)`; el protocolo lo valida además la extensión Link de
  Tiptap (`isAllowedUri`, `node_modules/@tiptap/extension-link`) y `validateDoc`/`isSafeUrl` al
  guardar (`src/domain/validation.ts:149-158`).

**Barra de tablas (3.3):**
- `TABLE_ACTIONS` (10): addRowBefore/After, addColumnBefore/After, deleteRow, deleteColumn,
  mergeCells, splitCell, toggleHeaderRow, deleteTable.
- `canRunTableAction`, `runTableAction` (single focused chain, devuelve boolean),
  `disabledTableActions` (solo si `editor.isActive("table")`), `TableToolbar` (role="toolbar",
  aria-label="Table tools", botones con texto visible y `disabled` según corresponda).
- Testeada con selección real dentro de una tabla 3×3: agregar fila, borrar columna, toggle
  header, borrar tabla, disabled de merge/split con una sola celda, retorno false fuera de tabla.

### 2.4 `src/editor/EditorPane.tsx` (modificado)
- Importa `EditorBubbleMenu` y `TableToolbar` desde `@/editor/InlineMenus` (línea 21).
- Monta `<TableToolbar editor={editor} />` debajo de `<Toolbar>` (línea 252), dentro del contenedor
  sticky del toolbar.
- Monta `{editor ? <EditorBubbleMenu editor={editor} /> : null}` inmediatamente antes de
  `<EditorContent>` (línea 354).

### 2.5 `src/editor/extensions.tsx` (modificado)
- Importa `SlashMenu` y lo agrega al array de extensiones (línea 212), siempre activo para todo
  editor construido con `buildExtensions`.

### 2.6 `src/editor/Toolbar.tsx` (modificado)
- Importa `applyBlock` desde `@/editor/blockActions` y elimina la definición local.
  Comportamiento idéntico (diff revisado línea por línea).

## 3. Cobertura de pruebas

| Componente | Cubierto | No cubierto |
| --- | --- | --- |
| `applyBlock` (vía slashMenu tests) | heading 1, toggle block, table, HR, filtros y grupos | resto de valores (`callout`, `definition`, `mermaid`, `blockMath`, listas, `paragraph`, `codeBlock`, `quote`) — el mapeo es el mismo que la Toolbar y ya existía, pero no tiene tests directos para todos |
| `slashMenu` | filtro, mapeo de comandos, guardas de trigger | DOM del popup: apertura, agrupación visual, teclado (Arrow/Enter/Tab/Escape), blur, clic en comando, limpieza de listeners, posicionamiento |
| `InlineMenus` bubble | labels, `pressed`, `shouldShowBubbleMenu` (selección vacía, no vacía, node selection, code block) | render del componente `EditorBubbleMenu` y `BubbleMenu` real, interacción de botones, prompt de link |
| `InlineMenus` table | 10 acciones, disabled fuera de tabla, addRow/deleteColumn/toggleHeader/deleteTable, disabled merge/split, retorno false | render del `TableToolbar` y actuación vía click de botones DOM |
| Integración `EditorPane` | typecheck/tests existentes de UI | montaje real de ambos menús en jsdom/browser |

Total nuevos: 12 tests (InlineMenus) + 14 tests (slashMenu) = 26. Suite total: 360.

## 4. Posibles regresiones

| ID | Riesgo | Severidad | Evidencia | Recomendación |
| --- | --- | --- | --- | --- |
| E-01 | El bubble menu desaparece al recibir foco por teclado | **LOW (a11y)** | `InlineMenus.tsx:143`: `shouldShow` exige `view.hasFocus()`; al tabular desde el editor el foco sale del editor y el menú se desmonta antes de activar un botón | Agregar condición de foco dentro del menú (o `focus-within` controlado) y un wrapper con `role="toolbar"`/`aria-label`; test de teclado. La Toolbar completa sigue siendo alternativa |
| E-02 | Escape cierra el popup pero no lo reabre hasta salir de la sugerencia | LOW (UX) | `slashMenu.ts`: `dismissed = true` en Escape; `paint()` retorna si `dismissed`; `dismissed` solo se resetea en `onStart` | Resetear `dismissed` al cambiar el query o cerrar la sugerencia al hacer Escape |
| E-03 | El popup puede quedar fuera del viewport | LOW (UX) | `paint()` usa `rect.left`/`rect.bottom + 4` sin clamp ni flip | Clampear a `window.innerWidth/innerHeight` o invertir hacia arriba si no entra |
| E-04 | Popup sin relación ARIA completa con el editor | LOW (a11y) | listbox tiene `role`, `aria-label` y `aria-selected`, pero el editor no referencia el listbox ni hay `aria-activedescendant` | Documentar limitación y evaluar anuncio; al menos garantizar foco/teclado en E2E |
| E-05 | Option 3.1 incompleta respecto del plan | LOW | Plan §3.1 pide grupo `Media` con pickers de imagen/PDF; implementación no los incluye | Decidir en RW-01.1 si se agregan ahora o se documenta como exclusión de esta iteración |
| E-06 | `SlashMenu` siempre activo | INFO | `extensions.tsx:212` no tiene opción de deshabilitar | Verificar interacción con `WikiSuggestion` (char `[[` vs `/`, plugin keys distintos) con browser smoke; agregar opción si hiciera falta |
| E-07 | Estilos dependientes de tokens | INFO | `bg-panel-2`, `shadow-pop`, `thin-scroll`, `bg-hover`, `bg-active`, `border-app` existen en `src/app/globals.css` (verificado con grep) | Mantener tokens en futuros estilos |
| E-08 | `window.prompt` para link | INFO | Igual al comportamiento actual de Toolbar (`src/editor/Toolbar.tsx:254`) | Consistente; no bloquea |
| E-09 | Tipos runtime de comandos de tabla | INFO | `InlineMenus.tsx:127-135` castea `editor.can()`/`chain()` a `Record<TableAction, ...>`; funciona con Tiptap v3.35.3 (typecheck + tests) | Mantener tests si se actualiza Tiptap |

## 5. Accesibilidad (resumen)

- Puntos a favor: botones de bubble menu con `aria-label`, `aria-pressed`, `title`; tabla con
  `role="toolbar"` y `aria-label`; popup con `role="listbox"`, opciones `role="option"` y
  `aria-selected`; labels visibles en tablas; sin `tabIndex` negativo que rompa foco.
- Puntos a mejorar antes/durante consolidación: E-01 (foco del bubble menu), E-04 (relación ARIA
  del popup), probar navegación completa con teclado en browser (E2E).
- No se ejecutó axe en esta fase (no está instalado).

## 6. Seguridad

- `slashMenu.ts` construye el DOM con `document.createElement` y `textContent` — sin `innerHTML`
  y sin inserción de HTML del usuario. Las etiquetas son constantes del código.
- El link del bubble menu pasa por la misma normalización que la Toolbar y por la validación de
  `@tiptap/extension-link`; además `validateDoc`/`isSafeUrl` rechazan protocolos no permitidos en
  el guardado (`src/domain/validation.ts:123-158`).
- No hay acceso nativo, red, ni secrets en estos cambios.
- Riesgo bajo. Única observación: `window.prompt` es bloqueante y no estilizable; no es un
  problema de seguridad.

## 7. Compatibilidad Tiptap / web / Tauri

- Tiptap v3.35.3: `@tiptap/react/menus` y `@tiptap/suggestion` ya están en `package.json`; no se
  agregaron dependencias.
- `BubbleMenu` y `Suggestion` son React/DOM puros: deberían funcionar igual en navegador web y
  en WebKitGTK de Tauri (no se verificó en ventana Tauri en esta fase — NOT VERIFIED).
- `Table.configure({ resizable: true })` ya estaba; las acciones de tabla usan comandos estándar
  de `@tiptap/extension-table`.
- `EditorPane` y `extensions.tsx` son componentes cliente (`"use client"` en extensiones).
- No hay imports nativos.
- No se ejecutó `pnpm build:desktop` en RW-01.0; el build web (`pnpm build`) pasó.

## 8. Dependencias entre cambios

```
blockActions.ts  ← Toolbar.tsx
blockActions.ts  ← slashMenu.ts ──→ extensions.tsx
InlineMenus.tsx  ← EditorPane.tsx
extensions.tsx    ← EditorPane.tsx / tests (buildExtensions)
```

Para commits atómicos, el orden seguro es:
1. `blockActions.ts` + `Toolbar.tsx` (refactor sin cambio de comportamiento),
2. `slashMenu.ts` + test + `extensions.tsx`,
3. `InlineMenus.tsx` + test + `EditorPane.tsx` (bubble y tabla; opcionalmente dividir en dos commits:
   primero bubble, después tabla).

Cada paso intermedio compila y mantiene los tests verdes (verificado conceptualmente y con la
suite completa actual).

## 9. Criterios de aceptación específicos para la consolidación (RW-01.1)

1. `pnpm typecheck` exit 0, `pnpm test` exit 0 con al menos 360 tests verdes (incluidos los 26
   nuevos), `pnpm build` exit 0.
2. Los commits contienen exactamente los archivos del punto 1 (sin `docs/` mezclado si se sigue el
   orden de `RW_01_GIT_STRATEGY.md`), con mensajes convencionales y sin secretos.
3. La lógica de `applyBlock` es idéntica a la original (diff verificado; sin cambios de comportamiento
   en Toolbar).
4. `SlashMenu` y `WikiSuggestion` conviven: prueba de humo en navegador con `/` y `[[` en la misma
   página.
5. El bubble menu aparece solo con selección de texto fuera de bloques de código; la barra de
   tablas aparece solo dentro de una tabla y refleja comandos deshabilitados.
6. Se documenta en el commit o en `odd/tasks/pkms.md` la cobertura nueva y lo no cubierto.
7. Decisiones E-01/E-02/E-03/E-05: corregir o registrar explícitamente como deuda aceptada.
8. Working tree queda limpio (sin cambios sin trackear del editor); `docs/research-workspace/`
   commiteado en un commit propio previo.
