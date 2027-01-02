# RW-00.0 — Informe final de auditoría, evolución arquitectónica y planificación técnica

**Proyecto:** `my-notes` → Research Workspace
**Rama:** `main` · **HEAD:** `6debc93b9ceffb331401051632867e7ef77cfd71`
**Naturaleza de la fase:** solo lectura sobre el código; creación exclusiva de documentación nueva
en `docs/research-workspace/`.
**Estado de RW-00.0:** **PASS**

---

## A. Resumen ejecutivo

El proyecto está mejor de lo que sugiere su propia documentación: es un PKMS local-first
funcional, con editor Tiptap v3 muy completo, búsqueda, wiki links, backlinks, grafo, exportación
en múltiples formatos, backup/restore, sincronización GitHub con resolución explícita de
conflictos, historial/restore y una app de escritorio Tauri 2 para Linux. La suite actual tiene
**33 archivos de test y 360 tests que pasan**, el typecheck está limpio (exit 0) y hay además
trabajo reciente del editor (slash menu, bubble menu, barra de tablas) en el working tree con
tests verdes pero **sin commitear**.

Hacia el Research Workspace falta una segunda capa de producto: **vault real de archivos**,
**explorador**, **visor/anotador de PDF**, **gestor de referencias bibliográficas**, **Google
Drive** y una **abstracción de proveedores de sincronización** que permita a GitHub y Drive
convivir sin pisarse. La arquitectura recomendada es **híbrida por tipo de entidad (Alternativa
C)**: el JSON de Tiptap sigue siendo canónico para notas (porque Markdown pierde marcas y nodos
del editor), el vault en disco es el almacenamiento durable (JSON canónico + `.md` legible +
binarios reales) e IndexedDB/Dexie queda como store operativo y índice reconstruible. La
migración es reversible con backup previo, validación por hash y rollback por feature flag.

La evolución es viable sin reescribir la app: se preserve el editor, el modelo de dominio, los
repositorios y el motor GitHub, agregando adaptadores de plataforma y de sincronización. Los
riesgos principales son la divergencia JSON/Markdown, el doble escritor de proveedores y la
pérdida de datos en la migración al vault; todos tienen mitigaciones concretas y fases dedicadas
en el roadmap.

**Cobertura estimada respecto de las capacidades objetivo:** el núcleo PKMS está
mayormente presente; las cuatro capacidades nuevas de mayor peso (vault/explorador, PDF, referencias,
Google Drive) aún no existen y concentran las brechas HIGH/CRITICAL.

---

## B. Estado del repositorio

| Dato | Valor |
| --- | --- |
| Rama activa | `main` |
| Commit HEAD | `6debc93b9ceffb331401051632867e7ef77cfd71` (`feat(editor): collapsible toggle block with markdown details projection and toolbar option`) |
| Working tree inicial | 3 archivos modificados (tracked): `src/editor/EditorPane.tsx` (+3), `src/editor/Toolbar.tsx` (-39/+1), `src/editor/extensions.tsx` (+2); 5 archivos nuevos sin trackear: `src/editor/blockActions.ts`, `src/editor/InlineMenus.tsx`, `src/editor/InlineMenus.test.tsx`, `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`; 0 staged |
| Working tree final | Los mismos cambios preexistentes, intactos. Se agregaron solo archivos nuevos bajo `docs/research-workspace/` (16 documentos + 8 ADRs + `adr/README.md` + `README.md` índice). |
| Cambios preexistentes preservados | Sí: no se ejecutó `git checkout`, `reset`, `stash`, `clean` ni edición sobre `src/`. |
| Commits/push realizados | Ninguno. |
| Archivos nuevos generados | `docs/research-workspace/PRODUCT_VISION.md`, `CURRENT_STATE_AUDIT.md`, `GAP_ANALYSIS.md`, `TARGET_ARCHITECTURE.md`, `STORAGE_ARCHITECTURE.md`, `FILE_MANAGEMENT_DESIGN.md`, `PDF_ENGINE_DESIGN.md`, `ACADEMIC_REFERENCE_DESIGN.md`, `GOOGLE_DRIVE_INTEGRATION.md`, `SYNC_ARCHITECTURE.md`, `PLATFORM_COMPATIBILITY.md`, `SECURITY_ARCHITECTURE.md`, `TESTING_STRATEGY.md`, `DEVELOPMENT_ROADMAP.md`, `RISK_REGISTER.md`, `RW_00_REPORT.md`, `README.md`, `adr/ADR-0001..0008*.md`, `adr/README.md` |

