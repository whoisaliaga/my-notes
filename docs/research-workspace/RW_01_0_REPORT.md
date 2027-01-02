# RW-01.0 — Informe final: Decisiones arquitectónicas y establecimiento de baseline

**Fase:** RW-01.0
**Repo:** `/home/judainho/Desktop/my-notes` · **Rama:** `main` · **HEAD:**
`6debc93b9ceffb331401051632867e7ef77cfd71`
**Estado final:** **PASS**

---

## A. Resumen ejecutivo

RW-01.0 completó la auditoría de baseline y la preparación de RW-01 sin modificar código de
producción ni crear ramas/commits:

1. **Entregables de RW-00.0 validados:** los 16 documentos principales y los 8 ADRs existen; todos
   los ADR están en estado **PROPOSED**. La aparente discrepancia de "26 archivos vs 24" se
   explica: los 24 entregables principales son 16 documentos + 8 ADRs, más 2 `README.md` de
   índice (`docs/research-workspace/README.md` y `docs/research-workspace/adr/README.md`).
2. **Decisiones registradas:** D-01 a D-09 se incorporaron al registro
   `ARCHITECTURE_DECISION_REGISTER.md` y se reflejaron en los ADR y documentos relacionados,
   manteniendo el estado **PROPOSED** (no se aceptó ninguna sin autorización).
3. **Cambios del editor revisados:** Option 3.1 (slash menu), 3.2 (bubble menu) y 3.3 (barra de
   tablas) están implementadas y cubiertas por 26 tests nuevos (suite total: 360 tests verdes),
   pero **sin commitear**; se documentaron hallazgos menores de accesibilidad/UX y criterios de
   aceptación para su consolidación en RW-01.1.
4. **Baseline técnica ejecutada:** `pnpm typecheck` exit 0; `pnpm test` exit 0 (33 archivos, 360
   tests); `pnpm build` exit 0; `cargo check --offline` exit 0.
5. **Bloqueos:** ninguno para iniciar RW-01.1, salvo las autorizaciones del propietario (§K).

---

## B. Estado inicial y final del repositorio

| Aspecto | Inicial (RW-01.0) | Final (RW-01.0) |
| --- | --- | --- |
| Rama activa | `main` | `main` (sin cambios) |
| HEAD | `6debc93b9ceffb331401051632867e7ef77cfd71` | Igual |
| Staged | ninguno | ninguno |
| Tracked modificados | `src/editor/EditorPane.tsx` (+3), `src/editor/Toolbar.tsx` (-39/+1), `src/editor/extensions.tsx` (+2) | Igual, intactos |
| No trackeados de `src/` | `src/editor/blockActions.ts`, `InlineMenus.tsx`, `InlineMenus.test.tsx`, `slashMenu.ts`, `slashMenu.test.ts` | Igual, intactos |
| `docs/research-workspace/` | 26 archivos sin trackear (entregables RW-00.0) | 32 archivos sin trackear: 26 existentes (algunos actualizados en RW-01.0) + 6 nuevos de RW-01.0 |
| Ramas | `feat/pkms`, `* main`, `remotes/origin/main` | Igual; `feat/research-workspace-rw01` **no** fue creada |
| Commits / push | — | Ninguno |
| Código de producción | Sin cambios | Sin cambios |

Archivos nuevos de RW-01.0: `ARCHITECTURE_DECISION_REGISTER.md`, `RW_01_BASELINE_REPORT.md`,
`RW_01_EXECUTION_PLAN.md`, `RW_01_GIT_STRATEGY.md`, `EDITOR_PENDING_CHANGES_REVIEW.md`,
`RW_01_0_REPORT.md`.

---

## C. Validación de los entregables de RW-00.0

