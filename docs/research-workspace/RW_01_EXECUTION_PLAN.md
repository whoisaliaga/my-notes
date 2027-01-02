# RW-01 Execution Plan — Estabilización y finalización del editor

**Estado:** PLAN PROPUESTO (RW-01.0).
**Precondición general:** aprobación del propietario y autorización explícita para cada subfase.
**Objetivo de RW-01:** cerrar la deuda del editor y dejar una baseline de calidad verificable antes
de tocar la persistencia/vault (RW-02).

## Mapa de subfases

```mermaid
flowchart LR
  R10["RW-01.0\nDecisiones y baseline"] --> R11["RW-01.1\nConsolidación del editor existente"]
  R11 --> R12["RW-01.2\nFinalización de Option 3\n(3.5, 3.6, 3.7)"]
  R12 --> R13["RW-01.3\nQuality Engineering\n(E2E, a11y, regresión, seguridad, perf)"]
  R13 --> R14["RW-01.4\nValidación y cierre"]
```

---

## RW-01.0 — Decisiones arquitectónicas y establecimiento de baseline (fase actual)

| Campo | Detalle |
| --- | --- |
| **Alcance** | Verificar integridad de RW-00, registrar D-01..D-09, preparar estrategia Git, revisar cambios pendientes del editor, ejecutar typecheck/test/build y `cargo check --offline`, crear los 6 documentos de RW-01.0. |
| **Exclusiones** | Cualquier cambio en `src/`, ramas, commits, push, instalación de dependencias, autenticación real. |
| **Dependencias** | RW-00.0 completado (PASS). |
| **Pruebas** | `pnpm typecheck`, `pnpm test`, `pnpm build`, `cargo check --offline` (todos ejecutados; resultados en `RW_01_BASELINE_REPORT.md`). |
| **Entregables** | `ARCHITECTURE_DECISION_REGISTER.md`, `RW_01_BASELINE_REPORT.md`, `RW_01_EXECUTION_PLAN.md`, `RW_01_GIT_STRATEGY.md`, `EDITOR_PENDING_CHANGES_REVIEW.md`, `RW_01_0_REPORT.md`; ADR y docs relacionados actualizados. |
| **Riesgos** | Tocar archivos fuera de `docs/research-workspace/` (mitigado: solo se escribió allí). |
| **DoD** | 6 documentos creados, todos los chequeos ejecutados con resultado, working tree de `src/` intacto, sin ramas/commits/push. |

---

## RW-01.1 — Consolidación del editor existente

| Campo | Detalle |
| --- | --- |
| **Objetivo** | Consolidar en commits atómicos el trabajo preexistente de Option 3.1–3.3 (slash menu, bubble menu, barra de tablas, `blockActions` y sus tests) y corregir solo los hallazgos justificados. |
| **Alcance** | Crear la rama `feat/research-workspace-rw01` (autorizada). Revisar `EDITOR_PENDING_CHANGES_REVIEW.md`. Corregir E-01 (foco/accesibilidad bubble menu), E-02 (Escape en slash menu), E-03 (clamping popup) si se aprueban, y decidir E-05 (pickers de imagen/PDF en slash menu o documentarlo como fuera de alcance). Ejecutar typecheck/test/build. Commits atómicos en el orden de `RW_01_GIT_STRATEGY.md` (docs RW-00 → docs RW-01.0 → refactor blockActions → slash menu → bubble menu → table toolbar). No modificar comportamiento de Toolbar. |
| **Exclusiones** | Option 3.5, 3.6, 3.7 (van en RW-01.2); Playwright/axe (RW-01.3); vault/RW-02. |
| **Dependencias** | RW-01.0 aprobado; autorización para crear la rama y commitear. |
| **Pruebas** | `pnpm typecheck` (0 errores), `pnpm test` (≥ 360 tests, incluidos los 26 nuevos), `pnpm build` (exit 0). Browser smoke manual de `/` y `[[` en la misma página (si el propietario puede ejecutar la app). Tests nuevos para E-01/E-02/E-03 si se corrigen. Verificar `git show --stat` de cada commit. |
| **Entregables** | Rama `feat/research-workspace-rw01` con commits atómicos (documentación separada del código). Working tree limpio de los cambios del editor. Reporte breve en `odd/tasks/pkms.md` / log. |
| **Riesgos** | Perder los cambios sin commitear al manipular Git → mitigación: `git switch -c` (no descarta), `git add` explícito por archivo, nunca `reset --hard`/`clean`/`stash`. Mezclar docs con código en un commit → mitigación: secuencia de commits en tabla. Romper Tiptap por correcciones no testeadas → mitigación: tests primero para cada corrección. |
| **Rollback** | `git revert <commit>` en la rama. El working tree original está commiteado; `main` queda intacto. Si la rama se abandona, volver a `main` sin descartar cambios solo con autorización. |
| **Definition of Done** | (1) Tipo/typecheck/tests/build verdes. (2) Los 8 archivos del editor commiteados en la rama. (3) `git status` sin cambios de `src/editor/` pendientes. (4) Hallazgos E-01..E-05 corregidos o documentados explícitamente. (5) Sin secretos en commits. |
| **Decisiones pendientes** | ¿Commitear el working tree tal como está o corregir primero E-01..E-03? ¿Agregar los comandos Media (imagen/PDF) al slash menu en esta subfase? |

