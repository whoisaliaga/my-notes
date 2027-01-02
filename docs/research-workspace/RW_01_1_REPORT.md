# RW-01.1 — Informe final: Consolidación, corrección y versionado del editor

**Fase:** RW-01.1
**Fecha:** 2027-01-02
**Rama:** `feat/research-workspace-rw01`
**Base:** `main` en `6debc93b9ceffb331401051632867e7ef77cfd71` (sin modificar)
**Estado final:** **PASS**
---
## A. Resumen ejecutivo
Se creó la rama autorizada `feat/research-workspace-rw01` preservando todos los cambios preexistentes del working tree, se aprobaron los 8 ADRs (estado `ACCEPTED`), se consolidaron en commits atómicos Option 3.1–3.3 del editor, y se corrigieron los hallazgos E-01 a E-05 con pruebas de regresión.
**Documentación:** commit `f144412` (`docs(research-workspace): establish architecture baseline and accept ADRs`) con los 32 archivos de RW-00/RW-01.0 y los ADR actualizados a `ACCEPTED` (fecha de aceptación 2027-01-02). Se actualizó además `ARCHITECTURE_DECISION_REGISTER.md` para distinguir arquitectura aprobada, implementada y pendiente.
**Editor (Option 3.1–3.3):** commits `fe27753`, `2405f43`, `bf5c0ca`, `5e413d8`, `c4f25af`. Slash menu, bubble menu, barra de tablas, refactor compartido `blockActions` y tests quedaron versionados en la rama.
**E-01 a E-05:** todos cerrados con evidencia (ver §E). E-01 (foco del bubble menu) y E-03/E-04/E-05 corregidos con tests; E-02 se verificó como comportamiento intencional correcto y se fijó con tests; E-05 incorporó comandos Media (imagen y adjunto PDF) reutilizando `insertFilesAtSelection` y la validación existente.
**Verificaciones:** `pnpm typecheck` exit 0; `pnpm test` exit 0 con **33 archivos y 389 tests passed** (360 baseline + 29 nuevos); `pnpm build` exit 0; `cargo check --offline` exit 0 (sin cambios Rust); browser smoke en localhost de slash menu/ARIA/teclado/Escape/posicionamiento, barra de tablas y bubble menu.
**Remoto:** rama publicada en `origin` con `git push -u origin feat/research-workspace-rw01` (exit 0). `main` no fue modificada, no hubo merge, force push ni PR.
---
## B. Estado inicial y final del repositorio
| Aspecto | Inicial (RW-01.1) | Final (RW-01.1) |
| --- | --- | --- |
| Rama activa | `main` | `feat/research-workspace-rw01` |
| HEAD | `6debc93b9ceffb331401051632867e7ef77cfd71` | commits de la rama (ver §J) |
| `main` | `6debc93...` | `6debc93...` (sin cambios) |
| Staged | vacío | vacío tras commits |
| Cambios preexistentes en `src/editor/` | 3 modificados + 5 sin trackear | Preservados y commiteados en la rama (sin pérdida) |
| `docs/research-workspace/` | 32 archivos sin trackear | Commiteados + 3 documentos nuevos de RW-01.1 (`RW_01_1_REPORT.md`, `EDITOR_CONSOLIDATION_REPORT.md`, `EDITOR_REGRESSION_MATRIX.md`) y índice actualizado |
| Documentación del repo actualizada | README/architecture/odd/plan/backlog desactualizados | Corregidos según evidencia del código (§I) |
| Remoto | `origin` = `https://github.com/whoisaliaga/my-notes.git`, solo `origin/main` | `origin/feat/research-workspace-rw01` publicada |
| Commits en `main` creados | — | Ninguno |
| Main modificada | — | No |
| Archivos descartados | — | Ninguno (no se usó reset/clean/checkout/stash) |
Verificación de protección: antes de crear la rama se ejecutaron `git status --short`, `git diff --stat`, `git diff --cached --stat` y `git branch -a`; los cambios preexistentes fueron los mismos antes y después de `git switch -c feat/research-workspace-rw01`.
---
## C. Decisiones arquitectónicas aceptadas
El propietario aprobó **D-01 a D-09** en RW-01.1.
Fecha de aceptación registrada: **2027-01-02**.
Ningún ADR fue borrado ni reescrito en su decisión original; se agregaron metadatos de aceptación y anexos.
| ID | Decisión | ADR / documento | Estado | Fase prevista de implementación |
| --- | --- | --- | --- | --- |
| D-01 | Almacenamiento híbrido (Alternativa C): JSON ProseMirror canónico para notas, vault local durable, Markdown como proyección, binarios en FS, Dexie índice/caché reconstruible en desktop, IndexedDB persistente en web, credenciales en keychain del SO, migraciones reversibles | ADR-0001, ADR-0002, ADR-0003 | **ACCEPTED** | RW-02 |
| D-02 | Preservar y consolidar Option 3.1–3.3 en commits atómicos | `EDITOR_CONSOLIDATION_REPORT.md` | **ACCEPTED** | **RW-01.1 (implementado)** |
| D-03 | Vault: `~/Documents/ResearchWorkspace/` sugerida y configurable, UUID estables, frontmatter YAML, debounce 1 s, escrituras atómicas, flush, SHA-256, recuperación, backups previos; cadencia a validar en RW-02 | ADR-0002, ADR-0003 | **ACCEPTED** | RW-02 |
| D-04 | GitHub = notas/texto/versionado; Drive = documentos/archivos; escritor único por ruta inicialmente; sin doble sync no coordinada; sync ≠ backup | ADR-0005, ADR-0007 | **ACCEPTED** | RW-07 |
| D-05 | Google Drive: scope inicial `drive.file`, PKCE desktop, navegador del sistema, tokens seguros, solo desktop, sin permisos globales, `drive.appdata` solo si hay necesidad, documentar limitaciones | ADR-0006 | **ACCEPTED** | RW-07 |
| D-06 | Anotaciones PDF no destructivas: sidecar JSON durable, Dexie índice, identidad estable, páginas/posiciones, PDF original preservado, sin OCR inicial | ADR-0004 | **ACCEPTED** | RW-04/RW-05 |
| D-07 | Referencias: evaluar Citation.js, motor CSL compatible, IEEE y APA 7 inicial, BibTeX y RIS, Crossref en fase correspondiente, evitar formatters propios salvo necesidad demostrada | `ACADEMIC_REFERENCE_DESIGN.md` | **ACCEPTED** | RW-06 |
| D-08 | Testing: Playwright + `@axe-core/playwright` en RW-01.3; diferenciar pruebas web de las nativas de Tauri | `TESTING_STRATEGY.md`, ADR-0008 | **ACCEPTED** | RW-01.3 |
| D-09 | Linux Tauri primario; mantener web operativa; platform adapters y feature detection; sin Windows/macOS/móvil todavía | ADR-0008 | **ACCEPTED** | Transversal |
**Distinción importante:** arquitectura aprobada ≠ implementada.
Al cierre de RW-01.1:
- **Implementado:** D-02 (Option 3.1–3.3 + E-01..E-05) y el corpus documental.
- **Pendiente de implementación:** D-01/D-03 (vault, RW-02), D-04/D-05 (Drive y coexistencia, RW-07), D-06 (PDF y anotaciones, RW-04/05), D-07 (referencias, RW-06), D-08 (Playwright/axe, RW-01.3).
- **Pendiente de validación:** rendimiento del vault (RW-02), pruebas interactivas nativas de Tauri (RW-01.4), OAuth real de Google (RW-07).
Las ADR mantienen estado `ACCEPTED` en `docs/research-workspace/adr/ADR-0001..0008*.md`; el registro actualizado está en `docs/research-workspace/ARCHITECTURE_DECISION_REGISTER.md`.
---
## D. Cambios implementados
### D.1 Código de producción (4 commits de código + 1 de tests)
| Commit | Cambio | Archivos |
| --- | --- | --- |
| `fe27753` | Extrae `applyBlock(editor, value)` de `Toolbar.tsx` a `blockActions.ts` (mismo comportamiento, 40 líneas) | `src/editor/blockActions.ts` (nuevo), `src/editor/Toolbar.tsx` |
| `2405f43` | Consolida Option 3.1 (slash menu), 3.2 (bubble menu) y 3.3 (barra de tablas) | `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`, `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx`, `src/editor/extensions.tsx`, `src/editor/EditorPane.tsx` |
| `bf5c0ca` | E-01: foco del bubble menu, plugin key, `role="toolbar"`, `aria-label`, helpers puros de visibilidad/foco/blur | `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx` |
| `5e413d8` | E-02/E-03/E-04/E-05: popup DOM testeable, Escape/blur, posicionamiento con clamp/flip, ARIA, listeners resize/scroll, comandos Media (imagen/PDF) y configuración `insertFiles` | `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`, `src/editor/extensions.tsx` |
| `c4f25af` | Tests de activación de la sugerencia (párrafo vacío y con texto) y undo/redo | `src/editor/slashMenu.test.ts` |
### D.2 Invariantes preservados
- No se agregaron dependencias (`package.json` y `pnpm-lock.yaml` sin cambios).
- No se tocó `src-tauri/` ni `src-tauri/capabilities/default.json` (solo `core:default` + keychain existente).
- No se modificó el schema Tiptap (`ALLOWED_DOC_NODES`/`ALLOWED_MARKS` en `src/domain/validation.ts:58-92` sin cambios) ni la serialización Markdown.
- No se modificó el motor de sincronización GitHub ni los índices Dexie.
- La persistencia sigue siendo `updateDoc` → autosave 800 ms → `PkmsRepository.saveDoc` → Dexie/outbox.
---
## E. Resolución individual de E-01 a E-05
Detalle completo en `docs/research-workspace/EDITOR_CONSOLIDATION_REPORT.md` §4 y la matriz de pruebas en `docs/research-workspace/EDITOR_REGRESSION_MATRIX.md` §2.
| ID | Problema | Estado | Evidencia |
| --- | --- | --- | --- |
| E-01 | El bubble menu se ocultaba al recibir foco por teclado por `view.hasFocus()` | **CORREGIDO** | `src/editor/InlineMenus.tsx`: `isBubbleMenuVisible` combina foco en editor **o** dentro del menú (`ref` al elemento `BubbleMenu`), `BUBBLE_MENU_PLUGIN_KEY`, `isElementFocusWithin`, `shouldHideBubbleMenuOnBlur`. `shouldShow` ya no depende solo de `view.hasFocus()`; al salir hacia fuera se oculta con `setMeta(pluginKey,"hide")`; sin focus trap. Tests: `InlineMenus.test.tsx` (+6: 5 puros + 1 render con 7 botones). Browser smoke: toolbar visible con 7 botones; foco en Bold + click → toolbar permanece y el editor recupera foco. |
| E-02 | Escape deja `dismissed=true` y el menú no se reabre hasta reiniciar la sugerencia | **VERIFICADO / CUBIERTO CON TESTS** | Se determinó que es el comportamiento requerido (Escape cierra, no reabre involuntariamente la misma invocación, una nueva invocación lo abre y no bloquea futuras). Se exportó `createSlashPopup` para poder testear el DOM/estado. Tests en `slashMenu.test.ts`: "Escape hides the popup and keeps it hidden for the current suggestion; a new onStart reopens it (E-02)" y "hides when the editor blurs and reopens on a new invocation". Browser smoke real: `/head` + Escape + seguir escribiendo → oculto; nueva invocación `/` → se reabrió con 20 opciones. |
| E-03 | El popup podía desbordar el viewport | **CORREGIDO** | `src/editor/slashMenu.ts`: `computeSlashPopupPosition(anchor, viewport, popup, {margin=8,gap=4})` con clamp horizontal y vertical, preferencia debajo, flip arriba si no cabe, clamp final; listeners de `resize`/`scroll` mientras está abierto; mide `offsetWidth/offsetHeight`. Tests: 5 puros (debajo, bordes horizontales, flip arriba, viewport chico, flip + clamp) + 1 DOM con popup 220×200 en viewport 400×400 y caret en (380,380) → `left:"172px"`, `top:"176px"`. Browser smoke con viewport 522×339: popup 220×320 quedó en `top:11`, `bottom:331 ≤ 339`. |
| E-04 | Relación ARIA del slash menu incompleta | **CORREGIDO** | `src/editor/slashMenu.ts`: `id` único del listbox (`pkms-slash-menu-N`) y de cada opción (`...-option-i`), `role="listbox"`, `role="option"`, `aria-selected`, `tabIndex=-1` en opciones, `aria-controls`, `aria-expanded` y `aria-activedescendant` en `editor.view.dom`, actualizados en ArrowUp/Down y limpiados al cerrar/salir (`aria-expanded="false"`). Tests de atributos, sincronización y limpieza. Browser smoke real confirmó atributos y su limpieza tras Enter. |
| E-05 | Faltaban comandos multimedia del plan §3.1 | **CORREGIDO** | `src/editor/slashMenu.ts`: grupo `Media` con `insert-image` ("Image") y `attach-pdf` ("PDF attachment"); aceptación `image/png,image/jpeg,image/webp,image/gif` y `application/pdf`. Reutiliza `insertFilesAtSelection` vía `SlashMenu.configure({ insertFiles })` en `src/editor/extensions.tsx`; la validación sigue siendo `AssetRepository.putAsset` → `validateAsset` (magic bytes, 10 MB imagen / 25 MB PDF). Cancelación → no hace nada; errores → `onError`. Tests: 9 en `slashMenu.test.ts` (grupo, inserción, cancelación [], cancelación null, error de picker, error de inserción, sin pipeline, delegación desde el comando, `pickFilesWithInput` selección y cancelación). Browser smoke: `/pdf` mostró `attach-pdf:PDF attachmentPDF`. El diálogo nativo real en Tauri queda NOT VERIFIED para RW-01.4. |
---
## F. Tests nuevos y cobertura de regresión
- **Baseline RW-01.0:** 33 archivos de test, 360 tests.
- **Final RW-01.1:** 33 archivos de test, **389 tests** (+29).
- **Sin tests eliminados, skips, only ni todo** (verificado con `grep -rnE '\.(skip|only|todo)\(' src --include='*.test.*'` → sin coincidencias).
| Archivo | Antes | Después | Nuevos |
| --- | --- | --- | --- |
| `src/editor/slashMenu.test.ts` | 14 | 37 | +23 (popup DOM/ARIA/teclado/posición: 6, posicionamiento puro: 5, media: 9, activación: 2, undo/redo: 1) |
| `src/editor/InlineMenus.test.tsx` | 12 | 18 | +6 (foco/visibilidad/foco dentro/blur: 5, render real del toolbar: 1) |
| Resto de archivos | 334 | 334 | 0 |
Cobertura de regresión por capacidad (editor, markdown, import/export, datos, sync, backup, autosave): ver `docs/research-workspace/EDITOR_REGRESSION_MATRIX.md`.
- No se redujo cobertura: los 360 tests previos siguen presentes y verdes.
- No se agregaron Playwright/axe (prohibido en esta subfase; corresponde a RW-01.3 / D-08).
---
## G. Resultados de verificaciones
| Comando | Exit code | Duración | Resultado | Advertencias / errores | Limitaciones |
| --- | --- | --- | --- | --- | --- |
| `pnpm typecheck` (`tsc --noEmit`) | **0** | 592 ms | Sin errores | Ninguna | Solo tipos |
| `pnpm test` (`vitest run`) | **0** | 4902 ms (Vitest: 4.22 s) | `Test Files 33 passed (33)` · `Tests 389 passed (389)` | Vitest sugiere `pool: 'vmThreads'` (no es error) | Sin E2E (no instalado) |
| `pnpm build` (`next build`) | **0** | 2449 ms | Next.js 16.5.3 (Turbopack): compilado OK, TypeScript OK, 3/3 páginas estáticas (`/`, `/_not-found`) | Ninguna | Build web; `build:desktop`/`desktop:build` corresponden a RW-01.4 |
| `cargo check --offline` (en `src-tauri/`) | **0** | 1160 ms (caché) | `Finished dev profile [unoptimized + debuginfo]` | Sin errores | No se modificó Rust; no reemplaza un build completo de Tauri |
| Browser smoke con `pnpm dev` (Next 16.5.3) + Gentle Shell browser | n/a | — | Slash popup/ARIA/ArrowDown/Enter/Escape/reopen/clamp; tabla 3→4 filas; bubble menu con 7 botones; `/pdf` muestra opción Media | Ninguna | Interacción manual, no automatizada; ventana Tauri no ejecutada |
| `git push -u origin feat/research-workspace-rw01` | **0** | — | `* [new branch] feat/research-workspace-rw01 -> feat/research-workspace-rw01`; tracking configurado | Ninguna | Se publicó antes del commit final de documentación; se repite el push para el commit de este informe |
Detalle de la corrección de tests durante la fase: la primera versión del test de activación llamaba `editor.commands.undo()` con la vista enfocada y falló en jsdom porque ProseMirror `scrollToSelection` requiere `Range.getClientRects` (no implementado en jsdom). Se ajustó el test para no depender de layout (y se agregó un test de render del BubbleMenu con polyfill local de `Range.prototype.getClientRects`/`getBoundingClientRect`).
---
## H. Seguridad y accesibilidad
### Seguridad
- **Sin `innerHTML`**: el popup del slash menu usa `document.createElement` y `textContent` (`src/editor/slashMenu.ts`). grep del diff sin incorporación de `innerHTML`/`dangerouslySetInnerHTML`.
- **Links**: la acción Link del bubble menu normaliza igual que `Toolbar.tsx:252-263` y la valida `@tiptap/extension-link` (`isAllowedUri`); además `validateDoc`/`isSafeUrl` (`src/domain/validation.ts:123-158`) rechazan esquemas no permitidos al guardar.
- **Archivos**: los comandos Media reutilizan la misma tubería validada (`insertFilesAtSelection` → `AssetRepository.putAsset` → `validateAsset`: magic bytes, allow-list MIME, imagen ≤10 MB / PDF ≤25 MB). Un archivo inválido no se inserta ni se almacena; el error va a `onError`.
- **Tauri**: no se agregaron permisos, plugins, comandos Rust ni dependencias. `src-tauri/capabilities/default.json` permanece con `core:default`.
- **Sin red nueva**: no se agregaron orígenes CSP, endpoints ni llamadas de red.
- **Sin secretos**: grep de patrones de tokens/JSON keys en el diff de la rama: sin coincidencias.
### Accesibilidad
- **Bubble menu**: wrapper `role="toolbar"` + `aria-label="Text formatting"`; botones con `aria-label`, `aria-pressed`, `title` con atajo. E-01 corrige la pérdida de visibilidad al entrar foco por teclado. No hay focus trap (no se intercepta Tab).
- **Slash menu**: `role="listbox"` con `aria-label="Insert block"`; opciones `role="option"` con `id` único, `aria-selected` y `tabIndex=-1`; editor con `aria-controls`, `aria-expanded` y `aria-activedescendant` sincronizados; navegación ArrowUp/ArrowDown/Enter/Tab/Escape; limpieza de atributos al cerrar.
- **Barra de tablas**: `role="toolbar"` + `aria-label="Table tools"`, botones con texto visible y estado `disabled`.
- **Limitación honesta**: no se ejecutó axe (no instalado hasta RW-01.3) ni una prueba de navegación completa por Tab en navegador/Tauri; las pruebas de foco del bubble menu se cubren con tests de lógica y render, y la interacción física de Tab queda NOT VERIFIED hasta RW-01.4.
---
## I. Archivos modificados
### Creados (código/tests)
- `src/editor/blockActions.ts`
- `src/editor/InlineMenus.tsx`
- `src/editor/InlineMenus.test.tsx`
- `src/editor/slashMenu.ts`
- `src/editor/slashMenu.test.ts`
### Modificados (código)
- `src/editor/EditorPane.tsx`
- `src/editor/Toolbar.tsx`
- `src/editor/extensions.tsx`
### Documentación creada
- `docs/research-workspace/RW_01_1_REPORT.md` (este archivo)
- `docs/research-workspace/EDITOR_CONSOLIDATION_REPORT.md`
- `docs/research-workspace/EDITOR_REGRESSION_MATRIX.md`
### Documentación actualizada
- `README.md` (tabla de estado, estado de GitHub/exportaciones/editor, nota de entorno y red).
- `docs/architecture.md` (ADR-2 Tiptap v3, ADR-4 paths de assets, §8 Research Workspace evolution).
- `odd/tasks/pkms.md` (tabla de tareas y Log L8–L11).
- `docs/plan-options-1-4.md` (estado Option 3.1–3.4 DONE; 3.5–3.7 pendientes; Option 4 pendiente).
- `docs/backlog.md` (§5 estado de implementación).
- `docs/research-workspace/README.md` (índice de los nuevos documentos).
- `docs/research-workspace/ARCHITECTURE_DECISION_REGISTER.md` y `docs/research-workspace/adr/ADR-0001..0008*.md` (+ `adr/README.md`): estado `ACCEPTED`, fecha, fases.
No se modificó `package.json`, `pnpm-lock.yaml`, `src-tauri/**`, `next.config.ts`, `vitest.config.mts`, `tsconfig.json` ni `eslint.config.mjs`.
---
## J. Commits realizados
| # | Hash | Mensaje |
| --- | --- | --- |
| 1 | `f144412` | `docs(research-workspace): establish architecture baseline and accept ADRs` |
| 2 | `fe27753` | `refactor(editor): share block mapping between toolbar and menus` |
| 3 | `2405f43` | `feat(editor): consolidate slash and contextual editor menus` |
| 4 | `bf5c0ca` | `fix(editor): improve bubble menu focus handling` |
| 5 | `5e413d8` | `fix(editor): harden slash menu dismissal, positioning, accessibility and add media commands` |
| 6 | `c4f25af` | `test(editor): cover slash menu activation and undo` |
| 7 | (generado al commitear este documento) | `docs(research-workspace): record RW-01.1 implementation and validation` |
La secuencia sugerida se adaptó: E-02/E-03/E-04/E-05 comparten `slashMenu.ts` y se commitearon juntos en `5e413d8`; se agregó `c4f25af` para los tests de activación/undo. Cada commit tiene estado compilable y la suite verde.
---
## K. Estado remoto
- Remoto verificado: `origin` = `https://github.com/whoisaliaga/my-notes.git`.
- Comando ejecutado: `git push -u origin feat/research-workspace-rw01`.
- Resultado: **exit 0** — `* [new branch] feat/research-workspace-rw01 -> feat/research-workspace-rw01`; rama configurada para trackear `origin/feat/research-workspace-rw01`.
- HEAD publicado en ese momento: `c4f25af` (seis commits sobre `main`). El commit de documentación final de RW-01.1 (este informe + consolidación + matriz) se publica con un push de seguimiento de la misma rama al cierre.
- `main` permanece en `6debc93b9ceffb331401051632867e7ef77cfd71`; no se hizo merge, force push ni pull request.
---
## L. Riesgos, limitaciones y bloqueos
- **Sin bloqueos** para RW-01.1.
- **Hallazgo `xdo.pc`/`libxdo-dev` (investigado en §17 del pedido):** `pkg-config --modversion xdo` falla porque el paquete Debian `libxdo-dev` **no provee un archivo `.pc`**. `dpkg -l` muestra que `libxdo-dev 1:3.20160805.1-5.1build1` y `libxdo3` **están instalados** y `/usr/include/xdo.h` existe. Además, `Cargo.lock` no contiene ningún crate `xdo`/`libxdo`, `cargo tree --offline -i libxdo` no encuentra paquetes y `ldd` del binario release `target/release/my-notes` **no enlaza libxdo**. Conclusión: **no es un bloqueo real** para este proyecto con Tauri 2.13.1; el chequeo de pkg-config era un falso positivo. Si en el futuro alguna dependencia lo requiriera, el comando para el propietario en Ubuntu/Debian sería `sudo apt install libxdo-dev` (no ejecutado; tampoco hace falta).
- **Validación nativa de Tauri:** no se ejecutó la ventana Tauri en esta fase. Quedan **NOT VERIFIED**: diálogo nativo de selección de archivos para imagen/PDF desde el slash menu, navegación física por Tab hacia el bubble menu dentro del webview y comportamiento de clipboard (Option 3.5, que pertenece a RW-01.2). `cargo check --offline` pasó (exit 0) pero no equivale a build ni a prueba interactiva; el cierre integral de escritorio es RW-01.4.
- **Option 3.5, 3.6 y 3.7:** no implementadas (pertenecen a RW-01.2, fuera de alcance por instrucción).
- **Playwright/axe:** no instalados (prohibido en esta subfase; D-08 los ubica en RW-01.3).
- **E-02:** solución por verificación y cobertura de tests; no requirió cambio de comportamiento.
- **Undo/redo:** verificado con test headless; no se ejecutó Ctrl+Z en navegador.
- **Undo grouping:** ProseMirror agrupa transacciones adyacentes dentro de la ventana de historia (comportamiento estándar); documentado en el test.
---
## M. Estado final de RW-01.1
**PASS**
Cumple los criterios de aceptación de §21:
- D-01 a D-09 registradas y aprobadas; ADR-0001..0008 en `ACCEPTED` con fecha 2027-01-02.
- Rama `feat/research-workspace-rw01` creada; cambios preexistentes preservados y commiteados.
- Option 3.1–3.3 consolidada en commits atómicos.
- E-01 a E-05 cerrados: E-01/E-03/E-04/E-05 corregidos con tests; E-02 verificado y fijado con tests.
- Comandos multimedia implementados (`insert-image`, `attach-pdf`) con tests de selección, cancelación y errores; selector nativo real pendiente de verificación en Tauri (documentado como NOT VERIFIED, conforme a la instrucción de que se verifica posteriormente en Tauri).
- Tests de regresión incorporados; `pnpm typecheck` exit 0, `pnpm test` exit 0 (33 archivos / 389 tests), `pnpm build` exit 0.
- Documentación actualizada; `main` sin cambios; rama publicada en `origin` (push exit 0).
- Limitaciones nativas pendientes de RW-01.4 documentadas como NOT VERIFIED, no presentadas como aprobadas.
---
## N. Próximo paso
**RW-01.2 — Finalización de Option 3 (3.5, 3.6, 3.7)**, con precondiciones:
1. Autorización explícita del propietario para iniciar RW-01.2.
2. Decisión sobre el fallback de pegado de imágenes en Tauri (Option 3.5) si WebKitGTK no expone archivos en el portapapeles: agregar comando/permiso acotado o registrar como limitación.
3. Confirmar valores por defecto de tipografía (Option 3.6) y si la numeración de secciones aplica a h1–h3 (Option 3.7).
4. Ejecutar `pnpm desktop:build` y prueba manual en la ventana Tauri Linux para validar 3.5–3.7 y las interacciones nativas pendientes (si el propietario lo indica).