| Verificación | Resultado | Evidencia |
| --- | --- | --- |
| Existencia de los 16 documentos reportados | **PASS** | `find docs/research-workspace -type f`: PRODUCT_VISION, CURRENT_STATE_AUDIT, GAP_ANALYSIS, TARGET_ARCHITECTURE, STORAGE_ARCHITECTURE, FILE_MANAGEMENT_DESIGN, PDF_ENGINE_DESIGN, ACADEMIC_REFERENCE_DESIGN, GOOGLE_DRIVE_INTEGRATION, SYNC_ARCHITECTURE, PLATFORM_COMPATIBILITY, SECURITY_ARCHITECTURE, TESTING_STRATEGY, DEVELOPMENT_ROADMAP, RISK_REGISTER, RW_00_REPORT |
| Existencia de los 8 ADR | **PASS** | `docs/research-workspace/adr/ADR-0001..0008-*.md` |
| Estado de cada ADR | **PASS** | `grep -n 'Estado' docs/research-workspace/adr/ADR-*.md`: los 8 tienen `- **Estado:** PROPOSED` |
| Coherencia de referencias cruzadas | **PASS** (con correcciones) | Verificador de enlaces relativos: ningún enlace real roto. Los dos "rotos" detectados (`[label](path.md)` y `[📎 name](path)` en `STORAGE_ARCHITECTURE.md`) son ejemplos literales dentro de code spans. Los dos únicos documentos no enlazados desde otro archivo son los dos `README.md` de índice |
| Consistencia del roadmap | **PASS** | Referencias a fases RW-00..RW-11 consistentes; `DEVELOPMENT_ROADMAP.md` es la fuente de dependencias |
| Correspondencia hallazgos ↔ código fuente | **PASS con correcciones menores** | Se verificaron con `grep -n`/`sed -n` las líneas citadas. Se encontraron rangos imprecisos en documentación de RW-00 y se corrigieron (sin cambiar conclusiones): `markdown.ts`, `layout.ts`, `types.ts`, `validation.ts`, `extensions.tsx`, `repository.ts` y `SECURITY_ARCHITECTURE.md`/`SYNC_ARCHITECTURE.md`/`ADR-0001`/`ADR-0003`/`ADR-0007` |
| Cantidades de documentos | **PASS** | 16 docs + 8 ADRs = 24 principales; + `README.md` y `adr/README.md` = 26 archivos al final de RW-00.0. No hay archivos faltantes ni inesperados |
| Contradicciones arquitectónicas | **PASS (corregidas)** | 1) `ACADEMIC_REFERENCE_DESIGN.md` recomendaba formatters propios; se actualizó a D-07 (evaluar Citation.js/CSL). 2) `STORAGE_ARCHITECTURE.md` decía debounce 500–800 ms; se actualizó a debounce de vault de 1 s (D-03), aclarando que `AUTOSAVE_DELAY_MS = 800` es el autosave del editor (`src/state/workspace.ts:128`). 3) `GOOGLE_DRIVE_INTEGRATION.md`/ADR-0006 mencionaban `drive.appdata` opcional; se alineó a scope inicial solo `drive.file` (D-05) |

---

## D. Registro de decisiones arquitectónicas

Documento: `docs/research-workspace/ARCHITECTURE_DECISION_REGISTER.md`.
Todas las decisiones quedan como **PROPUESTA** pendientes de aprobación expresa del propietario.

| ID | Tema | Recomendación registrada | ADR / documento |
| --- | --- | --- | --- |
| D-01 | Modelo de almacenamiento | Alternativa C híbrida: JSON canónico para notas, vault durable, Markdown como proyección, binarios en FS, Dexie índice/caché reconstruible en desktop, IndexedDB persistente en web, credenciales en SO, migraciones reversibles | ADR-0001, ADR-0002, ADR-0003 |
| D-02 | Cambios existentes del editor | Preservar Option 3.1–3.3; consolidar con commits independientes; no commitear en RW-01.0 | `EDITOR_PENDING_CHANGES_REVIEW.md` |
| D-03 | Configuración del vault | `~/Documents/ResearchWorkspace/` sugerida y configurable; UUID estables; frontmatter YAML; debounce 1 s; escrituras atómicas; flush al cerrar/cambiar; SHA-256; recuperación; backup previo a migraciones; cadencia a validar en RW-02 | ADR-0002, ADR-0003 |
| D-04 | Sincronización | GitHub notas/texto/versionado; Drive documentos/archivos; escritor único por entidad/ruta; no doble sync no coordinada; mantener GitHub; sync ≠ backup | ADR-0005, ADR-0007 |
| D-05 | Google Drive | Scope inicial `drive.file`; PKCE desktop; navegador del sistema; tokens seguros; solo desktop; sin permisos globales; `drive.appdata` solo ante necesidad; documentar limitaciones; sin auth real | ADR-0006 |
| D-06 | Anotaciones PDF | No destructivas; sidecar JSON durable; Dexie índice; identidad estable; páginas/posiciones; PDF original preservado; sin OCR inicial | ADR-0004 |
| D-07 | Referencias académicas | Evaluar Citation.js; motor CSL compatible; IEEE y APA 7 inicial; BibTeX/RIS; Crossref futuro; evitar formatters propios salvo necesidad demostrada; sin instalar dependencias | `ACADEMIC_REFERENCE_DESIGN.md` |
| D-08 | Testing | Playwright + `@axe-core/playwright` (o compatible); E2E, a11y, regresión, seguridad, integridad; separar pruebas web de Tauri; no asumir que Playwright valida WebView/APIs nativas | `TESTING_STRATEGY.md` |
| D-09 | Plataformas | Linux Tauri primario; mantener web operativa; feature detection/platform adapters; no Windows/macOS/móvil todavía | ADR-0008 |