---

## RW-01.2 — Finalización de Option 3 (3.5, 3.6, 3.7)

| Campo | Detalle |
| --- | --- |
| **Objetivo** | Completar las funcionalidades restantes del editor especificadas en `docs/plan-options-1-4.md` §3.5–3.7. |
| **Alcance** | · **3.5 Clipboard image paste en desktop:** verificar en ventana Tauri Linux el pegado `Ctrl+V` de una imagen real. Si WebKitGTK no lo soporta, implementar fallback (comando Tauri o botón "Paste image"), con permisos acotados y tests unitarios de la ruta de fallback. No se puede declarar PASS sin evidencia real de la ventana Tauri.<br/>· **3.6 Reading mode + tipografía:** settings persistentes `editorFontFamily`, `editorFontSize`, `editorLineHeight`; aplicación como CSS variables en `[data-pkms-editor]`; modo lectura (`Ctrl+Shift+R`) que oculta toolbar/chrome de edición manteniendo TOC/inspector; fullscreen/presentación con Fullscreen API; UI de configuración (popover o diálogo); tests de persistencia y presencia de estilos.<br/>· **3.7 Section numbering:** setting opcional `sectionNumbering` con CSS counters en h1–h3 de `.pkms-editor`; no muta el documento; la exportación Markdown no cambia; toggle en UI; tests. |
| **Exclusiones** | Cambios de modelo de documento; vault; PDF; referencias. |
| **Dependencias** | RW-01.1 completado (rama y commits consolidados). |
| **Pruebas** | Unitarias de settings/repositorio y de aplicar CSS vars/estados; `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm desktop:build`; prueba manual en ventana Tauri Linux de clipboard, modo lectura y numeración. Browser smoke de tipografía. |
| **Entregables** | 3 commits atomáticos (uno por 3.5, 3.6, 3.7) con tests; documentación actualizada en `docs/` y `odd/tasks/pkms.md`; evidencia de clipboard desktop. |
| **Riesgos** | Que WebKitGTK no exponga clipboard de imágenes y el fallback requiera ampliar capabilities → mitigación: evaluar primero, pedir permisos mínimos, no usar shell genérico. Regresiones visuales/layout → tests de presencia y smoke manual. |
| **Rollback** | `git revert` por commit; los nuevos settings tienen defaults y no requieren migración de datos (se pueden agregar a `DEFAULT_SETTINGS` con merge en `getSettings`, patrón actual `src/data/repository.ts:879-887`). |
| **Definition of Done** | 3.5 verificada con evidencia real (o bloqueada explícitamente si no hay forma de pegar imagen en WebKitGTK y el fallback no se aprueba); 3.6 y 3.7 implementadas, persistiendo settings, con tests nuevos y build web/desktop OK. |
| **Decisiones pendientes** | Si se agrega fallback de clipboard en 3.5 y con qué permiso Tauri; valores por defecto de tipografía; atajo de modo lectura; si numeración aplica a h1–h3 o h1–h6. |

---

## RW-01.3 — Quality Engineering

