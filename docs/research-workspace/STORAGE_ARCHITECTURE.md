# Storage Architecture — Vault, IndexedDB, identidad e integridad

**Estado:** PROPUESTA (RW-00.0).
**ADRs relacionados:** ADR-0001 (modelo de persistencia canónica), ADR-0002 (diseño del vault),
ADR-0003 (identidad de documentos), ADR-0004 (anotaciones PDF).

## 1. Punto de partida verificado

- Fuente de verdad actual: IndexedDB vía Dexie (`src/data/db.ts`), schema v1 (10 stores) y v2
  (`links`, con upgrade que reindexa `docs` existentes) — líneas 51–89.
- Entidades: `Notebook`, `Item`, `PageDocRecord`, `Asset`, `Template`, `OutboxEntry`,
  `ConflictRecord`, `SyncStateRow`, `Settings` (`src/domain/types.ts`).
- Documento canónico: `DocNode` ProseMirror/Tiptap JSON (`src/domain/types.ts:88-104`),
  validado por allow-list (`src/domain/validation.ts:58-92`, `validateDoc` líneas 123–147).
- Hash de contenido: SHA-256 sobre `canonicalStringify(doc)` (`src/domain/hash.ts`) — estable
  entre plataformas; es lo que usa el motor de sync (`contentHashOf`).
- Assets: `ArrayBuffer` en IndexedDB, direccionados por contenido `sha256` por notebook
  (`src/data/assets.ts:39-63`), validados por magic bytes (`src/domain/validation.ts:164-172`).
- Layout de repositorio GitHub: `notebook.json` (schemaVersion 2 con manifiesto de assets),
  `chapters/<NN-slug>/<page>.json` (canónico) + `<page>.md` (proyección), `assets/` y
  `README.md` (`src/domain/layout.ts`).
- Backup: `BackupArchive` schemaVersion 1 con notebooks/items/docs/assets base64/templates/settings
  (`src/data/backup.ts`).

## 2. Las tres alternativas evaluadas

### Alternativa A — Markdown como fuente de verdad

Los archivos `.md` (y los documentos del sistema de archivos) son el almacenamiento canónico;
IndexedDB es índice, caché y almacenamiento auxiliar.

- Ventaja principal: interoperabilidad total con Obsidian y herramientas externas; el vault puede
  reconstruirse con un simple escaneo de archivos; Google Drive y Git operan sobre los mismos
  archivos.
- Desventaja decisiva: **Markdown no puede representar fielmente el modelo del editor Tiptap**.

### Alternativa B — IndexedDB como fuente de verdad (modelo actual)

IndexedDB + ProseMirror JSON siguen siendo canónicos; el sistema de archivos es un espejo
sincronizado (proyección `.md` + JSON + assets).

- Ventaja principal: cero migración de datos, fidelidad total, web y desktop comparten código,
  el motor GitHub actual no cambia.
- Desventaja: el almacén real sigue siendo el IndexedDB del webview (WebKitGTK en desktop); si se
  pierde el perfil, se pierde el trabajo; los archivos en disco son solo una copia generada.

### Alternativa C — Arquitectura híbrida por tipo de entidad (RECOMENDADA)

Cada entidad tiene una fuente de verdad explícita:

| Entidad | Fuente de verdad | Copias / derivados |
| --- | --- | --- |
| Notas (contenido rico) | Archivo JSON canónico en el vault (`.my-notes/docs/<itemId>.json`) | Proyección `.md` legible en el vault; fila `docs` en Dexie como caché operativa |
| Metadatos de libreta y árbol | `.my-notes/notebooks/<notebookId>.json` en el vault | Tablas `notebooks`/`items` en Dexie (caché) |
| Archivos binarios y documentos de usuario (PDF, imágenes, `.bib`, `.ris`, `.docx`, etc.) | Archivo real en el vault (`files/…` o `assets/…`) | Fila `files`/`assets` en Dexie (índice, ruta, hash, size) |
| Anotaciones PDF | Sidecar `.my-notes/annotations/<fileId>.json` | Tabla Dexie de anotaciones (caché/consulta) |
| Índices (búsqueda, links, extracción PDF) | — | Tablas Dexie rebuildables desde el vault |
| Preferencias de UI | `settings` en Dexie (+ opcional `.my-notes/settings.json`) | — |
| Credenciales / tokens OAuth | OS keychain exclusivamente (Tauri) / memoria (web) | Nunca en IndexedDB, vault, backup, export o repo |