**Autorización pendiente:** ninguna ADR cambió a `ACCEPTED` (verificado: 8 de 8 siguen
`PROPOSED`).

---

## E. Resultados de typecheck, tests y builds

Entorno verificado: Node `v26.14.0`, pnpm `11.29.0`, rustc/cargo `1.100.1`, toolchain
`stable-x86_64-unknown-linux-gnu`, WebKitGTK `2.52.6`, librsvg `2.62.1`, ayatana-appindicator
`0.5.94`; **`xdo.pc` no encontrado** por pkg-config (ver bloqueos).

| Comando | Exit code | Duración | Resultado | Advertencias / errores | Limitaciones |
| --- | --- | --- | --- | --- | --- |
| `pnpm typecheck` (`tsc --noEmit`) | **0** | 1 s | Sin errores | Ninguna | Solo verificación de tipos |
| `pnpm test` (`vitest run`) | **0** | 11 s (Vitest 9.17 s) | `Test Files 33 passed (33)` · `Tests 360 passed (360)` | Vitest sugiere `pool: 'vmThreads'` (no es error) | No incluye E2E (no instalado) |
| `pnpm build` (`next build`) | **0** | 8 s | Next.js 16.5.3 Turbopack: compilado 3.0 s, TypeScript 1.159 s, 3/3 páginas estáticas (`/`, `/_not-found`) | Ninguna | Build web; no `build:desktop` |
| `cargo check --offline` (en `src-tauri/`) | **0** | 44 s | Compila `my-notes 0.1.0` con `tauri 2.13.1`, `tauri-build 2.8.1`, `tauri-macros 2.8.1`, `keyring 3.6.3`, `webkit2gtk 3.1.0`, `tao 0.38.0` | Sin errores en la salida capturada | No enlaza ni genera binario; no es `cargo build` ni `pnpm desktop:build`. Requiere red solo si faltaran crates (no fue el caso con `--offline`) |

Comandos **no ejecutados** y motivo:
- `pnpm build:desktop`, `pnpm desktop:build`: fuera del baseline pedido; se harán en RW-01.4. Además
  el bundle requiere verificar `libxdo`.
- Aplicación interactiva: prohibido en esta fase (no se tocaron datos personales).
- Pruebas reales de GitHub/Google Drive/Crossref: sin credenciales y prohibido en esta fase.

---

## F. Estado de los cambios pendientes del editor

Detalle completo en `docs/research-workspace/EDITOR_PENDING_CHANGES_REVIEW.md`.