| Campo | Detalle |
| --- | --- |
| **Objetivo** | Incorporar una red de seguridad automatizada (E2E web, accesibilidad, regresión, seguridad, performance inicial) que valide RW-01 y sirva de base para fases siguientes. |
| **Alcance** | · Instalar/agregar (con autorización) Playwright y `@axe-core/playwright` como devDependencies.<br/>· Configurar Suite E2E web: crear libreta/capítulo/página, escribir, autosave (estado `saved`), recargar y verificar persistencia; slash menu `/` abre y ejecuta un comando; bubble menu aparece con selección; barra de tablas opera; import/export Markdown; backup/restore; búsqueda; wiki link/backlink; modo lectura y numeración.<br/>· Accesibilidad con axe en pantallas principales y test de teclado básico.<br/>· Regresión: todos los tests unit/integración actuales + nuevos.<br/>· Seguridad: payloads XSS en Markdown, links peligrosos rechazados, sin `dangerouslySetInnerHTML` de usuario, tokens no persistidos (test de artefactos).<br/>· Performance inicial: medir tiempo de carga de la app y de apertura de una nota con 1.000 páginas sintéticas o dataset de prueba (sin afirmar cifras hasta medirlas).<br/>· **Separar** pruebas web (Playwright) de verificación Tauri (checklist manual/WebDriver en la ventana real): Playwright no valida el webview ni las APIs nativas/permisos de Tauri.<br/>· Nota: `playwright-report/` y `test-results/` ya están en `.gitignore`. |
| **Exclusiones** | Suite E2E de Google Drive/GitHub real (requiere credenciales); pruebas de performance exhaustivas de RW-08. |
| **Dependencias** | RW-01.1 + RW-01.2 completados; aprobación para agregar devDependencies (D-08). |
| **Pruebas** | `pnpm test:e2e` (nuevo script) verde; `pnpm typecheck`, `pnpm test`, `pnpm build` verdes; reporte de axe sin violaciones críticas o con excepciones documentadas; checklist manual Tauri ejecutada y registrada. |
| **Entregables** | Configuración Playwright + axe, tests E2E/regresión/seguridad/performance, reporte de resultados reales, checklist Tauri documentado. |
| **Riesgos** | Descarga de navegadores de Playwright requiere red y puede estar bloqueada → mitigación: usar navegador del sistema si está disponible y reportar BLOCKED si no se puede; tiempo de suite; flakiness (usar roles/labels y esperas deterministas). |
| **Rollback** | `git revert` del commit de testing; no afecta código de producción. |
| **Definition of Done** | Suite E2E + axe ejecutable localmente con resultados documentados; distinción explícita entre validación web y Tauri; sin errores de typecheck/tests/build. |
| **Decisiones pendientes** | Aprobar dependencias Playwright/axe; navegador(es) a usar; umbral de violaciones axe permitidas; si se agrega script `test:e2e`. |

---

## RW-01.4 — Validación y cierre

| Campo | Detalle |
| --- | --- |
| **Objetivo** | Validar integralmente RW-01, actualizar documentación/ODD y cerrar con informe final. |
| **Alcance** | · `pnpm typecheck`, `pnpm test`, `pnpm build`.<br/>· `pnpm build:desktop` y `pnpm desktop:build` (Linux `.deb` + binario) con verificación de artefactos.<br/>· Pruebas interactivas controladas en la ventana Tauri Linux: abrir app, crear/editar nota, slash menu, bubble menu, tabla, modo lectura, tipografía, numeración, clipboard (si se puede), foco por teclado.<br/>· Actualizar `README.md` (estado real), `docs/architecture.md` ADR-2 (Tiptap v3), `odd/tasks/pkms.md` (Log y tasks), docs de `docs/research-workspace/` si cambia algo.<br/>· Validar criterios de aceptación de cada subfase.<br/>· Emitir informe final RW-01 con estado PASS/PARTIAL/FAIL/BLOCKED por punto. |
| **Exclusiones** | RW-02 (vault) en adelante. |
| **Dependencias** | RW-01.1, RW-01.2, RW-01.3. |
| **Pruebas** | Suite completa + build web + build desktop + checklist manual interactiva documentada. |
| **Entregables** | Commits finales de docs; `RW_01_FINAL_REPORT.md` (o actualización del informe de cierre); artefactos Linux verificados. |
| **Riesgos** | Build desktop puede fallar por `libxdo` ausente (detectado en baseline: `pkg-config --modversion xdo` no encontrado) o por entorno → se reporta bloqueo con causa y comando, sin instalar paquetes sin autorización. |
| **Rollback** | Los commits están en la rama; `main` no se modifica hasta autorización. |
| **Definition of Done** | Todos los entregables de RW-01 cumplidos, suite y builds verdes, documentación coherente con la implementación, informe final emitido y decisiones registradas. |
| **Decisiones pendientes** | Aprobar merge a `main` y push (decisión del propietario, fuera del alcance de RW-01.0). |

---

## Reglas transversales de RW-01

1. **No regresar lo existente:** los 360 tests actuales deben seguir verdes en cada commit.
2. **Test-first** para cada cambio de comportamiento (RED→GREEN→refactor) según AGENTS.md/método ODD.
3. **Sin dependencias nuevas** salvo autorización expresa (Playwright/axe en RW-01.3; nada en RW-01.1/01.2 salvo que 3.5 lo requiera y el propietario lo apruebe).
4. **Verificación real:** no declarar PASS una prueba no ejecutada; distinguir web vs Tauri.
5. **Cada commit** debe ser revisable, con mensaje Conventional Commit y sin mezclar docs/código.
6. **Detección de regresiones:** execute suite completa antes y después de cada cambio; documentar comandos y salidas reales.
