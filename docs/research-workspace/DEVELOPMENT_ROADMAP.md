# Development Roadmap — Research Workspace (RW-00 → RW-11)

**Estado:** PROPUESTA (RW-00.0).
Aprobación requerida del propietario antes de RW-01.
Actividades transversales en todas las fases: seguridad, testing, documentación y rendimiento.

## Dependencias entre fases

```mermaid
flowchart LR
  RW00["RW-00 Auditoría y diseño"] --> RW01["RW-01 Estabilización y finalización del editor"]
  RW01 --> RW02["RW-02 Storage Engine y vault local"]
  RW02 --> RW03["RW-03 Explorador de archivos y carpetas"]
  RW02 --> RW04["RW-04 Visor PDF"]
  RW04 --> RW05["RW-05 Annotaciones científicas"]
  RW03 --> RW05
  RW03 --> RW06["RW-06 Gestión bibliográfica"]
  RW05 --> RW06
  RW02 --> RW07["RW-07 Google Drive Sync"]
  RW06 --> RW07
  RW03 --> RW07
  RW04 --> RW08["RW-08 Búsqueda documental avanzada"]
  RW05 --> RW08
  RW06 --> RW08
  RW07 --> RW08
  RW08 --> RW09["RW-09 Aprendizaje activo (futuro)"]
  RW08 --> RW10["RW-10 Asistente de investigación con IA (futuro)"]
  RW07 --> RW11["RW-11 Distribución multiplataforma"]
  RW09 --> RW11
  RW10 --> RW11
```
Nota: RW-04 puede avanzar en paralelo con RW-03 en parte (el visor puede abrir un PDF del vault por ruta), pero la experiencia integrada depende de RW-03. RW-06 puede comenzar con referencias sin PDF (RW-06 depende funcionalmente de RW-03/RW-05 para asociar PDFs, puede iniciarse con el store/parsers antes).
## RW-00 — Auditoría y diseño arquitectónico (esta fase)
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Auditar el estado real del proyecto y diseñar la evolución arquitectónica hacia el Research Workspace sin modificar código de producción. |
| **Alcance** | Solo lectura del repo; creación de `docs/research-workspace/**` (16 documentos + 8 ADRs). |
| **Exclusiones** | Toda implementación; commits; push; instalación de dependencias; llamadas reales a Google Drive; migraciones. |
| **Dependencias** | Ninguna. |
| **Tareas/Subtareas** | Auditoría de repo, stack, tests, working tree, docs; análisis de alternativas de vault; diseño de módulos 7.1–7.10; diseño de PDF, Drive, referencias, coexistencia GitHub; threat model; roadmap; ADRs. |
| **Entregables** | `docs/research-workspace/*.md` y `adr/ADR-0001..0008*.md`. |
| **Criterios de aceptación** | Todos los documentos creados sin sobrescribir archivos; evidencia con rutas y líneas; working tree preservado; sin commits/push; informe final en español. |
| **Pruebas** | `pnpm typecheck` y `pnpm test` ejecutados (resultado en `RW_00_REPORT.md`); `git status` antes/después. |
| **Riesgos** | Que la decisión del vault no cubra fidelidad u Obsidian; mitigado comparando A/B/C explícitamente y recomendando C. |
| **Rollback** | Eliminar la carpeta nueva `docs/research-workspace/` (no se tocó nada más). |
| **DoD** | Docs completos, sin código modificado, reporte final con estado PASS/PARTIAL/FAIL/BLOCKED. |
| **Decisiones pendientes** | Aprobación de alternativas y ADRs (ver `RW_00_REPORT.md` §F). |

