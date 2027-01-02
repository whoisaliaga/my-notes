# Product Vision — Research Workspace

**Estado:** PROPUESTA para aprobación del propietario (RW-00.0, solo diseño).
**Documento fuente de verdad de alcance:** este archivo + `DEVELOPMENT_ROADMAP.md`.

## 1. Qué es el producto

`my-notes` nació como un PKMS local-first inspirado en Obsidian, con jerarquía tipo OneNote,
editor por bloques tipo Notion, sincronización Git y exportación portable. El propietario decidió
evolucionarlo hacia un **Research Workspace**: un entorno integrado de gestión del conocimiento,
documentación, aprendizaje e investigación académica.

El producto no pretende replicar ni la identidad visual ni la totalidad de las aplicaciones de
referencia. Cada referencia aporta una capacidad concreta:

| Referencia funcional | Capacidad que aporta | Prioridad |
| --- | --- | --- |
| Obsidian | Vault de archivos reales, notas vinculadas, backlinks, grafo, Markdown interoperable | Núcleo |
| Notion | Organización jerárquica (libreta → capítulo → subcapítulo → página) y edición enriquecida | Ya implementado (base) |
| Zotero | Gestión bibliográfica, lectura científica, asociación de PDF y notas | Alta |
| Overleaf | Escritura académica estructurada, citas y bibliografía | Alta |
| Anki | Aprendizaje activo y repetición espaciada | Futura (RW-09) |
| Google Drive | Almacenamiento y sincronización documental | Alta |

## 2. Problema y usuarios

| Persona | Trabajo a realizar | Dolor actual |
| --- | --- | --- |
| Investigador / tesista | Leer papers, anotarlos, guardar referencias y redactar la tesis sin salir de una herramienta | Notas, PDFs, referencias y bibliografía dispersos entre apps |
| Estudiante de ingeniería | Tomar apuntes con código, fórmulas, tablas y diagramas; estudiar con repetición espaciada | Apuntes sin búsqueda, sin enlaces y sin estudio activo |
| Docente | Preparar material de cátedra, ejercicios y listas de referencias | Publicación y exportación manual |
| Dueño de sus datos | Poder leer todos sus archivos fuera de la aplicación | Lock-in de servicios propietarios |

## 3. Principios de producto

1. **Local-first y offline completo.** Todo el núcleo funciona sin red. La nube es una réplica, no
   un requisito.
2. **Portabilidad y recuperación.** Los datos viven en formatos abiertos y versionables. El vault
   puede reconstruir el estado local; IndexedDB nunca es un punto único de pérdida irreversible.
3. **Fidelidad del editor.** No se degrada lo que el editor Tiptap puede representar solo para
   adoptar Markdown como formato canónico (ver `STORAGE_ARCHITECTURE.md` y ADR-0001/ADR-0002).
4. **Mínimo privilegio.** Permisos acotados de Tauri, OAuth con PKCE, tokens solo en el almacén
   seguro del sistema operativo, IA explícitamente opt-in por notebook.
5. **Progressive enhancement web/desktop.** La web conserva funcionalidad degradada y honesta;
   el escritorio Tauri (Linux primero) habilita sistema de archivos, keychain y apertura con apps
   externas.
6. **Una sola fuente de verdad por entidad.** Nunca dos escritores independientes sobre el mismo
   archivo (ver `SYNC_ARCHITECTURE.md`).
7. **Seguridad y recuperación antes que features.** Cada fase tiene pruebas, backup, validación de
   integridad y rollback documentados.
8. **IA no obligatoria.** El núcleo no depende de modelos externos; toda salida a un proveedor de
   IA requiere consentimiento explícito y muestra exactamente qué se enviaría.

## 4. Capacidades objetivo por módulo

