# Architecture Decision Register — Research Workspace

**Fase:** RW-01.0 (registro) · actualizado en RW-01.1
**Estado global:** las decisiones **D-01 a D-09 fueron APROBADAS** por el propietario en RW-01.1
(fecha de aceptación: **2027-01-02**). Los ADR-0001 a ADR-0008 pasaron a estado `ACCEPTED`.
La arquitectura aprobada no es sinónimo de implementada: ver §6 (implementado vs pendiente).
**Base:** `docs/research-workspace/RW_00_REPORT.md` y `adr/ADR-0001..0008*.md`.

## 1. Convención

- **Registro:** las decisiones recibidas en RW-01.0 (`D-xx`) se registran aquí tal como fueron
  formuladas, con su estado, su ADR/documento de respaldo y el impacto técnico.
- **Estados posibles:** `PROPUESTA` (pendiente de aprobación del propietario), `APROBADA`
  (autorizada expresamente por el propietario), `SUPERSEDED` (reemplazada por otra decisión).
- **Regla:** el cambio de estado de un ADR a ACCEPTED requiere autorización expresa del propietario.
  En RW-01.1 el propietario autorizó explícitamente la aprobación de D-01 a D-09 y el cambio de
  los ADR a ACCEPTED (fecha 2027-01-02).

## 2. Decisiones registradas (RW-01.0)

| ID | Tema | Recomendación registrada | Estado | ADR / documento relacionado |
| --- | --- | --- | --- | --- |
| **D-01** | Modelo de almacenamiento | Alternativa C (híbrida): ProseMirror JSON canónico para notas; persistencia durable en el vault local de escritorio; Markdown como proyección portable/interoperable; binarios en el sistema de archivos; Dexie como índice y caché reconstruible en desktop; IndexedDB como almacenamiento persistente de la versión web mientras corresponda; credenciales en el almacén seguro del SO; migraciones reversibles y verificadas. Evitar múltiples fuentes de verdad independientes para una misma entidad. | **APROBADA** (2027-01-02) | ADR-0001, ADR-0002, ADR-0003; `STORAGE_ARCHITECTURE.md` |
| **D-02** | Cambios existentes del editor | Preservar íntegramente Option 3.1–3.3; preparar revisión y consolidación mediante commits independientes; no commitear durante RW-01.0. | **APROBADA** (2027-01-02) | `EDITOR_PENDING_CHANGES_REVIEW.md`; `RW_01_GIT_STRATEGY.md` |
| **D-03** | Configuración del vault | Valores iniciales propuestos: ruta sugerida `~/Documents/ResearchWorkspace/`, configurable por el usuario; UUID estables para documentos; frontmatter YAML en la proyección Markdown; debounce inicial de autoguardado de 1 segundo; escrituras atómicas; flush al cerrar o cambiar de documento; validación SHA-256 cuando corresponda; recuperación ante fallos; backups previos a migraciones. La cadencia se valida con pruebas de rendimiento y recuperación en RW-02. No implementar el vault en RW-01.0. | **APROBADA** (2027-01-02) | ADR-0002, ADR-0003; `STORAGE_ARCHITECTURE.md` |
| **D-04** | Sincronización | GitHub para versionado de notas y contenido textual; Google Drive para documentos y archivos; escritor único por entidad o ruta inicialmente; prohibir doble sincronización no coordinada; mantener la integración GitHub existente; no confundir sincronización con backup. | **APROBADA** (2027-01-02) | ADR-0005, ADR-0007; `SYNC_ARCHITECTURE.md` |
| **D-05** | Google Drive | Scope inicial `drive.file`; OAuth 2.0 con PKCE para desktop; autenticación por navegador del sistema; almacenamiento seguro de tokens; integración inicial exclusiva de escritorio; no solicitar permisos globales de Drive sin justificación; evaluar `drive.appdata` solo ante necesidad concreta; documentar limitaciones de acceso a archivos existentes bajo `drive.file`; no realizar autenticación real. | **APROBADA** (2027-01-02) | ADR-0006; `GOOGLE_DRIVE_INTEGRATION.md` |
| **D-06** | Anotaciones PDF | Anotaciones no destructivas; sidecar JSON durable; Dexie como índice; identidad documental estable; referencias a páginas y posiciones; preservación del PDF original; OCR fuera del alcance inicial. | **APROBADA** (2027-01-02) | ADR-0004; `PDF_ENGINE_DESIGN.md` |
| **D-07** | Referencias académicas | Evaluar Citation.js; utilizar CSL mediante un motor compatible; soporte inicial IEEE y APA 7; importación y exportación BibTeX y RIS; integración futura con Crossref; evitar formatters bibliográficos propios salvo necesidad técnica demostrada; no instalar dependencias en esta fase. | **APROBADA** (2027-01-02) | `ACADEMIC_REFERENCE_DESIGN.md` (actualizado en RW-01.0) |
| **D-08** | Testing | Proponer Playwright, `@axe-core/playwright` o alternativa compatible; pruebas E2E, de accesibilidad, regresión, seguridad e integridad documental; diferenciar pruebas web de las específicas de Tauri; no asumir que Playwright sobre browser convencional valida el webview o las APIs nativas de escritorio. | **APROBADA** (2027-01-02) | ADR-0008; `TESTING_STRATEGY.md` (actualizado en RW-01.0) |
| **D-09** | Plataformas | Linux Tauri como plataforma primaria; mantener la versión web operativa; feature detection y platform adapters; no implementar Windows, macOS ni móviles todavía. | **APROBADA** (2027-01-02) | ADR-0008; `PLATFORM_COMPATIBILITY.md` |