---

## C. Matriz de funcionalidades

Clasificación (detalle completo con evidencia en `CURRENT_STATE_AUDIT.md` §4):
**PASS** = implementada y verificada por tests/código; **PARTIAL** = parcial o sin validación
suficiente; **FAIL** = error comprobado; **NOT IMPLEMENTED** = no existe; **NOT VERIFIED** =
requiere ejecución real no realizada en esta fase.

| # | Funcionalidad | Estado |
| --- | --- | --- |
| F-01 | Jerarquía libreta → capítulo → subcapítulo → página | PASS |
| F-02 | Etiquetas, favoritos, archivo, papelera con restauración | PASS |
| F-03 | Plantillas | PASS |
| F-04 | Editor Tiptap (marcas, títulos, listas, checklists, citas, HR) | PASS |
| F-05 | Tablas editables | PASS |
| F-06 | Callouts y bloques de definición | PASS |
| F-07 | Notas al pie | PASS |
| F-08 | Bloques de código con resaltado de sintaxis | PASS |
| F-09 | KaTeX (inline y bloque) | PASS |
| F-10 | Mermaid | PASS |
| F-11 | Imágenes (upload/paste/drop, caption, alt, ancho, alineación, reemplazo, borrado) | PASS |
| F-12 | Adjuntos PDF en notas | PARTIAL (solo adjunto; sin visor) |
| F-13 | Toggle blocks | PASS |
| F-14 | Wiki links `[[...]]` con sugerencias | PASS |
| F-15 | Backlinks y outgoing links | PASS |
| F-16 | Grafo de conocimiento | PASS |
| F-17 | Búsqueda global (título, contenido, tags) | PASS |
| F-18 | Filtros `tag:` / `notebook:` | PASS |
| F-19 | Find & replace en la página | PASS |
| F-20 | Importación Markdown (archivos y carpeta) | PASS |
| F-21 | Exportación Markdown | PASS |
| F-22 | Exportación HTML / DOCX / PDF / ZIP de notebook | PASS (con limitaciones documentadas) |
| F-23 | Backup y restore JSON | PASS |
| F-24 | Integración GitHub (repos, linking, sync, conflictos, historial) | PASS (código + tests) / NOT VERIFIED (contra GitHub real) |
| F-25 | OAuth Device Flow de GitHub | PASS (unit) / NOT VERIFIED (real) |
| F-26 | Resolución explícita de conflictos | PASS |
| F-27 | Historial y restauración | PASS |
| F-28 | Auto-sync | PASS |
| F-29 | Aplicación de escritorio Tauri 2 para Linux | PASS (artefacto `.deb` + binario) / NOT VERIFIED (ejecución interactiva en esta fase) |
| F-30 | Persistencia IndexedDB/Dexie con migraciones | PASS |
| F-31 | Slash menu, bubble menu y barra de tablas | PASS (working tree, sin commit) |
| F-32 | Modo lectura / tipografía configurable / numeración de secciones | NOT IMPLEMENTED |
| F-33 | Vault de archivos reales y explorador de archivos | NOT IMPLEMENTED |
| F-34 | Visor PDF integrado | NOT IMPLEMENTED |
| F-35 | Anotaciones sobre PDF | NOT IMPLEMENTED |
| F-36 | Gestor de referencias académicas (BibTeX/RIS/CSL/DOI/IEEE/APA) | NOT IMPLEMENTED |
| F-37 | Google Drive / OAuth PKCE | NOT IMPLEMENTED |
| F-38 | Abstracción de proveedores de sync / coexistencia | NOT IMPLEMENTED |
| F-39 | Learning Engine (flashcards/SRS) | NOT IMPLEMENTED |
| F-40 | AI Research Engine | NOT IMPLEMENTED |
| F-41 | Builds Windows/macOS/Android/iOS | NOT IMPLEMENTED |
| F-42 | E2E / accesibilidad / performance / security tests | NOT IMPLEMENTED |
| F-43 | API de plugins / temas de comunidad | NOT IMPLEMENTED |