**Por qué notas en JSON y no Markdown puro:** el análisis de pérdida (§4) muestra que el schema
actual usa marcas y nodos que Markdown no representa. Mantener JSON como canónico preserva la
fidelidad y los 360 tests actuales, mientras que el `.md` materializado cubre la lectura/interop
con Obsidian. El vault es completo y reconstruible porque contiene el JSON, los binarios y un
manifiesto de integridad.

## 3. Comparación de alternativas

| Criterio | A — Markdown canónico | B — IndexedDB canónico | C — Híbrido (RECOMENDADA) |
| --- | --- | --- | --- |
| **Fidelidad de serialización** | Baja: pierde marcas/atributos del editor (§4) | Alta: JSON exacto | Alta: JSON canónico para notas; bytes exactos para archivos |
| **Compatibilidad con Tiptap** | Baja: requiere dialecto extendido y parser inverso perfecto (hoy `markdownImport` es explícitamente lossy) | Total | Total |
| **Portabilidad** | Alta (archivos legibles) | Baja sin exportar | Alta: vault con `.md` legibles + JSON + binarios |
| **Interoperabilidad con Obsidian** | Alta | Media: solo exportaciones `.md` generadas | Alta para lectura/edición externa controlada de `.md`; ediciones externas se reimportan con reporte |
| **Complejidad de migración** | Muy alta: cambiar todo el modelo y reescribir sync/editor | Nula | Media: agrega capa vault sin cambiar el modelo en memoria ni el editor |
| **Rendimiento** | Media/Baja: parsear y validar miles de archivos en cada arranque | Alta: consultas indexadas en Dexie | Alta: Dexie como índice operativo; escrituras a disco diferidas/transaccionales |
| **Consistencia** | Buena (un solo formato), pero round-trip no idempotente | Muy buena (transacciones Dexie) | Buena si se define un único dueño de escritura en el vault; el JSON canónico manda sobre `.md` |
| **Recuperación ante fallos** | Alta si los archivos están íntegros; requiere rebuild completo | Baja/Media: depende del perfil del webview | Alta: se puede reconstruir Dexie desde el vault; backup JSON también disponible |
| **Compatibilidad web** | Muy baja: navegador sin FS real; solo File System Access API (Chromium) | Total | Total: en web sin FS el vault se deshabilita y se usa IndexedDB + import/export; API de archivos opcional |
| **Compatibilidad con Tauri** | Alta con plugin-fs | Total (ya corre) | Alta con plugin-fs/dialog/opener + scopes acotados |
| **Integración con Google Drive** | Muy buena: Drive sincroniza la carpeta de archivos | Media: Drive subiría exportaciones, no fuentes | Buena: Drive sincroniza el vault (JSON canónico + `.md` + binarios); el índice Dexie no se sincroniza |
| **Integración con GitHub** | Media: habría que rediseñar el motor (hoy JSON canónico + MD) | Total: sin cambios | Total: el layout del vault reutiliza el mismo layout del repo (`src/domain/layout.ts`) |
| **Riesgo de pérdida de datos** | Medio/Alto: round-trips lossy y ediciones externas concurrentes | Alto: punto único en el IndexedDB del webview | Bajo/Medio: vault durable + validación + backup; requiere disciplina de escritura atómica y reconcilación |
| **Mantenibilidad** | Media: dos parsers (MD↔JSON) con dialecto propio | Alta: código actual | Media/Alta: agrega `src/vault` y `src/platform`, pero reutiliza `layout.ts`, `markdown.ts`, `validation.ts` |

## 4. ¿Puede Markdown representar todas las extensiones Tiptap sin pérdida?

**No, con la sintaxis Markdown estándar.** Evidencia en `src/domain/markdown.ts`:

| Constructo Tiptap/ProseMirror | Proyección actual en Markdown | ¿Sin pérdida? | Evidencia |
| --- | --- | --- | --- |
| Bold / italic / strike / code / link | `**`, `*`, `~~`, `` ` ``, `[]()` | Sí (escapando) | `markdown.ts:38-59` |
| Underline | HTML `<u>` | No garantizado (GFM lo renderiza, lectores planos no) | `markdown.ts:48-51` |
| Highlight (multicolor) | `==text==` (pierde color) | No | `markdown.ts:60-63` |
| Color de texto, familia, tamaño, interlineado | Se descartan y se reportan | No | `markdown.ts:64-73` |
| Alineación de bloques, sangría | No se emite | No | `markdown.ts` (sin case) |
| Imagen: ancho y alineación | Se descartan; caption como párrafo en *itálica* | No | `markdown.ts:102-115` |
| Callout (note/warning/observation) | GFM alert `> [!NOTE]`/`> [!WARNING]`/`> [!TIP]`; título custom descartado | Parcial | `markdown.ts:201-211` |
| Toggle block | HTML `<details>/<summary>` | Parcial (HTML crudo) | `markdown.ts:212-222` |
| Definición | `**term**` + párrafo | Parcial | `markdown.ts:227-232` |
| Tabla | GFM table; contenido de celda aplanado a una línea | No si hay bloques/marcas complejas en celdas | `markdown.ts:181-200` |
| Notas al pie | `[^id]` + definiciones, solo las referenciadas | Parcial | `markdown.ts:94-101, 233-239` |
| KaTeX inline/bloque | `$…$` / `$$…$$` | Sí (texto LaTeX) | `markdown.ts:89-93, 240-244` |
| Mermaid | fence ` ```mermaid ` | Sí | `markdown.ts:245-248` |
| Adjunto PDF | `[📎 name](path)` | Solo referencia | `markdown.ts:253-258` |
| Wiki links | `[label](path.md)` o `[[label]]` | Sí como texto/enlace | `markdown.ts:82-88` |
| Nodos futuros (`citation`, `bibliography`) | No existen aún | A diseñar | `src/domain/validation.ts:58-92` |

También el importador (`src/domain/markdownImport.ts`) es lossy por diseño: descarta HTML crudo
(`RAW_HTML_NOTE`), no importa `$…$` inline (solo `$$…$$` de bloque), no importa assets que no
sean imágenes y no reconstruye toggle blocks, definiciones, callouts ni footnotes.

**Conclusión técnica:** Markdown es una excelente **proyección** y una mala **fuente de verdad**
para esta app sin un dialecto propio que Obsidian no entendería igual.

## 5. Recomendación: Alternativa C

### 5.1 Layout del vault propuesto

```
<vault>/
  .my-notes/
    manifest.json                  # vaultSchemaVersion, app, createdAt, notebooks[], integrity
    notebooks/<notebookId>.json    # igual a notebook.json schemaVersion 2 (src/domain/layout.ts)
    docs/<itemId>.json             # página canónica: {schemaVersion, id, title, tags, hash, doc}
    annotations/<fileId>.json      # anotaciones PDF no destructivas (ADR-0004)
    files-index.json               # fileId -> {relPath, size, sha256, mime, createdAt, updatedAt}
    trash/                           # papelera recuperable de archivos/notas
    backups/                        # snapshots previos a migraciones (opcional)
  notes/
    <notebook-slug>/<chapter-slug>/<page-slug>.md   # proyección legible (Obsidian-friendly)
  assets/
    <name>-<hash8>.<ext>            # imágenes/PDF referenciados por assetId vía files-index
  files/
    <carpetas del usuario>/...      # documentos reales: PDF, .bib, .ris, .docx, .txt, etc.
```

- Los nombres de carpeta/archivo pueden tener colisiones; el `files-index.json` y el `id` estable
  son la fuente de identidad (ADR-0003). La ruta es un atributo mutable.
- Los nombres se normalizan para el sistema operativo (reservados Windows: `CON`, `PRN`, `AUX`,
  `NUL`, `COM1`…`LPT9`; longitud máxima por componente; sin caracteres de control).
- En el vault se escriben **también** los `.json` canónicos: un vault sin IndexedDB reconstruye
  notebooks, páginas, adjuntos, anotaciones y referencias (si se guardan en `.my-notes/refs.json`
  o se incluyen en backup).

### 5.2 Flujo de almacenamiento