| Funcionalidad | Estado | Evidencia |
| --- | --- | --- |
| Option 3.1 — Slash menu `/` | **IMPLEMENTADA y testeada (14 tests), sin commitear. PARCIAL respecto del plan** (no incluye el grupo `Media` con pickers de imagen/PDF de `docs/plan-options-1-4.md` §3.1) | `src/editor/slashMenu.ts` (18 comandos, grupos Basic/Blocks/Insert, `@tiptap/suggestion` con `allowedPrefixes: [" "]`, guardas de code block/inline code); registrado en `src/editor/extensions.tsx:212`; tests en `slashMenu.test.ts` |
| Option 3.2 — Bubble menu de selección | **IMPLEMENTADA y testeada (4 tests bubble), sin commitear** | `src/editor/InlineMenus.tsx` (`EditorBubbleMenu`, `BUBBLE_ACTIONS` bold/italic/underline/strike/code/highlight/link, visible solo con `TextSelection` no vacía fuera de code block); montado en `EditorPane.tsx:354`; tests en `InlineMenus.test.tsx` |
| Option 3.3 — Barra de herramientas de tablas | **IMPLEMENTADA y testeada (8 tests tabla), sin commitear** | `src/editor/InlineMenus.tsx` (`TABLE_ACTIONS` x10, `TableToolbar`, `canRunTableAction`, `runTableAction`, `disabledTableActions`); montado en `EditorPane.tsx:252`; tests en `InlineMenus.test.tsx` |
| Refactor compartido | **OK** | `src/editor/blockActions.ts` extrae `applyBlock` (40 líneas) y `Toolbar.tsx:31` lo importa; lógica idéntica (diff revisado) |
| Cobertura | 12 tests `InlineMenus` + 14 `slashMenu` = **26 nuevos**; suite total **360** | `pnpm test` exit 0 |
| Regresiones | No detectadas por la suite | Tests existentes verdes; `applyBlock` equivalente |
| Hallazgos | **E-01** (LOW, a11y): bubble menu se oculta al recibir foco por teclado porque `shouldShow` exige `view.hasFocus()` (`InlineMenus.tsx:143`). **E-02** (LOW, UX): Escape en slash popup deja `dismissed=true` hasta que se reinicia la sugerencia. **E-03** (LOW, UX): popup sin clamp al viewport. **E-04** (LOW, a11y): sin `aria-activedescendant`/relación ARIA del listbox con el editor. **E-05** (LOW): faltan comandos Media (imagen/PDF) | Detalle en el documento de revisión §4 |
| Seguridad | Sin hallazgos de severidad | Popup usa `textContent` (sin `innerHTML`); link validado por Tiptap Link y `validateDoc`/`isSafeUrl` (`src/domain/validation.ts:123-158`); sin acceso nativo ni red |
| Compatibilidad | Tiptap v3.35.3 (sin dependencias nuevas); DOM/React puro → web y WebKitGTK; `BubbleMenu` de `@tiptap/react/menus`; tokens CSS existen en `src/app/globals.css` (verificados) | No se ejecutó en ventana Tauri (NOT VERIFIED); `pnpm build` web pasó |

Los archivos y sus SHA-256 de baseline están en `EDITOR_PENDING_CHANGES_REVIEW.md` §1.
Los criterios de aceptación para RW-01.1 están en §9 del mismo documento.

---

## G. Hallazgos y bloqueos

### Bloqueos
- **Ninguno que impida RW-01.0** (documentación) ni RW-01.1 (consolidación en commit), siempre que
  el propietario autorice crear la rama y commitear.
- **Pendientes de entorno (no bloquean RW-01.0):**
  1. `libxdo` (`xdo.pc`) no encontrado por pkg-config; `docs/desktop.md` lo lista como
     prerequisito. No afectó `cargo check --offline`. Un build completo de Tauri podría requerirlo;
     no se instaló (prohibido en esta fase).
  2. No hay Playwright/`@axe-core/playwright` instalados; se proponen en D-08 y requieren
     autorización para modificar `package.json`/`pnpm-lock.yaml` en RW-01.3.
  3. Sin red/credenciales: no se validaron OAuth real, GitHub real ni Google Drive real.
  4. No se ejecutó la app interactivamente; comportamiento de UI/clipboard/ventana Tauri queda NOT
     VERIFIED hasta RW-01.4.

### Hallazgos de esta fase
- **H-01 (LOW, doc):** referencias de línea imprecisas en documentos de RW-00 — corregidas en
  `docs/research-workspace/` (sin cambio de conclusiones).
- **H-02 (MEDIUM, doc):** `README.md:25-29`, `docs/architecture.md:116` (Tiptap v2) y
  `odd/tasks/pkms.md:63-77` siguen desactualizados respecto de la implementación; la corrección
  está planificada en RW-01.1/RW-01.4 (pendiente de autorización).