## RW-01 — Estabilización y finalización del editor
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Cerrar la deuda inmediata del editor y dejar el repo consistente y testeado antes de tocar la persistencia. |
| **Alcance** | · Revisar, testear y commitear el working tree actual (slash menu 3.1, bubble menu 3.2, barra de tablas 3.3, `blockActions.ts`, tests) — autorización del propietario requerida.<br/>· Verificar en el binario Tauri Linux el pegado de imágenes del portapapeles y, si WebKitGTK no lo expone, implementar fallback (3.5).<br/>· Implementar modo lectura/presentación + tipografía configurable (`editorFontFamily`, `editorFontSize`, `editorLineHeight`) y numeración de secciones (`sectionNumbering`) (3.6, 3.7).<br/>· Actualizar documentación desactualizada (`README.md:25-29`, `docs/architecture.md:116` ADR-2, `odd/tasks/pkms.md` Log/Tasks).<br/>· Agregar baseline de E2E Playwright y axe si se aprueba la dependencia. |
| **Exclusiones** | Vault, archivos, PDF, referencias, Drive (fases siguientes). |
| **Dependencias** | RW-00 aprobado. Decisión sobre commitear el working tree. |
| **Tareas** | R1-01 Revisar y commitear Option 3.1–3.4 en una unidad de trabajo (≤400 líneas authored).<br/>R1-02 Test de clipboard en Tauri + fallback si hace falta.<br/>R1-03 Settings de tipografía + modo lectura (Ctrl+Shift+R) + fullscreen.<br/>R1-04 Numeración de secciones opcional vía CSS counters.<br/>R1-05 Actualizar docs/ODD/logs.<br/>R1-06 Baseline E2E (opcional según aprobación de devDependency). |
| **Entregables** | Commits en `main` (o rama de trabajo) con tests verdes; docs actualizados; checklist manual de clipboard. |
| **Criterios de aceptación** | · Los 360+ tests existentes verdes + tests nuevos de 3.5–3.7.<br/>· `pnpm typecheck`, `pnpm test`, `pnpm build` exit 0.<br/>· `pnpm desktop:build` exit 0 si cambia el frontend.<br/>· README y odd/tasks reflejan el estado real. |
| **Pruebas** | Unitarias de settings y aplicación de CSS vars; E2E de modo lectura si se agrega Playwright; prueba manual de clipboard en ventana Tauri. |
| **Riesgos** | Commitear trabajo existente del propietario sin su revisión → mitigación: no commitear hasta autorización explícita; diff acotado (3 archivos modificados + 5 nuevos). |
| **Rollback** | Revertir el commit del editor; no hay migraciones de datos. |
| **DoD** | Editor completo según Option 3, docs al día, suite verde. |
| **Decisiones pendientes** | ¿Commitear el working tree tal cual o revisar cambios? ¿Agregar Playwright como devDependency? |
## RW-02 — Storage Engine y vault local
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Incorporar un vault real en disco con arquitectura híbrida (Alternativa C), migración reversible y reconstrucción desde el vault. |
| **Alcance** | · `PlatformAdapter` + `TauriVaultFileSystem` (plugin-fs) + `MemoryVaultFileSystem` para tests.<br/>· Layout `.my-notes/{manifest.json,notebooks/*.json,docs/*.json,annotations/,files-index.json,trash/}`, `notes/**/*.md`, `assets/**`, `files/**`.<br/>· `VaultWriter` con escritura atómica + SHA-256 + manifiesto; debounce y flush al cambiar de nota.<br/>· Migración desde IndexedDB → vault con backup previo, validación y rollback.<br/>· Reconstrucción desde vault → Dexie (comando explícito).<br/>· BackupArchive v2 incluyendo links/syncState/conflicts/references/annotations/files.<br/>· `files` table (índice) y soporte de tipos de archivo ampliados en el almacén. |
| **Exclusiones** | Explorador completo (RW-03), PDF viewer (RW-04), Drive/GitHub sync sobre el vault (RW-07). |
| **Dependencias** | RW-01; decisión sobre alternativa C y ruta del vault. |
| **Tareas** | R2-01 Contratos `PlatformAdapter`/`VaultFileSystem` + tests puros de path/nombre.<br/>R2-02 Implementación Tauri y capabilities scoped (fs/dialog/opener).<br/>R2-03 Layout de vault + manifiesto de integridad + materializador (reutiliza `buildNotebookFiles`/`renderMarkdown`).<br/>R2-04 Watcher básico con anti-loop por hash.<br/>R2-05 Migración Dexie→vault reversible + reporte.<br/>R2-06 Reconstrucción vault→Dexie idempotente.<br/>R2-07 Backup v2 + tests de migración/backup.<br/>R2-08 Ampliar validación de tipos de archivo (tabla de archivos). |
| **Entregables** | Código + tests + ADR-0001/0002/0003 implementados; migración documentada; reporte de migración. |
| **Criterios de aceptación** | · Tras borrar IndexedDB, la app reconstruye notebooks/items/docs/assets desde el vault y todos los tests existentes siguen verdes.<br/>· Escritura atómica: matar la app a mitad de escritura no corrompe el archivo previo.<br/>· No se pierde ningún dato v1/v2 (conteos y hashes coinciden).<br/>· Web build sigue funcionando sin FS (progressive enhancement).<br/>· Test de path traversal/symlink verde. |
| **Pruebas** | Unit de paths/manifiesto/atomicidad; integración con FS en memoria; manual en Tauri Linux; migración de DB v1/v2 a vault; reconstrucción. |
| **Riesgos** | Corrupción durante migración → mitigación: copia previa, nunca modificar Dexie en la primera pasada, validación por archivo.<br/>Cambios de Tauri plugin-fs/capabilities.<br/>Web que se rompa por imports nativos → import dinámico + tests web. |
| **Rollback** | Desactivar setting `vault.enabled` → se sigue usando IndexedDB intacto; borrar carpeta nueva del vault si no hubo ediciones externas. |
| **DoD** | Vault operativo con tests verdes y migración reversible documentada; documentación de uso actualizada. |
| **Decisiones pendientes** | Ruta por defecto; si `.md` incluye frontmatter; si la escritura es inmediata o diferida; política de conflictos externos de `.md`. |