**No se encontró ningún FAIL** (defecto funcional comprobado) en el código auditado. Las brechas
son de capacidades no implementadas, de deuda técnica y de documentación desactualizada.

---

## D. Hallazgos

Severidad; evidencia; impacto; recomendación; estado.

### CRITICAL

| ID | Componente | Evidencia | Impacto | Recomendación | Estado |
| --- | --- | --- | --- | --- | --- |
| H-01 | Persistencia / vault | `src/data/db.ts` (único almacén IndexedDB/Dexie); `docs/architecture.md:117` ADR-3; `src-tauri/capabilities/default.json` solo `core:default`; sin `@tauri-apps/plugin-fs` en `package.json` | El trabajo depende del perfil del webview (WebKitGTK) y no hay vault de archivos reales: no se cumple portabilidad/Obsidian/Drive | Implementar Alternativa C en RW-02 (ADR-0001/0002): JSON canónico + `.md` + binarios en vault, Dexie como índice reconstruible | OPEN (diseñado) |

### HIGH

| ID | Componente | Evidencia | Impacto | Recomendación | Estado |
| --- | --- | --- | --- | --- | --- |
| H-02 | Serialización Markdown | `src/domain/markdown.ts:64-73` (descarta color/fuente/tamaño/interlineado), `:102-115` (ancho/alineación de imagen), `:204-205` (título de callout), `:212-222` (toggle como `<details>`), `:227-232` (definición aplanada); `src/domain/markdownImport.ts` (descarta HTML crudo, no importa `$…$` inline) | Markdown no puede ser la única fuente de verdad sin perder datos del editor | Mantener JSON ProseMirror como canónico y `.md` como proyección (ADR-0001/0002) | OPEN (diseñado) |
| H-03 | Sincronización | `src/sync/syncEngine.ts:915` (`syncNotebook` usa `GitHubTransport` directo); `src/sync/githubTransport.ts:9`; sin interfaz de proveedor | Agregar Drive sin coordinación provocaría dos escritores y sobrescrituras | Introducir `SyncProvider`/`SyncCoordinator`/`OperationQueue`/`SyncStateRepository`, envolver el motor actual y aplicar escritor único por ruta (ADR-0005/0007) | OPEN (diseñado) |
| H-04 | Google Drive | `grep` sin coincidencias de Google/PKCE; CSP solo GitHub (`next.config.ts:19`, `src-tauri/tauri.conf.json:26`); `src/sync/tokenStore.ts:18-19` solo `github_token` | No hay sincronización documental con Drive ni respaldo en Drive | OAuth desktop PKCE loopback + keychain `google_drive_tokens` + Drive API v3 (ADR-0006; `GOOGLE_DRIVE_INTEGRATION.md`) | OPEN (diseñado) |
| H-05 | PDF | `grep` sin `pdfjs-dist`; `src/domain/validation.ts:171` solo asset PDF ≤25 MB; `src/editor/nodes/FileAttachment.tsx` | No se pueden leer ni anotar PDFs científicos | Módulo `src/pdf/` con PDF.js incremental PDF-01..04 (`PDF_ENGINE_DESIGN.md`) | OPEN (diseñado) |
| H-06 | Referencias académicas | `grep` sin `bibtex/ris/csl/crossref/zotero`; `ALLOWED_DOC_NODES` sin `citation`/`bibliography` (`src/domain/validation.ts:58-92`); `docs/plan-options-1-4.md:214-256` sin implementar | Sin gestión bibliográfica ni citas IEEE/APA | Implementar RW-06 (`ACADEMIC_REFERENCE_DESIGN.md`) | OPEN (diseñado) |
| H-07 | Formatos de archivos | `src/domain/validation.ts:164-172` solo imagen (PNG/JPEG/WebP/GIF ≤10 MB) y PDF (≤25 MB); `src/domain/validation.ts:275-280` `isSafeRepoPath` ASCII; `src-tauri/capabilities/default.json` mínimo | No se pueden almacenar `.txt`, `.svg`, `.bib`, `.ris`, `.json`, `.csv`, `.docx`, `.pptx`, `.xlsx`, `.zip` ni usar el explorador | Ampliar el almacén de archivos y validaciones en RW-02/03 con la matriz de `FILE_MANAGEMENT_DESIGN.md` §4 | OPEN (diseñado) |
| H-08 | Working tree | `git status`: 3 modificados + 5 sin trackear (Option 3.1–3.3), `pnpm test` verde incluyéndolos | Riesgo de pérdida del trabajo reciente del editor si se limpia el working tree | RW-01: revisar y commitear (requiere autorización explícita) antes de avanzar | OPEN |