```mermaid
flowchart LR
  U["Usuario edita en Tiptap"] --> S["Zustand workspace (autosave 800ms)"]
  S --> R["PkmsRepository.saveDoc"]
  R --> D["validateDoc + contentHash SHA-256 + plainText"]
  D --> TX["Transacción Dexie: docs, search, links, outbox"]
  TX --> V["VaultWriter (debounced)"]
  V --> A["writeAtomic(): .tmp + fsync/rename"]
  A --> J[".my-notes/docs/<itemId>.json (canónico)"]
  A --> M["notes/.../<page>.md (proyección)"]
  J --> MF[".my-notes/manifest.json (sha256 por archivo)"]
  V --> EV["Evento vault.changed (interno)"]
  EV --> W["Watcher ignora escrituras propias (hash en manifest)"]
  R --> BS["Backup JSON (manual/antes de migrar)"]
```

### 5.3 Reglas de reconciliación

1. **El JSON canónico manda.** El `.md` es proyección: una edición externa sobre `.md` se detecta
   (hash distinto del registrado) y se importa con `markdownToDoc`; si el importador reporta
   pérdida o el doc actual tiene nodos que el `.md` no representa, se crea un `ConflictRecord`
   que pide decisión explícita (Reemplazar nota con contenido externo / Mantener canónico /
   Importar como página nueva) antes de modificar el JSON.
2. **Escritura atómica y hash.** `writeAtomic` escribe a `<archivo>.tmp-<id>` en el mismo
   directorio, verifica el SHA-256, renombra al destino y recién entonces actualiza el manifiesto.
   Si el proceso muere entre pasos, el archivo destino previo sigue íntegro.
3. **Bucle de sincronización imposible por construcción:** el watcher compara `sha256` del archivo
   contra el último hash escrito por la app en el manifiesto; si coincide, es un eco y se ignora.
   Las escrituras propias se serializan por ruta (lock en memoria + cola).
4. **Sin borrado directo.** "Eliminar" mueve a `.my-notes/trash/<timestamp>-<name>`; purga
   permanente solo tras confirmación explícita.
5. **Nombres reservados y rutas seguras.** Se reutiliza/amplía `isSafeRepoPath`
   (`src/domain/validation.ts:275-280`) y validación por segmento; se rechazan `..`, rutas
   absolutas, backslashes, caracteres de control y symlinks que escapen del vault.

## 6. Identidad estable de documentos y archivos

| Entidad | Identificador | Mecanismo |
| --- | --- | --- |
| Notebook | `notebook.id` | `newId()` (`src/domain/id.ts`: `crypto.randomUUID()` o fallback) |
| Página / capítulo | `item.id` | Igual; persistido en `.my-notes/docs/<itemId>.json` y `notebooks/<id>.json` |
| Asset embebido | `asset.id` | UUID + `hash` SHA-256 del contenido; referencia por `assetId` en el doc (`PkmsImage`, `FileAttachment`) |
| Archivo del vault | `file.id` | UUID nuevo en `files-index.json`; `sha256` del contenido; la ruta es atributo |
| Referencia bibliográfica | `reference.id` | UUID local + `doi`/`bibtexKey` únicos cuando existan |
| Anotación PDF | `annotation.id` | UUID; anclada a `file.id` + `pdfSha256` + `page` + `textQuote`/`position` |

**Renombre/movimiento de archivo:** se actualiza `relPath` en `files-index.json`; los vínculos por
`fileId` (anotaciones, referencias, notas) no se rompen. Los wikilinks dentro de `.md` se
regeneran al materializar la proyección (resolución por id, no por ruta).

**Reemplazo de PDF por versión distinta:** si cambia `sha256`, las anotaciones se conservan
asociadas al `fileId` pero se marcan `stale: true` si sus anclas no se encuentran en el texto de
la nueva versión; nunca se borran automáticamente.

## 7. Migración reversible, backups, validación y rollback