## RW-03 — Explorador de archivos y carpetas
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Dar al usuario un explorador completo del vault (carpetas, notas, documentos, DnD, watcher, trash, apertura externa) integrado al panel izquierdo. |
| **Alcance** | Todo lo de `FILE_MANAGEMENT_DESIGN.md` §5: crear/renombrar/mover/copiar/eliminar/restaurar archivos y carpetas, importar archivos/carpetas, DnD, abrir en pestaña, abrir externo, revelar en SO, metadatos, búsqueda de archivos, watcher con reconciliación y conflicto si `.md` cambia externamente, wikilink a archivos. |
| **Exclusiones** | Visor PDF/anotaciones (RW-04/05), referencias (RW-06), Drive (RW-07). |
| **Dependencias** | RW-02. |
| **Tareas** | R3-01 Tabla `files` + repositorio.<br/>R3-02 UI pestaña Files con árbol, acciones y menús.<br/>R3-03 Importación individual/carpeta + DnD.<br/>R3-04 Trash/restore del explorador.<br/>R3-05 Watcher → eventos de cambio, reconciliación de índice, prompt de conflicto para `.md` editan.<br/>R3-06 Abrir en pestaña + metadatos en Inspector.<br/>R3-07 Vinculación por wikilink y apertura de `.pdf` como placeholder hasta RW-04.<br/>R3-08 Tests de seguridad (traversal/symlink/colisiones). |
| **Entregables** | Explorador funcional en desktop Linux + degradación web clara; tests; documentación de uso. |
| **Criterios de aceptación** | · Todas las operaciones de §5 funcionan sin pérdida de datos.<br/>· Crear/mover/renombrar/borrar/restaurar conserva `fileId` y vínculos.<br/>· Cambio externo detectado y reconciliado.<br/>· Errores de permiso/archivo grande/colisión se muestran y no corrompen.<br/>· Tests verdes, typecheck 0, build web y desktop OK. |
| **Pruebas** | FS en memoria (CRUD/locks/trash/watcher), manual Tauri, seguridad de paths, regresión de import/export Markdown. |
| **Riesgos** | Watcher con eventos duplicados/loops → hash anti-eco + serialización.<br/>Pérdida de archivos por borrado directo → trash obligatorio + confirmación.<br/>Permisos de Tauri demasiado amplios → scopes. |
| **Rollback** | Desactivar el explorador/feature flag; los archivos del vault siguen existiendo y la librería actual sigue operativa. |
| **DoD** | Explorador usable, seguro y testeado; documentación y help text actualizados. |
| **Decisiones pendientes** | Extensiones iniciales a mostrar; tamaño máximo de archivo; si se habilita File System Access API en web. |