### MEDIUM

| ID | Componente | Evidencia | Impacto | Recomendación | Estado |
| --- | --- | --- | --- | --- | --- |
| H-09 | Editor QoL restante | `docs/plan-options-1-4.md:200-211` (§3.6/3.7); `grep readingMode|sectionNumbering` sin coincidencias; §3.5 clipboard desktop pendiente | Faltan modo lectura, tipografía configurable, numeración y verificación de pegado en Tauri | Completar en RW-01 | OPEN |
| H-10 | Documentación | `README.md:25,27,29` dicen "not implemented" para UI GitHub, exportaciones, wiki links/backlinks y grafo ya implementados; `docs/architecture.md:116` dice Tiptap v2 (es v3.35.3); `odd/tasks/pkms.md` Log termina en L7 y T9 "in progress" | Onboarding y auditorías parten de un estado falso | Actualizar README, ADR-2 y odd/tasks en RW-01 | OPEN |
| H-11 | Calidad / tests | `package.json` sin Playwright/Cypress; sin E2E/a11y/perf/security; sin CI (ADR-9); benchmarks NFR-4 no ejecutables | Regresiones no detectadas; performance sin evidencia | Adoptar `TESTING_STRATEGY.md`; software devDependencies Playwright/axe con aprobación | OPEN (diseñado) |
| H-12 | Backup | `src/data/backup.ts` (`BACKUP_SCHEMA_VERSION = 1`) incluye notebooks/items/docs/assets/templates/settings; no incluye `links`, `syncState`, `conflicts` ni tablas futuras | Restore incompleto de índices y estado de sync | Backup v2 con las tablas nuevas (compatible lectura v1) en RW-02/06/07 | OPEN |
| H-13 | Búsqueda | `src/domain/searchQuery.ts:13` solo `tag:` y `notebook:`; `src/data/searchIndex.ts` no indexa PDFs ni archivos | No se puede buscar dentro de PDFs ni archivos del vault | Índices de archivos/PDF y operadores en RW-04/RW-08 | OPEN |
| H-14 | Plataformas | `src-tauri/tauri.conf.json` `bundle.targets: ["deb"]`; `docs/desktop.md`; web sin FS | Solo Linux desktop tiene app empaquetada; Windows/macOS/móvil sin verificar | Plataforma primaria Linux; RW-11 para el resto (`PLATFORM_COMPATIBILITY.md`) | OPEN |
| H-15 | Seguridad y permisos | `src-tauri/capabilities/default.json`: `core:default`; `src-tauri/src/lib.rs` solo keychain; CSP sin Drive/Crossref | Ampliar el vault ampliará la superficie; faltan tests de seguridad del vault/PDF/imports | Scopes mínimos + validación de paths/symlinks + tests en cada fase (`SECURITY_ARCHITECTURE.md`) | OPEN (diseñado) |
| H-16 | Modelo de sync | `src/domain/types.ts:169-180` (`ConflictRecord` con campos de GitHub), `:30-39` (`NotebookSyncLink` GitHub); `src/sync/tokenStore.ts:18-19` una clave | El modelo está acoplado a GitHub; Drive necesita identidades/estado propios | Extender tipos con `providerId`/`remoteFileId` y keychain por proveedor (ADR-0005/0006) | OPEN (diseñado) |

### LOW

