# Gap Analysis — de `my-notes` a Research Workspace

Cada brecha tiene identificador estable, estado actual con evidencia, objetivo, impacto y la fase
del roadmap que la resuelve (`DEVELOPMENT_ROADMAP.md`). Severidades: **CRITICAL**, **HIGH**,
**MEDIUM**, **LOW**, **INFO**.

## 1. Respuestas directas a las preguntas de RW-00.0

| # | Pregunta | Respuesta corta |
| --- | --- | --- |
| 1 | ¿Cuál es el estado real del proyecto? | PKMS local-first funcional y testeado (33 archivos de test, 360 tests verdes, typecheck 0 errores) con editor Tiptap v3, búsqueda, wiki links, grafo, export/import, backup y sync GitHub completo. Sin vault en disco, sin PDF viewer, sin referencias, sin Drive, sin tests E2E. Ver `CURRENT_STATE_AUDIT.md`. |
| 2 | ¿Qué componentes deben preservarse? | `src/domain/*` (modelo, validación, layout, markdown, import/export, grafo), `src/data/*` (Dexie v1/v2, repositorio, backup, links, search), `src/editor/*` (extensiones y nodos), `src/sync/*` (motor GitHub, auth device flow, token store), `src/state/*`, `src/ui/*`, `src-tauri/*` (shell + keychain). No se reescribe ninguno: se envuelven con adaptadores. |
| 3 | ¿Qué deuda técnica debe resolverse? | DT-01..DT-08 de `CURRENT_STATE_AUDIT.md` §7: persistencia solo en IndexedDB, acoplamiento de sync a GitHub, formatos de adjuntos limitados, Markdown lossy, docs desactualizados, cambios sin commitear, falta de E2E/perf/seguridad, límites de rutas. |
| 4 | ¿Cómo incorporar un vault de archivos reales? | Alternativa C (híbrida) documentada en `STORAGE_ARCHITECTURE.md` + ADR-0002: sistema de archivos canónico para binarios y materialización de notas (`.md` + JSON canónico sidecar), IndexedDB como store operativo/índice reconstruible. Migración reversible con backup, validación y rollback. |
| 5 | ¿Cómo incorporar un explorador de archivos? | `FILE_MANAGEMENT_DESIGN.md`: `VaultFileSystem` sobre `@tauri-apps/plugin-fs` + `dialog` + `opener`, scopes acotados, watcher con `watchImmediate`, operaciones atómicas, papelera recuperable, matriz de formatos. |
| 6 | ¿Cómo integrar un visor y anotador PDF? | `PDF_ENGINE_DESIGN.md`: PDF.js con worker, PDF-01..PDF-04 incrementales, anotaciones no destructivas en sidecar JSON + tabla Dexie, anclaje por identidad de documento y hash, integración con notas y búsqueda. |
| 7 | ¿Cómo incorporar referencias bibliográficas? | `ACADEMIC_REFERENCE_DESIGN.md`: `references` (Dexie v3), BibTeX/RIS import/export, DOI vía Crossref, CSL/IEEE/APA 7, nodos `citation`/`bibliography`, asociación con PDF y notas, UI y plantillas académicas. |
| 8 | ¿Cómo sincronizar documentos con Google Drive? | `GOOGLE_DRIVE_INTEGRATION.md`: OAuth 2.0 Authorization Code + PKCE con loopback en navegador del sistema, scopes mínimos (`drive.file` / `drive.appdata`), Google Picker para selección, `changes.list` con `startPageToken`, uploads resumibles, cola idempotente, backoff, conflictos con recuperación. |
| 9 | ¿Cómo preservar la integración existente con GitHub? | `SYNC_ARCHITECTURE.md` + ADR-0007: envolver `syncEngine.ts` en `GitHubSyncProvider`; mantener la lógica de GitHub intacta y sus 28+ tests; `SyncCoordinator` autoriza un solo escritor por ruta hasta tener coordinación verificada; GitHub queda como proveedor de versionado de notas y Drive como proveedor documental. |
| 10 | ¿Cómo evitar pérdida de datos y regresiones? | Estrategia en `STORAGE_ARCHITECTURE.md` §7 y `TESTING_STRATEGY.md`: backups previos, esquemas versionados, migraciones con rollback, validación de integridad (hash SHA-256 por archivo), journals de operaciones, tombstones, conflictos que nunca descartan versiones, tests de regresión por cada capacidad existente y ejecución obligatoria de `pnpm typecheck`, `pnpm test` y `pnpm build`. |
| 11 | ¿Qué secuencia minimiza el riesgo arquitectónico? | `DEVELOPMENT_ROADMAP.md`: RW-01 (cerrar editor + commitear working tree + docs) → RW-02 (storage/vault) → RW-03 (explorador) → RW-04/05 (PDF y anotaciones) → RW-06 (referencias) → RW-07 (Drive con abstracción de providers) → RW-08..RW-11. |