## 3. Aclaraciones e impactos técnicos de cada decisión

### D-01 — Almacenamiento
- Confirmado que la Alternativa C no cambia el modelo en memoria ni el editor: `DocNode` JSON y
  `validateDoc` siguen siendo el contrato (`src/domain/types.ts:88-104`,
  `src/domain/validation.ts:58-92,123-147`).
- En desktop, el vault es la fuente durable; Dexie queda como índice/caché reconstruible. En web
  sin acceso a filesystem, IndexedDB sigue siendo el almacenamiento persistente (progressive
  enhancement, ADR-0008).
- No implementado en RW-01.0. Implementación en RW-02.

### D-02 — Editor
- El working tree actual contiene Option 3.1 (slash menu), 3.2 (bubble menu) y 3.3 (barra de
  tablas), con 26 tests nuevos verdes. No se crearon commits en RW-01.0.
- Criterios de aceptación y riesgos en `EDITOR_PENDING_CHANGES_REVIEW.md`.

### D-03 — Vault
- Valores iniciales: ruta sugerida `~/Documents/ResearchWorkspace/`, configurable; UUID estables;
  frontmatter YAML en `.md`; debounce de materialización al vault de 1 s (el autosave del editor
  actual es de 800 ms, `src/state/workspace.ts:128` — `AUTOSAVE_DELAY_MS = 800`); escrituras
  atómicas (`tmp` + verificación SHA-256 + rename); flush al cerrar/cambiar de documento;
  backups previos a migraciones.
- La cadencia exacta se valida en RW-02 con pruebas de rendimiento y recuperación (no se midió
  todavía).

### D-04 / D-07 (sync) — Coexistencia
- Regla de escritor único por ruta/entidad en `SyncStateRepository`; `GitHubSyncProvider` envuelve
  el motor actual sin reescribirlo; `GoogleDriveSyncProvider` opera sobre el vault.
- Sincronización, versionado y backup se mantienen como conceptos separados.

### D-05 — Google Drive
- Scope inicial **solo** `drive.file`; `drive.appdata` se evalúa únicamente si aparece una
  necesidad concreta (p. ej. journal interno). No se piden scopes globales (`drive`) ni
  `drive.readonly` en la integración inicial.
- Limitación documentada: `drive.file` solo da acceso a archivos/carpetas creados o abiertos
  explícitamente por la app; seleccionar una carpeta existente no otorga acceso a todo su
  contenido. La app creará su propia carpeta remota.
- No se realizó autenticación real ni llamadas a Google en esta fase.

### D-06 — Anotaciones PDF
- Sidecar JSON durable en `.my-notes/annotations/<fileId>.json`, Dexie como índice, `fileId`
  estable, anclas por página y texto, PDF original intacto, OCR fuera del alcance inicial.

### D-07 — Referencias
- Se actualiza la recomendación de `ACADEMIC_REFERENCE_DESIGN.md`: se usará un motor CSL
  compatible (citación vía `Citation.js`/`citeproc-js`) como base preferida para IEEE y APA 7, en
  lugar de formatters propios; los formatters propios quedan solo como fallback si una capacidad
  técnica lo exige. No se instalaron dependencias en esta fase.