| ID | Componente | Evidencia | Impacto | Recomendación | Estado |
| --- | --- | --- | --- | --- | --- |
| H-17 | Validación de rutas | `src/domain/validation.ts:275-280` `isSafeRepoPath` solo `[A-Za-z0-9._\-/]`; `src/domain/text.ts:33-41` `slugify` pliega diacríticos | Nombres de archivo del vault con unicode/espacios necesitan normalización adicional | Validación por segmento específica del vault (permitir unicode controlado o normalizar), manteniendo `isSafeRepoPath` para repo | OPEN (diseñado) |
| H-18 | Trazabilidad ODD | `odd/tasks/pkms.md:63-67` (T9 in progress, T12/T13 pendientes); Log hasta L7; commit `6debc93` no registrado en Log | Estado ODD no refleja la realidad | Actualizar en RW-01 | OPEN |
| H-19 | Rendimiento | No hay benchmarks; `GRAPH_DEFAULT_MAX_NODES = 800` (`src/domain/graph.ts`); sin mediciones de 1.000/10.000 notas ni 100/1.000 PDFs | Riesgo de degradación al crecer | Implementar benchmarks de `TESTING_STRATEGY.md` §2.7 y publicar resultados reales | OPEN |

### INFO

| ID | Evidencia | Impacto | Recomendación |
| --- | --- | --- | --- |
| H-20 | `pnpm test`: 33 archivos, 360 tests passed; `pnpm typecheck`: exit 0; artefactos `src-tauri/target/release/bundle/deb/my-notes_0.1.0_amd64.deb` y `src-tauri/target/release/my-notes` | Base sólida y funcional | Preservar y ampliar los tests | — |
| H-21 | `package.json`: `next ^16.5.3`, `react ^19.3.1`, `@tiptap/core ^3.35.3`, `dexie ^4.4.7`, `zustand ^5.1.1`, `zod ^4.6.7`, `vitest ^5.1.2`; `Cargo.toml`: `tauri 2`, `keyring 3` | Stack moderno | Mantener lockfile y probar actualizaciones | — |
| H-22 | No hay CI workflows por decisión ADR-9 (`docs/architecture.md:124`); sin telemetría; no hay IA | Por decisión de producto | Verificación local obligatoria por fase | — |

---

## E. Arquitectura recomendada

### E.1 Alternativas de almacenamiento

| Criterio clave | A — Markdown canónico | B — IndexedDB canónico | **C — Híbrido (elegida)** |
| --- | --- | --- | --- |
| Fidelidad con Tiptap | Baja (pierde marcas/attrs) | Alta | **Alta** (JSON canónico) |
| Portabilidad / Obsidian | Alta | Baja | **Alta** (`.md` + JSON + binarios) |
| Complejidad de migración | Muy alta | Nula | **Media** (capa vault aditiva) |
| Recuperación ante fallos | Media/Alta | Baja (webview) | **Alta** (vault durable + backup) |
| Compatibilidad web | Muy baja | Total | **Total con degradación** |
| Integración GitHub / Drive | Rediseñar / buena | Sin cambios / media | **Sin cambios / buena** |
| Riesgo de pérdida de datos | Medio/Alto | Alto | **Bajo/Medio** |

Detalle completo y tabla de 14 criterios: `STORAGE_ARCHITECTURE.md` §3.

### E.2 Decisión principal

- **Notas:** JSON canónico en `.my-notes/docs/<itemId>.json` + proyección `.md` en `notes/**`;
  Dexie como caché/índice operativo reconstruible.
- **Archivos binarios:** canónicos en el sistema de archivos (`assets/`, `files/`), con `fileId`
  estable y `files-index.json` (ADR-0003).
- **Metadatos y anotaciones:** JSON en `.my-notes/` (ADR-0002/0004).
- **Credenciales:** solo keychain del SO (`github_token`, `google_drive_tokens`) o memoria en web
  (ADR-0006).
- **Índices:** Dexie (búsqueda, links, anotaciones, etc.), siempre reconstruibles desde el vault.
- **Sincronización:** `SyncProvider` + `GitHubSyncProvider` (envuelve `syncEngine.ts` actual) +
  `GoogleDriveSyncProvider` + `SyncCoordinator` + `OperationQueue` + `SyncStateRepository`
  (ADR-0005/0007); escritor único por ruta hasta validar doble escritor.
- **PDF:** PDF.js en worker; anotaciones híbridas sidecar+Dexie, no destructivas (ADR-0004).

### E.3 Diagramas