| Módulo | Capacidades | Documento de diseño |
| --- | --- | --- |
| Application Shell | Navegación, pestañas, paneles, workspaces, preferencias, comandos, integración con el SO | `TARGET_ARCHITECTURE.md` §7.1 |
| Knowledge Management | Notas, editor, jerarquías, wikilinks, backlinks, grafo, etiquetas, plantillas, metadatos | `TARGET_ARCHITECTURE.md` §7.2 |
| Document Management | Archivos, carpetas, importación/exportación, metadatos, adjuntos, detección de cambios externos, integridad | `FILE_MANAGEMENT_DESIGN.md` |
| PDF Research Engine | Visualización, navegación, selección, anotaciones, resaltado, marcadores, referencias a páginas, integración con notas | `PDF_ENGINE_DESIGN.md` |
| Academic Reference Manager | Referencias, DOI, BibTeX, RIS, CSL, IEEE, APA 7, citas, bibliografías | `ACADEMIC_REFERENCE_DESIGN.md` |
| Storage Engine | Persistencia local, vault, IndexedDB, índices, caché, migraciones, backup, recuperación, integridad | `STORAGE_ARCHITECTURE.md` |
| Synchronization Engine | Google Drive, GitHub, cola offline, detección de cambios, conflictos, reintentos, estado, recuperación | `SYNC_ARCHITECTURE.md` |
| Search Engine | Búsqueda de notas, archivos, metadatos, texto extraído de PDF, filtros, operadores, semántica futura | `TARGET_ARCHITECTURE.md` §7.8 |
| Learning Engine (futuro) | Flashcards, recuperación activa, repetición espaciada, seguimiento | `TARGET_ARCHITECTURE.md` §7.9 |
| AI Research Engine (futuro) | Traducción, resumen de papers, asistencia académica, búsqueda semántica, conversación con documentos, generación asistida de notas | `TARGET_ARCHITECTURE.md` §7.10 |

## 5. No objetivos de esta etapa

- Reemplazar Obsidian como ecosistema de plugins; no hay API de plugins en el roadmap inmediato.
- Colaboración en tiempo real (CRDT) y multiusuario.
- Apps móviles nativas (se evalúa Android/iOS recién en RW-11; no hay código nativo móvil hoy).
- Descarga masiva de Google Drive o acceso a toda la cuenta: el mínimo privilegio manda.
- IA como dependencia del núcleo o envío automático de notas/documentos.
- Duplicar documentación existente: los documentos actuales (`docs/PRD.md`, `docs/architecture.md`,
  `docs/data-model.md`, etc.) siguen siendo la fuente de verdad histórica del MVP y se referencian
  desde `docs/research-workspace/`.

## 6. Métricas de éxito (verificables)

| Área | Objetivo medible | Fase |
| --- | --- | --- |
| Editor | 360+ tests actuales siguen verdes; typecheck 0 errores | RW-01 |
| Vault | Un vault escrito en disco permite reconstruir notebooks/páginas/adjuntos tras borrar IndexedDB | RW-02 |
| Vault | Cambio externo en `.md` detectado y reconciliado en < 5 s con reporte de pérdida si aplica | RW-02/RW-03 |
| Explorador | Crear/mover/renombrar/eliminar/restaurar archivo y carpeta sin perder datos; operaciones atómicas | RW-03 |
| PDF | Abrir PDF de 100 MB sin bloquear el hilo principal; render diferido y liberación de páginas | RW-04 |
| Anotaciones | Las anotaciones sobreviven a renombrar, mover, sincronizar y reemplazar el PDF (se marcan si cambia el hash) | RW-05 |
| Referencias | Importar/exportar BibTeX y RIS round-trip sin pérdida de campos; IEEE y APA 7 con tests | RW-06 |
| Google Drive | Subir/descargar/borrar/resolver conflictos con idempotencia y puntos de control reanudables | RW-07 |
| GitHub | La sincronización existente sigue funcionando sin cambios de comportamiento tras refactor de proveedores | RW-07 |
| Coexistencia | Ningún archivo es escrito por dos proveedores a la vez; regla verificada por tests | RW-07 |
| Seguridad | Path traversal, symlinks, MIME, tokens: pruebas automatizadas | Transversal |
| Distribución | Linux `.deb` sigue construyendo; matriz web/desktop documentada y testeada | RW-11 |

## 7. Glosario

| Término | Definición |
| --- | --- |
| **Vault** | Carpeta real en disco, administrada o adoptada por la app, que contiene documentos, notas, adjuntos y metadatos de la aplicación. |
| **Nota** | Página rica editada en Tiptap/ProseMirror; su contenido canónico es JSON y su proyección legible es Markdown. |
| **Documento** | Archivo de usuario de cualquier tipo soportado (`.pdf`, `.md`, `.txt`, imágenes, `.bib`, `.ris`, `.docx`, etc.). |
| **Asset** | Binario contenido en el almacén local (imagen/PDF embebido en una nota) referenciado por `assetId` estable. |
| **Referencia** | Entidad bibliográfica del gestor académico (autores, título, año, DOI, etc.). |
| **Anotación** | Marca no destructiva sobre un PDF (resaltado, subrayado, comentario), con identidad estable y ancla de texto. |
| **Proveedor de sincronización** | Adaptador concreto (GitHub, Google Drive) que implementa el contrato `SyncProvider`. |
| **Coordinador de sincronización** | Orquestador único que decide qué proveedor puede escribir cada ruta y serializa operaciones. |
| **Fuente de verdad** | Único lugar autoritativo de una entidad; cualquier copia es caché, índice o proyección regenerable. |