### D-08 — Testing
- Se incorporan al plan Playwright y `@axe-core/playwright` (a instalar solo si el propietario lo
  autoriza en RW-01.1/RW-01.3).
- Las pruebas de navegador convencional validan la app **web**; la verificación de Tauri (vault,
  watcher, keychain, loopback OAuth, diálogo nativo) requiere prueba manual/WebDriver en el binario
  Linux y se documenta aparte.

### D-09 — Plataformas
- Linux Tauri primario; web operativa; Windows/macOS/móvil no se implementan en esta etapa
  (RW-11 como evaluación futura).

## 4. Decisiones del propietario — estado de aprobación

| # | Decisión | Recomendación | Estado |
| --- | --- | --- | --- |
| 1 | Aprobar Alternativa C (D-01) | Sí | **APROBADA** (2027-01-02) |
| 2 | Autorizar commit de Option 3.1–3.3 (D-02) | Sí, en commits atómicos en rama `feat/research-workspace-rw01` | **APROBADA** (2027-01-02) |
| 3 | Ruta inicial del vault y frontmatter YAML (D-03) | `~/Documents/ResearchWorkspace/`, configurable; frontmatter YAML | **APROBADA** (2027-01-02) |
| 4 | Reparto de sync GitHub/Drive y escritor único (D-04) | Aprobar | **APROBADA** (2027-01-02) |
| 5 | Google Drive: scope inicial `drive.file`, desktop-only (D-05) | Aprobar | **APROBADA** (2027-01-02) |
| 6 | Anotaciones PDF híbridas sidecar + Dexie, sin OCR inicial (D-06) | Aprobar | **APROBADA** (2027-01-02) |
| 7 | Motor CSL vía Citation.js para IEEE/APA 7 (D-07) | Aprobar | **APROBADA** (2027-01-02) |
| 8 | Agregar Playwright y `@axe-core/playwright` como devDependencies (D-08) | Aprobar en RW-01.3 | **APROBADA** (2027-01-02); instalación diferida a RW-01.3 |
| 9 | Web degradada sin vault/Drive; Linux Tauri primario (D-09) | Aprobar | **APROBADA** (2027-01-02) |
| 10 | Aceptar ADR-0001..0008 cambiando su estado a `ACCEPTED` | Solo con autorización expresa | **APROBADA** (2027-01-02) |

## 5. Evidencia del cumplimiento de RW-01.0/RW-01.1

- Los 8 ADR pasaron a `Estado: ACCEPTED` con fecha de aceptación 2027-01-02 (verificado con
  `grep -n 'Estado' docs/research-workspace/adr/ADR-*.md`).
- En RW-01.0 no se modificó código fuente ni se crearon ramas/commits/push.
- En RW-01.1 el propietario autorizó crear `feat/research-workspace-rw01`, consolidar Option
  3.1–3.3, corregir E-01 a E-05, actualizar documentación, commitear en la rama y publicarla.

## 6. Arquitectura aprobada vs implementada vs pendiente (RW-01.1)

| Decisión | Estado de aprobación | Estado de implementación | Fase |
| --- | --- | --- | --- |
| D-01 / D-03 Vault híbrido y configuración | APROBADA | **No implementada** | RW-02 |
| D-02 Option 3.1–3.3 del editor | APROBADA | **Implementada y consolidada en RW-01.1** (slash menu, bubble menu, barra de tablas, `blockActions`, correcciones E-01..E-05) | RW-01.1 |
| D-04/D-05 Sincronización Google Drive + coexistencia | APROBADA | **No implementada** | RW-07 |
| D-06 Anotaciones PDF | APROBADA | **No implementada** | RW-04/RW-05 |
| D-07 Referencias académicas | APROBADA | **No implementada** | RW-06 |
| D-08 Testing (Playwright/axe) | APROBADA | **Pendiente de instalación y baseline** | RW-01.3 |
| D-09 Plataformas (web + Linux Tauri) | APROBADA | **Vigente** (web build y Tauri Linux operativo según baseline; validación interactiva pendiente) | Transversal |
| Option 3.5 (clipboard desktop), 3.6 (modo lectura/tipografía), 3.7 (numeración) | Incluidas en el plan de RW-01 | **No implementadas** | RW-01.2 |

Validaciones pendientes: rendimiento del vault (RW-02), pruebas interactivas en ventana Tauri (RW-01.4), autenticación real Google Drive (RW-07), verificación pública de pruebas E2E (RW-01.3).