## 2. Matriz de brechas

| ID | Brecha | Severidad | Estado actual | Objetivo | Impacto | Fase |
| --- | --- | --- | --- | --- | --- | --- |
| GAP-01 | Vault de archivos reales en disco | CRITICAL | Inexistente: solo IndexedDB (`src/data/db.ts`) | Carpeta vault con notas `.md` + JSON canónico, adjuntos y manifiesto | Portabilidad, recuperación, interop Obsidian, base para Drive | RW-02 |
| GAP-02 | Explorador de archivos y carpetas | HIGH | Inexistente; sin permisos FS en Tauri (`src-tauri/capabilities/default.json`) | Explorador integrado con CRUD, import/export, DnD, watcher, trash, restaurar, abrir con app externa | Acceso real a documentos del usuario | RW-03 |
| GAP-03 | Visor PDF integrado | HIGH | Solo nodo `fileAttachment`; sin dependencia PDF.js | Visor con render, navegación, zoom, rotación, miniaturas, índice, última página | Lectura científica integrada | RW-04 |
| GAP-04 | Anotaciones PDF | HIGH | Inexistente | Resaltado, subrayado, comentarios, notas vinculadas, exportación, anclaje estable | Investigación: subrayar y comentar papers | RW-05 |
| GAP-05 | Gestión de referencias y citas | HIGH | Inexistente (Option 4 sin implementar) | Referencias, BibTeX/RIS, DOI, IEEE/APA 7, citas y bibliografía, PDF asociado | Escritura académica | RW-06 |
| GAP-06 | Google Drive Sync | HIGH | Inexistente; sin OAuth Google ni CSP de Google | OAuth PKCE, selección de carpeta, subida/descarga, changes API, conflictos, cola | Sincronización documental y respaldo en carpeta propia | RW-07 |
| GAP-07 | Abstracción de proveedores de sync y coexistencia | HIGH | GitHub acoplado directamente en `src/sync/syncEngine.ts` | `SyncProvider`, `GitHubSyncProvider`, `GoogleDriveSyncProvider`, `SyncCoordinator`, `OperationQueue`, `SyncStateRepository`, `ConflictResolver` | Evitar doble escritor y pérdida de datos | RW-07 |
| GAP-08 | Cierre del editor (Option 3.1–3.7) | MEDIUM | 3.1–3.4 implementados (3.1–3.3 sin commitear); 3.5–3.7 pendientes | Commitear, verificar clipboard desktop, modo lectura, tipografía, numeración | Calidad diaria de escritura | RW-01 |
| GAP-09 | Enlaces y conocimiento avanzados de Obsidian | MEDIUM | Wiki links, backlinks y grafo presentes; sin embeds/transclusiones, aliases, `[[nota#encabezado]]`, block refs, propiedades/frontmatter, quick switcher, daily notes, canvas, reemplazo global | Agregar enlaces de encabezado/bloque, embeds, aliases/frontmatter y command palette | Paridad de PKMS | RW-01 / RW-08 |
| GAP-10 | Búsqueda documental de PDF y operadores | MEDIUM | Búsqueda de notas con `tag:`/`notebook:`; sin texto de PDF, sin regex/operadores avanzados | Indexar texto de PDF, filtros por tipo/carpeta/fecha, búsqueda en referencias | Búsqueda integral | RW-04 / RW-08 |
| GAP-11 | Aprendizaje activo (flashcards/SRS) | MEDIUM | Inexistente | Entidad tarjeta ligada a notas, algoritmo de repetición, revisión diaria | Estudio | RW-09 |
| GAP-12 | Asistente IA / búsqueda semántica | MEDIUM | Inexistente (no obligatorio) | Proveedor configurable, consentimiento por notebook, resumen/traducción/chat con documentos | Productividad investigativa futura | RW-10 |
| GAP-13 | Distribución multiplataforma | MEDIUM | Solo Linux `.deb` y binario; sin Windows/macOS/móvil | Evaluar bundles Windows/macOS y PWA; móvil futuro | Alcance de usuarios | RW-11 |
| GAP-14 | Testing E2E, accesibilidad, performance, seguridad | MEDIUM | 360 tests unit/integración; sin E2E/a11y/perf/security suites | Estrategia de `TESTING_STRATEGY.md` con escenarios de falla | Evitar regresiones y pérdida de datos | Transversal |
| GAP-15 | Documentación desactualizada | LOW | `README.md:25-29`, `docs/architecture.md:116`, `odd/tasks/pkms.md:63-77` no reflejan lo implementado | Actualizar docs y estado ODD en RW-01 | Onboarding y auditorías | RW-01 |
| GAP-16 | Formato de adjuntos limitado | MEDIUM | Solo PNG/JPEG/WebP/GIF ≤ 10 MB y PDF ≤ 25 MB (`src/domain/validation.ts:164-172`) | Soporte de archivos del vault (`.md`, `.pdf`, `.txt`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`, `.bib`, `.ris`, `.json`, `.csv`, `.docx`, `.pptx`, `.xlsx`, `.zip`) con validación por tipo | Explorador de archivos y material académico | RW-02 / RW-03 |
| GAP-17 | Cambios sin commitear | MEDIUM | 3 modificados + 5 sin trackear con tests verdes | Revisión y commit en una unidad de trabajo (decisión del propietario) | Riesgo de pérdida | RW-01 |
| GAP-18 | Gestión de credenciales multi-proveedor | MEDIUM | `TokenStore` único con clave `github_token` (`src/sync/tokenStore.ts:18-19`) | Almacén por proveedor (`github_token`, `google_drive_tokens`) solo en keychain; memoria en web | Seguridad de credenciales | RW-07 |

## 3. Brechas de capacidades por módulo objetivo

| Módulo objetivo | Existe | Falta |
| --- | --- | --- |
| 7.1 Application Shell | 3 paneles, colapso/redimensión, foco, tema, diálogos, command palette básico (`SearchDialog.tsx` con comandos de tema y foco), compacto | Pestañas múltiples, workspaces, preferencias completas, comandos extensibles, integración SO (abrir archivo, single-instance, bandeja/archivos recientes) |
| 7.2 Knowledge Management | Jerarquía, editor, wiki links, backlinks, grafo, tags, plantillas, metadatos básicos | Propiedades/frontmatter, embeds/transclusiones, aliases, links a encabezado/bloque, quick switcher, daily notes, numeración de secciones, modo lectura |
| 7.3 Document Management | Adjuntos image/PDF, import/export Markdown/HTML/DOCX/PDF/ZIP, backup JSON | Sistema de archivos real, explorador, watcher, trash de archivos, metadatos de archivos, apertura externa, revelar en SO, tipos de archivo ampliados |
| 7.4 PDF Research Engine | Solo adjunto PDF | Todo el visor, render, anotaciones, marcadores, extracción/indexación, OCR opcional |
| 7.5 Academic Reference Manager | Nada | Todas las entidades y flujos (BibTeX, RIS, DOI, CSL, IEEE, APA 7, citas, bibliografía, asociación PDF/nota) |
| 7.6 Storage Engine | Dexie v1/v2, backup/restore, assets content-addressed, layout de repo | Vault en disco, manifiesto, reconciliación, integridad con hashes, reconstrucción desde vault, anotaciones, referencias, journal de sync |
| 7.7 Synchronization Engine | GitHub (push/pull/conflictos/historial/restore/auto-sync) | Abstracción de proveedores, Google Drive, coordinación, tombstones, journal único |
| 7.8 Search Engine | Notas (título/contenido/tags), filtros `tag:`/`notebook:` | Búsqueda en archivos/metadatos/PDF, operadores/regex, filtros por tipo/fecha, búsqueda semántica futura |
| 7.9 Learning Engine | Nada | Todo (futuro) |
| 7.10 AI Research Engine | Nada | Todo (futuro, opt-in) |

## 4. Brechas de calidad y evidencia

| Área | Evidencia actual | Brecha |
| --- | --- | --- |
| Pruebas | 33 archivos, 360 tests unit/integración; `pnpm typecheck` exit 0 | Sin E2E (Playwright/Cypress), sin a11y automatizada, sin pruebas de performance (1.000 notas, 100/1.000 PDFs), sin pruebas de seguridad (path traversal, symlinks, tokens) |
| Migraciones | v1→v2 con test (`src/data/migration.test.ts`) | Faltan tests de migraciones futuras (v2→v3 references, v3→v4 annotations, v4→v5 sync journal) con fixture de la versión anterior |
| Backup | `backup.ts` con Zod, 3 tests | No incluye `links`, `syncState`, `conflicts` ni nuevas tablas; debe versionarse y cubrir el vault |
| Observabilidad | Toasts de UI; `syncEngine` devuelve `SyncReport` | Sin log estructurado de operaciones de sync/vault ni diagnóstico exportable |
| Seguridad | Validación Zod, allow-list de nodos, magic bytes, CSP, tokens solo keychain (desktop) | Sin threat model formal para PDFs/archivos del vault; CSP no incluye Drive/Crossref; permisos Tauri a ampliar con scopes; sin auditoría de dependencias automatizada |
| Rendimiento | Sin métricas ejecutadas | NFR-4 (1.000 páginas < 200 ms) sin benchmark; PDFs de 100 MB sin diseño de memoria aún |