```mermaid
flowchart TB
  S0["0. Precondición: tests verdes + copia de seguridad"] --> S1["1. Exportar BackupArchive JSON (incl. assets base64)"]
  S1 --> S2["2. Snapshot del vault previo (si existe) en .my-notes/backups/pre-rw02-<ts>/"]
  S2 --> S3["3. Crear vault en carpeta nueva (nunca sobre carpeta no vacía sin confirmación)"]
  S3 --> S4["4. Materializar notebooks/<id>.json y docs/<itemId>.json desde Dexie"]
  S4 --> S5["5. Copiar assets a assets/ y actualizar files-index/manifest"]
  S5 --> S6["6. Generar proyecciones .md en notes/"]
  S6 --> S7["7. Verificar: re-leer cada archivo, SHA-256, validateDoc, contar libros/items/asset"]
  S7 -- "todo coincide" --> S8["8. Activar vault (setting vault.enabled=true) y registrar reporte de migración"]
  S7 -- "diferencia" --> R1["Rollback: no activar vault; Dexie intacto; borrar carpeta nueva"]
  S8 --> S9["9. Rollback posterior: desactivar vault.enabled; Dexie sigue siendo operativo"]
```

Reglas:
- **Cero mutación del IndexedDB existente** en la primera migración: solo se lee. Las tablas
  nuevas se crean en una versión Dexie posterior solo cuando se activa el vault.
- **Validación de integridad:** por cada archivo escrito: `stat` tamaño > 0, relectura y
  `sha256 === hash esperado`, `validateDoc(doc)` para páginas, `JSON.parse` válido para
  metadatos, conteo de assets referenciados vs copiados. El reporte se persiste y se muestra.
- **Rollback:** desactivar vault → la app continúa con Dexie (no se tocó). Si hubo ediciones
  externas en el vault, se exportan/importan antes.
- **Backups:** `BackupArchive` (JSON, base64) + copia del vault. Se corrige `backup.ts` para
  incluir `links`, `syncState`, `conflicts`, `references`, `annotations` y `files` en una
  versión nueva del backup (compatible con la lectura v1).
- **Reconstrucción:** comando explícito "Rebuild local database from vault" que borra las tablas
  derivadas y las repuebla desde `.my-notes/*.json` + `files-index.json`; debe ser idempotente y
  testeado con fixtures.

## 8. Rendimiento y límites

| Escenario | Estrategia |
| --- | --- |
| Vault con miles de archivos | `files-index.json` + tabla `files` indexada por `relPath`, `sha256`, `mime`, `kind`; escaneo incremental por `mtime` + hash solo si cambia tamaño/mtime |
| Notas grandes | JSON canónico en disco; editor trabaja con una sola doc en memoria (comportamiento actual) |
| Assets grandes | No cargar en memoria global: leer bytes bajo demanda; PDF se lee por streaming/rango si el host lo permite (ver `PDF_ENGINE_DESIGN.md`) |
| Binarios duplicados | Dedupe por `sha256` (ya existe por notebook en `assets.ts:45-49`); el vault comparte por hash en `files-index.json` |
| Escrituras frecuentes | Debounce por ruta de 1 s por defecto (D-03, pendiente de validación en RW-02; el autosave del editor es de 800 ms, `workspace.ts:128`) + flush al cambiar de nota/cerrar (`flushSave` ya existe en `workspace.ts:120`) |

Los valores concretos de performance quedan como objetivos medibles en
`TESTING_STRATEGY.md` §5; no se realizaron benchmarks en RW-00.0.

## 9. Decisión pendiente del propietario

Aprobar ADR-0001, ADR-0002 y ADR-0003 (estado PROPOSED). **Recomendaciones registradas en RW-01.0 (D-01, D-03):** ruta sugerida `~/Documents/ResearchWorkspace/`, configurable por el usuario; UUID estables para documentos; frontmatter YAML en la proyección Markdown; debounce inicial de autoguardado/materialización de 1 s; escrituras atómicas; flush al cerrar o cambiar de documento; validación SHA-256 cuando corresponda; recuperación ante fallos; backups previos a migraciones. El vault no se implementa en RW-01.0.

Opciones sujetas a decisión:
1. Ruta por defecto del vault en desktop (`~/Documents/ResearchWorkspace/` sugerida, configurable).
2. Si la proyección `.md` incluye YAML frontmatter (`id`, `title`, `tags`) para Obsidian (D-03 propone que sí).
3. Si las escrituras al vault son síncronas con el autosave o diferidas (D-03 propone debounce inicial de 1 s, con flush al cerrar o cambiar de documento), respetando que el backup y la integridad no dependan de ello. La cadencia se valida con pruebas de rendimiento y recuperación en RW-02.