## RW-04 — Visor PDF integrado (PDF-01 y PDF-02)
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Leer PDFs del vault dentro de la app con PDF.js, navegación, zoom, miniaturas, outline, última página y búsqueda/selección de texto básica. |
| **Alcance** | `PDF_ENGINE_DESIGN.md` §4 PDF-01 y PDF-02 (búsqueda, selección, copia, modo lectura, split con notas, links a página). |
| **Exclusiones** | Anotaciones (RW-05), extracción/indexación masiva y OCR (RW-08/RW-04+). |
| **Dependencias** | RW-02/RW-03 (acceso a archivos); puede desarrollarse con fixture local antes de RW-03 completo. |
| **Tareas** | R4-01 Agregar `pdfjs-dist` + worker local + CSP.<br/>R4-02 Carga de documento (bytes, validación, errores) y estado de lectura.<br/>R4-03 Render virtualizado, zoom, rotación, fullscreen.<br/>R4-04 Navegación, miniaturas y outline.<br/>R4-05 Búsqueda y capa de texto/selección/copia.<br/>R4-06 Split con nota y links a página (`my-notes://file/<id>?page=N`).<br/>R4-07 Tests unit/integración con PDFs fixture + benchmark 100 MB/500 páginas. |
| **Entregables** | Visor PDF funcional embebido en pestaña/panel; tests; mediciones de performance reales. |
| **Criterios de aceptación** | · Abre PDF local, navega, zoom, rotación, fullscreen, miniaturas, outline, última página.<br/>· Búsqueda y copia de texto funcionan.<br/>· PDF malformado no rompe la app.<br/>· UI no bloqueada durante render.<br/>· Docs y tests verdes. |
| **Pruebas** | PDF.js fixtures (texto, multipágina, outline, sin texto, truncado), E2E/manual, benchmark. |
| **Riesgos** | Memoria/canvas en WebKitGTK; PDFs gigantes; CSP de worker.<br/>Mitigación: render diferido, LRU, límites, pruebas tempranas. |
| **Rollback** | Quitar la pestaña/feature flag; el adjunto PDF existente sigue funcionando como hasta hoy. |
| **DoD** | Visualización y lectura PDF estable, testeada y documentada. |
| **Decisiones pendientes** | Límite de tamaño;<br/>OCR<br/>sí/no en<br/>esta<br/>fase.<br/>si se indexa texto de PDF ya en RW-04 o en RW-08. |