- **H-03 (LOW, editor):** E-01..E-05 (ver §F).
- **H-04 (INFO):** `docs/research-workspace/` tiene 32 archivos al final de RW-01.0: 16 docs de
  RW-00 + 8 ADR + 2 README índice + 6 docs nuevos.
- No se encontraron cambios inesperados en el working tree.

---

## H. Estrategia de ramas y commits

Documento completo: `docs/research-workspace/RW_01_GIT_STRATEGY.md`.

- **Rama propuesta:** `feat/research-workspace-rw01` — verificado que **no existe** (`git branch -a`
  solo muestra `feat/pkms`, `* main`, `remotes/origin/main`).
- **Creación:** `git switch -c feat/research-workspace-rw01` (no descarta cambios del working tree;
  a ejecutar solo con autorización).
- **Secuencia propuesta (10 commits):**
  1. `docs(research-workspace): add RW-00 audit, architecture design and proposed ADRs`
  2. `docs(research-workspace): add RW-01.0 baseline, decisions and execution plan`
  3. `refactor(editor): share block mapping between toolbar and menus` (`blockActions.ts`,
     `Toolbar.tsx`)
  4. `feat(editor): slash command menu (Option 3.1)` (`slashMenu.ts`, test, `extensions.tsx`)
  5. `feat(editor): bubble formatting menu (Option 3.2)` (`InlineMenus.tsx` bubble,
     `InlineMenus.test.tsx`, `EditorPane.tsx`)
  6. `feat(editor): table context toolbar (Option 3.3)` (`InlineMenus.tsx` table, tests,
     `EditorPane.tsx`)
  7. `feat(editor): verify and add desktop clipboard image paste fallback (Option 3.5)`
  8. `feat(editor): reading mode, typography settings and section numbering (Option 3.6-3.7)`
  9. `test: add Playwright and axe E2E baseline`
  10. `docs: update README, architecture ADR and ODD log; close RW-01`
- Cada commit debe pasar `pnpm typecheck` + `pnpm test`; los de UI, también `pnpm build`; los de
  desktop, `pnpm desktop:build` + prueba manual.
- **No** se creó rama, commit ni push en esta fase.

---

## I. Plan definitivo de RW-01

Documento completo: `docs/research-workspace/RW_01_EXECUTION_PLAN.md`.

| Subfase | Objetivo | Entregable clave |
| --- | --- | --- |
| RW-01.0 | Decisiones arquitectónicas y baseline (actual) | 6 docs + ADRs actualizados (PROPOSED) + baseline ejecutada |
| RW-01.1 | Consolidación del editor existente | Rama creada; Option 3.1–3.3 revisadas/corregidas si corresponde y commiteadas atómicamente; 360+ tests verdes |
| RW-01.2 | Finalización de Option 3 | 3.5 verificación/fallback clipboard en Tauri; 3.6 modo lectura + tipografía; 3.7 numeración de secciones; tests y build desktop |
| RW-01.3 | Quality Engineering | Playwright + `@axe-core/playwright`; E2E web, a11y, regresión, seguridad, performance inicial; distinción explícita web vs Tauri |
| RW-01.4 | Validación y cierre | Build web y desktop Linux, pruebas interactivas controladas, docs actualizadas, criterios validados, informe final |

---

## J. Archivos generados o modificados

### Creados (6)
- `docs/research-workspace/ARCHITECTURE_DECISION_REGISTER.md`
- `docs/research-workspace/RW_01_BASELINE_REPORT.md`
- `docs/research-workspace/RW_01_EXECUTION_PLAN.md`
- `docs/research-workspace/RW_01_GIT_STRATEGY.md`
- `docs/research-workspace/EDITOR_PENDING_CHANGES_REVIEW.md`
- `docs/research-workspace/RW_01_0_REPORT.md`