- Arquitectura actual: `CURRENT_STATE_AUDIT.md` §5.
- Arquitectura objetivo: `TARGET_ARCHITECTURE.md` §1.
- Modelo de entidades: `TARGET_ARCHITECTURE.md` §5.
- Flujo de almacenamiento y migración: `STORAGE_ARCHITECTURE.md` §5.2 y §7.
- Flujo OAuth Google: `GOOGLE_DRIVE_INTEGRATION.md` §3.1.
- Flujo sync y conflictos: `SYNC_ARCHITECTURE.md` §4.2–4.4.
- Dependencias entre fases: `DEVELOPMENT_ROADMAP.md`.

---

## F. Decisiones que requieren aprobación del propietario

1. **Aprobar Alternativa C** (ADR-0001 y ADR-0002): JSON de Tiptap canónico para notas, vault
   en disco durable con `.md` + JSON + binarios, Dexie como índice reconstruible.
2. **Commitear el working tree actual** (slash/bubble/tabla de Option 3.1–3.3) como primer paso de
   RW-01. Requiere autorización explícita (no se realizó ningún commit en RW-00).
3. **Ruta y política del vault**: carpeta por defecto (`~/Documents/my-notes-vault` vs app data vs
   selector en primer arranque), si el `.md` lleva frontmatter YAML, y si la escritura es
   inmediata o diferida.
4. **Reparto de sincronización** (ADR-0007): GitHub para notas/versionado; Google Drive para
   documentos/archivos; escritor único por ruta inicialmente.
5. **Google Drive**: scopes iniciales (`drive.file` solo, o `drive.file` + `drive.appdata`),
   nombre de carpeta remota, y aceptar que la web no tiene Drive en RW-07 (ADR-0006).
6. **PDF**: anotaciones en sidecar JSON + Dexie, no destructivas (ADR-0004), sin OCR inicial y sin
   exportar marcas al PDF por defecto (ADR-0004).
7. **Referencias**: implementar formatters propios IEEE/APA 7 en RW-06 vs agregar Citation.js/CSL
   (se recomienda propio primero; CSL-JSON opcional).
8. **Testing**: agregar Playwright y axe como devDependencies en RW-01 (hoy no existen).
9. **Plataforma**: mantener web con funcionalidad degradada (sin vault/Drive) y priorizar Linux
   Tauri hasta RW-11 (ADR-0008).

---

## G. Roadmap definitivo propuesto

Detalle completo (alcance, exclusiones, dependencias, tareas, entregables, criterios, pruebas,
riesgos, rollback, DoD y decisiones pendientes) en `DEVELOPMENT_ROADMAP.md`.

| Fase | Objetivo | Depende de |
| --- | --- | --- |
| RW-00 | Auditoría y diseño arquitectónico | — |
| RW-01 | Estabilización y finalización del editor (commit working tree, 3.5–3.7, docs al día, baseline E2E) | RW-00 |
| RW-02 | Storage Engine y vault local (Alternativa C, migración reversible, reconstrucción, backup v2) | RW-01 |
| RW-03 | Explorador de archivos y carpetas (CRUD, DnD, watcher, trash, externo, metadatos, seguridad) | RW-02 |
| RW-04 | Visor PDF (PDF-01/02 con PDF.js) | RW-02 (parcialmente paralelo) |
| RW-05 | Anotaciones científicas (PDF-03/04, sidecar, notas vinculadas, export) | RW-03, RW-04 |
| RW-06 | Gestión bibliográfica (referencias, BibTeX/RIS, Crossref, IEEE/APA 7, citas/bibliografía) | RW-03/RW-05 (núcleo paralelo) |
| RW-07 | Google Drive Sync + abstracción de proveedores y coexistencia con GitHub | RW-02, RW-03, RW-05/06 |
| RW-08 | Búsqueda documental avanzada (texto PDF, archivos, operadores, pestañas/quick switcher) | RW-04/05/06/07 |
| RW-09 | Aprendizaje activo (flashcards/SRS) — futuro | RW-08 |
| RW-10 | Asistente de investigación con IA (opt-in) — futuro | RW-08 |
| RW-11 | Distribución multiplataforma | RW-07..RW-10 |

---

## H. Verificaciones ejecutadas