## RW-05 — Anotaciones científicas (PDF-03 y PDF-04)
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Resaltar, subrayar y comentar PDFs de forma no destructiva, con notas vinculadas y exportación. |
| **Alcance** | `PDF_ENGINE_DESIGN.md` §4 PDF-03 + extracción de texto para indexación (PDF-04 sin OCR opcional). Sidecar JSON + tabla Dexie; identidad por `fileId`/`pdfSha256`; reanclaje al reemplazar PDF; exportación Markdown/JSON; integración con notas (crear nota desde cita, vincular). |
| **Exclusiones** | OCR, modificación del PDF original, integración IA. |
| **Dependencias** | RW-04 (visor), RW-03 (fileId). |
| **Tareas** | R5-01 Modelo puro de anotaciones + anclas + tests.<br/>R5-02 `PdfAnnotationStore` sidecar + Dexie v4 + migración.<br/>R5-03 Capa de UI de selección/resaltado/subrayado/comentario/colores.<br/>R5-04 Panel de anotaciones y navegación.<br/>R5-05 Crear nota desde selección + vínculo bidireccional.<br/>R5-06 Exportar anotaciones Markdown/JSON.<br/>R5-07 Reanclaje y marcas `stale` tras cambio de PDF.<br/>R5-08 Extracción de texto e índice de búsqueda básico. |
| **Entregables** | Anotaciones persistentes y portables; tests; documentación. |
| **Criterios de aceptación** | · Renombrar/mover PDF no pierde anotaciones.<br/>· Reemplazar PDF conserva anotaciones y marca `stale` las no ancladas.<br/>· No se modifica el PDF original (hash invariante verificado en test).<br/>· Tests verdes y migración v3→v4. |
| **Pruebas** | Unit de anclas/export; integración sidecar+Dexie; round-trip de renombre/movimiento; test de hash del PDF original; performance de memoria. |
| **Riesgos** | Coordenadas dependientes de zoom/DPR → almacenar normalizadas y testear distintos zoom.<br/>Pérdida de sidecar en sync → plataforma de sync coordina ambos archivos. |
| **Rollback** | Desactivar UI de anotaciones; los sidecars quedan en el vault y no afectan el PDF. |
| **DoD** | Anotación no destructiva completa, testeada, exportable. |
| **Decisiones pendientes** | Colores/atajos por defecto; si se exportan anotaciones estándar al PDF; si se ofrece OCR. |

## RW-06 — Gestión bibliográfica
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Incorporar referencias bibliográficas, BibTeX/RIS, DOI/Crossref, citas IEEE/APA 7 y bibliografía en el editor. |
| **Alcance** | Todo `ACADEMIC_REFERENCE_DESIGN.md`: Dexie v3 `references`, parsers/exportadores BibTeX y RIS, Crossref, formatters IEEE/APA 7, nodos `citation`/`bibliography`, ReferencesDialog, asociación con PDFs y notas, estado de lectura, plantillas académicas, proyección Markdown. |
| **Exclusiones** | CSL completo/citeproc si no se decide en esta fase; IA; búsqueda semántica. |
| **Dependencias** | RW-03 (archivos), RW-05 (opcional, para PDFs asociados y metadatos). Puede avanzar el núcleo de referencias en paralelo. |
| **Tareas** | R6-01 `references` tabla v3 + migración + repo.<br/>R6-02 Parser/exportador BibTeX.<br/>R6-03 Parser/exportador RIS.<br/>R6-04 Cliente Crossref (fetch inyectado, tests).<br/>R6-05 Formatters IEEE/APA 7 + tests snapshots.<br/>R6-06 Nodos `citation`/`bibliography` en editor + allow-list + markdown/renderHtml/exportDocx.<br/>R6-07 ReferencesDialog (listar, crear por DOI, importar/exportar, editar, eliminar, asociar PDF/notas).<br/>R6-08 Plantillas académicas.<br/>R6-09 Backup v2 incluye referencias. |
| **Entregables** | Módulo de referencias completo con UI, tests y documentación. |
| **Criterios de aceptación** | · Import/export BibTeX y RIS round-trip; DOI lookup mapea campos correctamente; citas IEEE/APA y bibliografía correctas y testeadas.<br/>· PDFs y notas asociados sin duplicar metadata.<br/>· Migración v2→v3 conserva datos.<br/>· CSP actualizada solo a `api.crossref.org` y consentimiento de lookup.<br/>· Tests verdes. |
| **Pruebas** | Fixtures BibTeX/RIS, fetch mockeado, migración, editor round-trip, markdown/HTML/DOCX con citas, UI tests. |
| **Riesgos** | Formato de citas académicas incompleto → documentar simplificaciones con lossy report.<br/>Parsers frágiles → fixtures malformados. |
| **Rollback** | Feature flag de referencias; nodos no presentes en docs previos; desactivar UI deja tests actuales intactos. |
| **DoD** | Referencias y citas funcionando de punta a punta, sin romper docs existentes. |
| **Decisiones pendientes** | Formatters propios vs Citation.js/CSL;<br/>soporte CSL-JSON inicial; resolución de duplicados. |