### Actualizados (solo bajo `docs/research-workspace/`, para registrar D-01..D-09 y corregir referencias de línea)
- `docs/research-workspace/README.md`
- `docs/research-workspace/CURRENT_STATE_AUDIT.md`
- `docs/research-workspace/STORAGE_ARCHITECTURE.md`
- `docs/research-workspace/SYNC_ARCHITECTURE.md`
- `docs/research-workspace/SECURITY_ARCHITECTURE.md`
- `docs/research-workspace/TESTING_STRATEGY.md`
- `docs/research-workspace/ACADEMIC_REFERENCE_DESIGN.md`
- `docs/research-workspace/RW_00_REPORT.md`
- `docs/research-workspace/adr/ADR-0001-canonical-persistence-model.md`
- `docs/research-workspace/adr/ADR-0002-vault-design.md`
- `docs/research-workspace/adr/ADR-0003-document-identity.md`
- `docs/research-workspace/adr/ADR-0004-pdf-annotations-storage.md`
- `docs/research-workspace/adr/ADR-0005-sync-architecture.md`
- `docs/research-workspace/adr/ADR-0006-google-drive-oauth.md`
- `docs/research-workspace/adr/ADR-0007-github-google-drive-coexistence.md`
- `docs/research-workspace/adr/ADR-0008-web-desktop-compatibility.md`

### Sin modificar
- Ningún archivo de `src/`, `src-tauri/`, `package.json`, `pnpm-lock.yaml`, `next.config.ts`,
  `vitest.config.mts`, `tsconfig.json`, `eslint.config.mjs`.
- `git diff --stat` sigue mostrando solo los 3 archivos modificados preexistentes del editor.
- `git status` sigue mostrando los mismos 5 archivos nuevos sin trackear en `src/editor/`.

---

## K. Autorizaciones necesarias para RW-01.1

1. **Aprobar las decisiones** del `ARCHITECTURE_DECISION_REGISTER.md` (al menos D-01, D-02 y D-03;
   D-08 para más adelante).
2. **Autorizar la creación de la rama** `feat/research-workspace-rw01` desde `main`.
3. **Autorizar commitear** Option 3.1–3.3 (los 8 archivos del editor) en commits atómicos según
   `RW_01_GIT_STRATEGY.md`.
4. **Decidir** si se corrigen antes de commitear los hallazgos E-01 (foco teclado bubble menu),
   E-02 (Escape slash menu) y E-03 (clamping popup), o si se registran como deuda para una fase
   posterior.
5. **Decidir** si se agregan los comandos Media (imagen/PDF) al slash menu en RW-01.1 (E-05).
6. **Decidir** si se instala `libxdo-dev` en el sistema para habilitar builds completos de Tauri
   (acción del propietario fuera de la app; en esta fase no se ejecutó).
7. **Autorizar más adelante** la instalación de Playwright y `@axe-core/playwright` (modifica
   `package.json` y `pnpm-lock.yaml`) en RW-01.3.
8. **Autorizar** (o no) cambiar el estado de los ADR de `PROPOSED` a `ACCEPTED`; hasta entonces
   permanecen todos en PROPOSED.
9. Confirmar que no se hace `push` ni merge a `main` sin nueva instrucción expresa.

---

## L. Estado final de RW-01.0

**PASS**

Justificación con evidencia:
- Se verificó el estado real del repositorio: rama `main`, HEAD `6debc93`, working tree inicial y
  final preservado, sin cambios inesperados.
- Se validaron los 16 documentos y 8 ADRs de RW-00.0; los 8 ADR siguen **PROPOSED**; los enlaces
  y referencias fueron verificados y las referencias de línea imprecisas fueron corregidas.
- Se registraron D-01 a D-09 en `ARCHITECTURE_DECISION_REGISTER.md` y se actualizaron los ADR y
  documentos relacionados sin cambiar ninguna conclusión ni aceptar ninguna ADR.
- Se ejecutaron las verificaciones de baseline: `pnpm typecheck` exit 0 (1 s), `pnpm test` exit 0
  (33 archivos, 360 tests), `pnpm build` exit 0 (8 s), `cargo check --offline` exit 0 (44 s).
- Se revisó completamente el working tree del editor (Option 3.1–3.3): implementado, con 26 tests
  nuevos verdes, sin commitear, con hallazgos menores documentados y criterios de aceptación.
- Se preparó la estrategia de rama/commits (rama `feat/research-workspace-rw01` verificada como
  inexistente) y el plan detallado de RW-01 (RW-01.1 a RW-01.4).
- No se modificó código fuente, no se crearon ramas, commits ni push, no se instalaron
  dependencias y no se accedió a credenciales ni a Google Drive real.

Se detiene la ejecución aquí. **No se inicia RW-01.1** sin autorización explícita del propietario.