| Comando | Resultado real |
| --- | --- |
| `git branch --show-current` | `main` |
| `git rev-parse HEAD` | `6debc93b9ceffb331401051632867e7ef77cfd71` |
| `git status --short` (inicial y final) | 3 modificados + 5 sin trackear (preexistentes), más `docs/research-workspace/**` nuevo al final |
| `git log --oneline -20` | HEAD `6debc93`, historia de sprints previos |
| `pnpm typecheck` `(`tsc --noEmit`)` | exit 0, sin errores |
| `pnpm test` (`vitest run`) | exit 0 — `Test Files 33 passed (33)`, `Tests 360 passed (360)`, duration 4.14 s |
| `grep` de capacidades ausentes (pdfjs, googleapis/pkce, bibtex/ris/csl/crossref, plugin-fs/watch, flashcards, ai/embeddings) | Sin coincidencias relevantes en `src/`/`package.json` (solo falsos positivos de `notify` de UI) |
| `cat` de `src-tauri/tauri.conf.json`, `Cargo.toml`, `capabilities/default.json`, `src-tauri/src/*.rs` | Solo `core:default` y comandos `keychain_set/get/delete`; bundle `deb`; CSP solo GitHub |
| Lectura de `package.json`, `next.config.ts`, `tsconfig.json`, `vitest.config.mts`, `docs/*.md`, `odd/tasks/pkms.md` | Evidencia usada en este informe |
| `find src -name '*.test.*'` + conteo | 33 archivos de test, 360 casos (detalle en `CURRENT_STATE_AUDIT.md` §2.1) |

**Limitaciones:**
- No se ejecutó la app interactivamente ni `pnpm build` ni el binario Tauri; las verificaciones de
  UI y runtime Tauri quedan como NOT VERIFIED en esta fase.
- No se hicieron llamadas reales a GitHub, Google Drive ni Crossref (por restricciones de la fase).
- La auditoría se realizó de forma inline; el subagente explorador configurado falló por límite de
  cuota del proveedor (402) y se reportó como no disponible, por lo que se inspeccionó el
  repositorio directamente con comandos de solo lectura.
- No se instalaron dependencias ni se modificó `pnpm-lock.yaml`.

---

## I. Próximo paso

**RW-01 — Estabilización y finalización del editor.**

Precondiciones: aprobación del propietario sobre las decisiones 2, 3 y 8 de §F (autorización para
commitear el working tree actual, política inicial del vault si se quiere empezar a preparar, y
agregar Playwright/axe si se desea). Con esa autorización, RW-01 debe cerrar Option 3.5–3.7,
actualizar documentación/ODD y dejar la suite actual y los nuevos tests verdes antes de tocar la
persistencia en RW-02.

---

## J. Estado de RW-00.0

**PASS**

Justificación con evidencia:
- Se completó la auditoría de solo lectura del repositorio: rama, HEAD, working tree, dependencias,
  configuración Tauri, esquema Dexie, extensiones Tiptap, serialización Markdown, modelo
  ProseMirror, sync GitHub, adjuntos, importadores/exportadores, tests y documentación
  (secciones B, C, D).
- Se identificó la arquitectura actual y se propuso la arquitectura objetivo con los 10 módulos
  requeridos (7.1–7.10) en `TARGET_ARCHITECTURE.md`.
- Se compararon explícitamente las tres alternativas de almacenamiento en
  `STORAGE_ARCHITECTURE.md` §2–3, incluyendo el análisis de pérdida Markdown/Tiptap (§4), la
  propuesta recomendada (C) con migración reversible, backups, validación y rollback (§7).
- Se diseñaron el explorador de archivos, el visor/anotador PDF, la gestión bibliográfica, la
  integración Google Drive, la coexistencia con GitHub, la compatibilidad web/desktop, el threat
  model, la estrategia de pruebas, el roadmap y el registro de riesgos.
- Se crearon los 16 documentos solicitados y los 8 ADRs con estado **PROPOSED** bajo
  `docs/research-workspace/`.
- No se modificó código de producción, no se descartaron los cambios preexistentes del
  propietario, no se hicieron commits ni push, no se instalaron dependencias ni se realizaron
  conexiones reales.
- `pnpm typecheck` (exit 0) y `pnpm test` (33 archivos, 360 tests passed) se ejecutaron sobre el
  working tree con los cambios preexistentes preservados.

La fase se detiene aquí; no se inicia RW-01 ni ninguna implementación sin autorización explícita
del propietario.