## RW-07 — Google Drive Sync + abstracción de proveedores
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Sincronizar el vault con una carpeta propia de Google Drive manteniendo intacta la integración GitHub. |
| **Alcance** | OAuth PKCE loopback desktop + tokens en keychain; Drive API v3 (crear carpeta, subir/bajar/borrar, changes.list, resumable uploads, backoff); `SyncProvider`/`SyncCoordinator`/`OperationQueue`/`SyncStateRepository`/`ConflictResolver`; `GitHubSyncProvider` envolviendo el motor actual; regla de escritor único; UI de conexión/estado/conflictos; tests con transports en memoria. |
| **Exclusiones** | Cliente OAuth web de Google;<br/>scopes restringidos `drive`/`drive.readonly`;<br/>colaboración en tiempo real. |
| **Dependencias** | RW-02 (vault), RW-03 (archivos), RW-05/06 (contenido a sincronizar). |
| **Tareas** | R7-01 `SyncProvider` + tests de contrato; `GitHubSyncProvider` wrapper.<br/>R7-02 `SyncStateRepository`/`OperationQueue`/`ConflictResolver`.<br/>R7-03 Comando Rust loopback OAuth + auth PKCE + keychain `google_drive_tokens`.<br/>R7-04 `GoogleDriveTransport` y `FakeGoogleDriveTransport`.<br/>R7-05 `GoogleDriveSyncProvider` (upload/download/changes/tombstones).<br/>R7-06 Resumable upload + checkpoint.<br/>R7-07 `SyncCoordinator` con regla de escritor único y guards de borrado masivo.<br/>R7-08 UI Google Drive (conectar/desconectar/carpeta remota/estado/conflictos/historial).<br/>R7-09 CSP, capabilities y feature flags.<br/>R7-10 Test manual con cuenta de prueba (documentado). |
| **Entregables** | Sync Google Drive operativo en desktop Linux y tests completos con mocks; documentación actualizada; test de regresión GitHub. |
| **Criterios de aceptación** | · Conectar cuenta y sincronizar el vault a una carpeta creada por la app con `drive.file`.<br/>· Cambios locales/remotos convergen; conflictos se reportan y no se sobrescriben.<br/>· Cola offline persiste y se recupera.<br/>· Tokens solo en keychain (test que lo verifica).<br/>· Los 28+ tests de GitHub siguen verdes y `GitHubSyncProvider` pasa el contrato.<br/>· Guarda de borrado masivo; no hay bucles.<br/>· `pnpm build` y `desktop:build` verdes. |
| **Pruebas** | Fake transport (push/pull/conflict/rename/tombstone/410/403/401/5xx), PKCE, resumable chunks, token no persistido, manual con cuenta de prueba. |
| **Riesgos** | Complejidad de OAuth/loopback en Tauri; cuotas de Drive; doble escritor; pérdida de datos por borrado remoto.<br/>Mitigación: FakeTransport, feature flag off por defecto, escritor único, trash local, confirmación, tests de fallas. |
| **Rollback** | Feature flag `googleDriveEnabled=false`; la app sigue con IndexedDB + GitHub; ningún archivo local se borra; desconectar cuenta revoca token y limpia keychain. |
| **DoD** | Sync Drive verificada con mock solid y prueba manual documentada; GitHub sin regresión. |
| **Decisiones pendientes** | Scopes (`drive.file` vs +`drive.appdata`); nombre/carpeta remota;<br/>si Drive puede ser backup o solo sync;<br/>dueño por defecto de notas/archivos. |

## RW-08 — Búsqueda documental avanzada
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Búsqueda unificada de notas, archivos, metadatos y texto de PDFs, con operadores y filtros; pestañas múltiples y quick switcher. |
| **Alcance** | Índice de texto de PDF, índice de archivos/metadatos, operadores (`tag:`, `notebook:`, `file:`, `type:`, `folder:`, rangos de fecha), búsqueda de referencias; reemplazo global (opcional); UI de resultados agrupada; pestañas de documentos/PDF y quick switcher; aliases/frontmatter/properties y embeds/links a encabezado si se incluyen (ver GAP-09). |
| **Exclusiones** | Búsqueda semántica (RW-10), IA. |
| **Dependencias** | RW-04/05 (texto PDF), RW-06 (referencias), RW-03 (archivos), RW-07 (opcional para estado remoto). |
| **Tareas** | R8-01 Índices de archivos y texto PDF.<br/>R8-02 Parser de operadores/filtros y ranking.<br/>R8-03 UI de resultados y filtros.<br/>R8-04 Indexación incremental y reconstrucción.<br/>R8-05 Pestañas/quick switcher.<br/>R8-06 Propiedades/frontmatter, aliases, links a encabezado/bloque, embeds/transclusiones (evaluar y priorizar).<br/>R8-07 Reemplazo global (si se aprueba). |
| **Entregables** | Búsqueda unificada y documental, rápida a 1.000 y 10.000 notas; tests; benchmarks. |
| **Criterios de aceptación** | · Encuentra texto dentro de PDFs, nombres de archivo, tags, metadatos y referencias.<br/>· Cumple objetivos de performance medidos y documentados (NFR-4).<br/>· Índice reconstruible desde vault.<br/>· Tests verdes. |
| **Pruebas** | Unit de operadores, integración de índices, benchmarks con fixtures de 1.000/10.000 notas. |
| **Riesgos** | Degradación de performance a 10.000 notas; mitigación: índice incremental, virtualización UI, límites y medición continua. |
| **Rollback** | Feature flags de búsqueda extendida; índices reconstruibles. |
| **DoD** | Búsqueda documental integrada y performante. |
| **Decisiones pendientes** | Qué funciones de Obsidian (embeds, aliases, properties, daily notes, canvas) entran en RW-08 y cuáles se postergan. |

## RW-09 — Aprendizaje activo (futuro)
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Flashcards y repetición espaciada integradas a las notas. |
| **Alcance** | Tabla `flashcards`, generación desde bloques/notas, algoritmo de repetición (SM-2 o FSRS — decisión), vista de revisión diaria, estadísticas básicas. |
| **Exclusiones** | Sincronización de progreso de estudio entre dispositivos (evaluar en fase). |
| **Dependencias** | RW-08 (búsqueda), RW-02 (vault). |
| **Tareas** | R9-01 Modelo + repo + tests.<br/>R9-02 Algoritmo SRS puro + tests.<br/>R9-03 UI de revisión y gestión.<br/>R9-04 Generación manual desde notas. |
| **Entregables** | Módulo de aprendizaje activo, opcional. |
| **Criterios de aceptación** | · Crear/revisar flashcards funciona offline;<br/>algoritmo determinista testeado;<br/>no afecta el editor. |
| **Pruebas** | Unit SRS (intervalos, ease, due dates), integración repo, UI. |
| **Riesgos** | Bajo (módulo aislado). |
| **Rollback** | Feature flag; tabla independiente. |
| **DoD** | Funcionalidad opcional completada y testeada. |
| **Decisiones pendientes** | SM-2 vs FSRS; si se sincroniza. |

## RW-10 — Asistente de investigación con IA (futuro)
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Asistencia opcional con IA sobre documentos/notas: resumen, traducción, preguntas, conversación con documentos, generación asistida de notas. |
| **Alcance** | Interfaz `AiProvider` con proveedor configurable, consentimiento explícito por notebook, preview de lo que se enviaría, proveedor local/remoto, claves en keychain, búsqueda semántica opcional. |
| **Exclusiones** | Entrenar modelos; enviar contenido sin consentimiento. |
| **Dependencias** | RW-08 (búsqueda/índices), RW-04/05 (extracción PDF). |
| **Tareas** | R10-01 `AiProvider` + consent gate + tests.<br/>R10-02 UI de consentimiento y configuración de proveedor.<br/>R10-03 Resumen/traducción/chat con documento.<br/>R10-04 Búsqueda semántica (embeddings locales o proveedor). |
| **Entregables** | Módulo de IA opt-in; pruebas de consentimiento. |
| **Criterios de aceptación** | · Sin IA configurada, la app funciona igual que antes.<br/>· Ningún contenido se envía sin consentimiento explícito y preview.<br/>· Claves nunca en IndexedDB/logs. |
| **Pruebas** | Mocks de proveedor; tests de consentimiento; escaneo de fuga de contenido. |
| **Riesgos** | Privacidad y costos → mitigación: opt-in, proveedor local opcional, límites de tokens. |
| **Rollback** | Feature flag deshabilitado por defecto; sin dependencias del núcleo. |
| **DoD** | Módulo opcional seguro y testeado. |
| **Decisiones pendientes** | Proveedores soportados, claves, almacenamiento, alcance de la búsqueda semántica. |

## RW-11 — Distribución multiplataforma
| Campo | Detalle |
| --- | --- |
| **Objetivo** | Evaluar y extender la distribución a Windows/macOS y ajustes de empaquetado en Linux. |
| **Alcance** | Bundles Tauri para Windows/macOS, iconos, instaladores, prueba de keychain/plugins/opener/loopback en cada SO; revisar AppImage/Flatpak en Linux; evaluar PWA/móvil básico. |
| **Exclusiones** | Apps nativas móviles completas salvo evaluación futura. |
| **Dependencias** | RW-07 (Drive desktop) y estabilidad de RW-01..RW-08. |
| **Tareas** | R11-01 Build y smoke tests Windows/macOS.<br/>R11-02 Ajustes de rutas/permisos/plugin lifecycle por SO.<br/>R11-03 Documentación de instalación por SO.<br/>R11-04 Evaluar Android/iOS (solo evaluación). |
| **Entregables** | Instaladores y guía de instalación por plataforma; matriz actualizada. |
| **Criterios de aceptación** | · La app corre en cada plataforma objetivo con vault, PDF, referencias, GitHub y Drive según matriz; documentado con evidencia real. |
| **Pruebas** | Checklist manual por plataforma + tests existentes en CI local. |
| **Riesgos** | Diferencias de WebKit/WebView y keychain; mitigación: pruebas tempranas por SO y adaptadores. |
| **Rollback** | No es un cambio de datos; se mantiene Linux como plataforma estable y se desactiva una plataforma que falle. |
| **DoD** | Builds reproducibles y documentados por plataforma. |
| **Decisiones pendientes** | Qué plataformas se priorizan; si se publica en tiendas. |

## Prioridad recomendada de inicio
1. **RW-01** (cerrar editor y documentación, asegurar baseline).
2. **RW-02** (vault híbrido, migración reversible).
3. **RW-03** (explorador), y en paralelo **RW-04** (visor PDF) si se puede asignar trabajo independiente.
4. **RW-05**, **RW-06**, luego **RW-07** (Drive + abstracción).
5. **RW-08..RW-11** según necesidad del propietario.
