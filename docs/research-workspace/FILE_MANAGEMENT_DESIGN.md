# File Management Design — Explorador de archivos y carpetas

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.3 Document Management · **Fase:** RW-03 (base del vault en RW-02).
**ADRs:** ADR-0002 (vault), ADR-0003 (identidad), ADR-0008 (web/desktop).

## 1. Punto de partida verificado

- No existe acceso al sistema de archivos: `src-tauri/capabilities/default.json` solo habilita
  `core:default`; `src-tauri/Cargo.toml` no incluye `tauri-plugin-fs`, `tauri-plugin-dialog`,
  `tauri-plugin-opener` ni `tauri-plugin-shell`.
- Los únicos binarios soportados son imágenes PNG/JPEG/WebP/GIF (≤ 10 MB) y PDF (≤ 25 MB)
  (`src/domain/validation.ts:164-172`), guardados como `ArrayBuffer` en IndexedDB
  (`src/data/assets.ts:39-63`).
- La UI actual es un árbol jerárquico de libretas/capítulos/páginas (`src/ui/LibraryPanel.tsx`),
  no un explorador de archivos.
- `src/domain/layout.ts` ya define un layout de repositorio basado en rutas relativas
  (`chapters/NN-slug/<page>.json|.md`, `pages/`, `assets/`) que es un buen punto de partida para
  el layout del vault.

## 2. Tecnología y permisos (Tauri 2)

Se propone `@tauri-apps/plugin-fs` (con `watch`/`watchImmediate`), `@tauri-apps/plugin-dialog`
(elegir carpeta/archivo, guardar) y `@tauri-apps/plugin-opener` (abrir con app externa / revelar
en el gestor de archivos). Confirmación de documentación oficial:

- Tauri v2 File System plugin: permite `watch` y `watchImmediate` para observar directorios/archivos,
  con scope por patrones glob; la API impide path traversal (`../`, rutas absolutas no permitidas)
  y el acceso queda acotado por el scope configurado en capabilities
  (https://v2.tauri.app/plugin/file-system/ , https://v2.tauri.app/reference/javascript/fs/).
- Permisos relevantes: `fs:default`, `fs:allow-read-file`, `fs:allow-write-file`,
  `fs:allow-mkdir`, `fs:allow-rename`, `fs:allow-copy-file`, `fs:allow-remove`,
  `fs:allow-read-dir`, `fs:allow-stat`, `fs:allow-exists`, `fs:allow-watch`,
  `fs:allow-unwatch` (y equivalentes `fs:deny-*`); se definen scopes explícitos para:
  - `$APPDATA/my-notes/vault/**` (vault por defecto en app data, si se elige),
  - `$DOCUMENT/my-notes-vault/**` (si el propietario elige Documentos),
  - o únicamente el directorio que el usuario seleccione y se persista como scope dinámico (si la
    versión de Tauri/plugin lo permite; si no, se pide al usuario confirmar la ruta permitida).
- No se habilita `shell` genérico. Para abrir archivos externos se usa `opener` con allowlist de
  protocolos/paths. En web, `openExternal` se limita a URLs `https:`.

**Regla de mínimo privilegio:** ampliar capabilities solo cuando el módulo exista, con scopes
acotados al vault, nunca `fs:default` global sobre `/` o `$HOME/**`.

**Alternativa web:** `File System Access API` (`showDirectoryPicker`) cuando el navegador lo
soporte (Chromium), con permiso explícito por sesión; si no está disponible, la web mantiene el
modelo actual (IndexedDB + import/export) y muestra el explorador en modo degradado.

**Watcher:** `watchImmediate` sobre la carpeta del vault (y subcarpetas) con debounce propio
(p. ej. 300–500 ms) y comparación de hash para ignorar ecos de escrituras propias. Se evalúa
`notify` (Rust) vía plugin-fs; si el volumen de eventos es alto, se emite un batch por evento y se
reconcilia contra el índice.

## 3. Modelo de datos del explorador

Tabla Dexie nueva (versión siguiente):

```ts
export interface VaultFileIndexRow {
  id: string;              // fileId estable (UUID)
  vaultId: string;         // o notebookId si el vault es global
  relPath: string;         // relativo al root del vault, separado por '/'
  kind: "file" | "folder";
  mime: string | null;
  size: number;
  sha256: string | null;   // para archivos (no carpetas)
  mtimeMs: number | null;
  lastKnownHash: string | null; // último hash escrito/leído por la app (anti-loop)
  lastIndexedAt: number;
  missingAt: number | null;  // soft-delete detectado (archivo externo desaparecido)
  createdAt: number;
  updatedAt: number;
}
```

La carpeta física es la verdad; esta tabla es el índice y la caché de hashes. Índices:
`id`, `relPath`, `[vaultId+relPath]`, `mime`, `sha256`.

## 4. Formatos soportados

| Extensión / MIME | Guardar | Ver en la app | Editar en la app | Abrir con app externa | Notas |
| --- | --- | --- | --- | --- | --- |
| `.md` | Sí | Sí (editor Tiptap) | Sí | Sí | Proyección/JSON canónico (ver `STORAGE_ARCHITECTURE.md`) |
| `.pdf` | Sí | Sí (RW-04/05, visor integrado) | Solo anotaciones sidecar | Sí | No se modifica el PDF original |
| `.txt` | Sí | Sí (visor de texto simple, lazy) | A definir (solo lectura inicial) | Sí | Texto plano |
| `.png`, `.jpg`, `.jpeg`, `.webp` | Sí | Sí (visor de imagen) | Sí (como asset de nota) | Sí | Validación magic bytes |
| `.svg` | Sí | Sí, **sanitizado/aislado** (sin script; `<img>` con blob o sanitización estricta) | No | Sí | Riesgo XSS si se inyecta inline — nunca `dangerouslySetInnerHTML` |
| `.bib`, `.ris` | Sí | Sí (vista de texto/resumen; importar a referencias en RW-06) | Solo vía importador de referencias | Sí | Importación a tabla `references` |
| `.json` | Sí | Sí (visor de texto con límite de tamaño) | No | Sí | Se distingue `.my-notes/*.json` como interno |
| `.csv` | Sí | Sí (tabla virtualizada, solo lectura) | No | Sí | Límite de filas/columnas para no bloquear |
| `.docx`, `.pptx`, `.xlsx` | Sí | No nativo (metadata + icono) | No | Sí | Solo apertura externa en v1; visor futuro opcional |
| `.zip` | Sí | No nativo (listar contenido opcional) | No | Sí | Solo apertura externa; no se descomprime automáticamente |
| Otros | Sí (con validación de nombre y tamaño) | No | No | Sí | Se muestran como archivo genérico |
| `.my-notes/**` | Interno | No visible en explorador | No | Sí (avanzado) | Oculta por defecto (`Ctrl+H`/toggle "mostrar ocultos") |

Límites propuestos: tamaño máximo por archivo configurable (default 200 MB para archivos del
vault, distinto de los assets embebidos que conservan 10 MB imagen / 25 MB PDF); nombre ≤ 200
caracteres; rechazo de caracteres de control; verificación de extensión vs magic bytes para los
tipos con visor nativo.

## 5. Operaciones del explorador

Requisitos mínimos y mapeo a funciones de `VaultFileSystem` (`TARGET_ARCHITECTURE.md` §3):

| Acción | Comportamiento | Mecanismo |
| --- | --- | --- |
| Crear carpeta | En carpeta seleccionada; rechaza colisión (o sufijo `-2` propuesto) | `mkdirp` + `stat` previo |
| Crear subcarpeta | Igual | `mkdirp` |
| Crear nota Markdown | Crea `item` + `doc` y materializa `.md` + JSON canónico en una transacción lógica | `PkmsRepository.createItem` + `saveDoc` + `VaultWriter` |
| Importar archivo(s) | Copia al vault; valida tamaño/tipo; guarda en índice; reporta rechazados | `dialog.open` + `writeAtomic` |
| Importar carpeta completa | Recurse con exclusión de `.git`, `.obsidian`, `.DS_Store`, `.my-notes`; mapea a carpetas/notas | `dialog.open({directory:true})` + walk |
| Drag & drop | Desde SO o desde el árbol; mueve o importa según origen | eventos `drag/drop` + `writeAtomic`/`rename` |
| Mover | Cambia `relPath`; actualiza `files-index`; preserva `fileId` | `rename` atómico en el mismo filesystem; si cruza dispositivos, `copy`+verify+delete con confirmación |
| Copiar | Duplica archivo con nuevo `fileId` y nombre único | `copy` |
| Renombrar | Cambia nombre manteniendo `fileId`; rechaza colisión y caracteres reservados | `rename` |
| Eliminar | Mueve a `.my-notes/trash/<timestamp>-<name>`; registra tombstone | `rename` (recuperable) |
| Restaurar | Devuelve desde trash a la ruta original o a la raíz si hay colisión | `rename` |
| Abrir en pestaña | `page` abre editor; `pdf` abre visor; otros abren visor/índice | Store `useTabs` (RW-08) |
| Abrir con app externa | `opener.openPath(absPath)`; en web `openExternal(url)` | `PlatformAdapter.openExternal` |
| Mostrar ubicación en explorador nativo | `opener.revealItemInDir(absPath)` | `PlatformAdapter.revealInOs` |
| Vincular por wikilink | Insertar `[[title]]` / `[[path|label]]`; resolver por id o por título al importar | `WikiLink` + índice `links` |
| Detectar cambios externos | `watchImmediate` + debounce + hash; actualiza índice, abre conflicto si `.md` cambia externamente | `VaultWatcher` |
| Actualizar índices | Reindexar search/links/archivos al cambiar | `replaceSearchRows`, `replaceLinkRows`, `files` upsert |
| Mostrar metadatos | Tamaño, MIME, hash, fechas, ruta, referencias desde notas | `files-index` + Inspector |
| Buscar archivos/carpetas | Por nombre, ruta, extensión, MIME, contenido de texto/PDF indexado | `Search Engine` (RW-08) |

## 6. Controles de seguridad

| Riesgo | Control |
| --- | --- |
| **Path traversal** | Resolver toda ruta relativa contra `vaultRoot` con normalización y verificación de que el resultado está dentro del root; rechazar `..`, `\\`, `\0`, rutas absolutas y unidades Windows; validar cada segmento (lista blanca/servidores de nombres). En Tauri, además, el scope de capabilities limita las rutas permitidas. Test unitario obligatorio con casos maliciosos. |
| **Enlaces simbólicos** | Al listar/importar, detectar symlinks (`stat`/`lstat` expuesto por FS) y no seguirlos por defecto; si el destino real escapa del vault, rechazar; nunca escribir a través de un symlink. Los archivos importados se copian, no se enlazan. |
| **Permisos** | Tauri: solo permisos `fs` acotados al vault + `dialog` + `opener` + keychain; sin `shell` genérico. Web: sin acceso a FS salvo File System Access API otorgada por el usuario. |
| **Colisiones de nombres** | Si el destino existe y no es el mismo archivo (`sha256` distinto), no sobrescribir: pedir confirmación o generar `nombre (2).ext`. Renombrar/mover nunca pisa silenciosamente. |
| **Escrituras atómicas** | Escribir `<destino>.tmp-<uuid>`, verificar tamaño/hash, `rename` al destino; limpiar temporales huérfanos al iniciar. Nunca escribir directamente sobre el archivo final. |
| **Archivos temporales** | Prefijo reservado `.tmp-` dentro de la carpeta destino; ignorados por watcher/índice; barrido al startup (más de 24 h → borrar). |
| **Archivos grandes** | Límite configurable; lectura streaming/chunks para copiar; no cargar en memoria para listar; PDF vía rango si está disponible (ver `PDF_ENGINE_DESIGN.md`). |
| **Modificaciones concurrentes** | Comparar hash antes de escribir; si cambió desde que se abrió → conflicto con opciones (recargar / sobrescribir confirmado / guardar copia). Lock por ruta en memoria; escritura serializada. |
| **Bucles de sincronización** | Watcher ignora eventos cuyo hash coincide con `lastKnownHash` escrito por la app; escrituras debounced y serializadas; journal de escrituras con timestamp y hash. |
| **Eliminaciones accidentales** | Toda eliminación del explorador va a trash recuperable; nunca `rm` recursivo directo; confirmación que nombre el elemento; purga permanente solo desde trash y con confirmación. |
| **Archivos maliciosos** | No ejecutar nada del vault; SVG/HTML/PDF se tratan como no confiables (ver `SECURITY_ARCHITECTURE.md`); abrir con app externa es una acción explícita del usuario; validación de tamaño y nombre. |

## 7. UI propuesta (incremental)

1. **Panel izquierdo con dos pestañas:** `Library` (árbol actual) y `Files` (explorador del vault).
   El árbol actual no se elimina.
2. **Barra del explorador:** botón nueva nota, nueva carpeta, importar archivo, importar carpeta,
   buscar/filtrar, toggle de ocultos.
3. **Árbol de archivos:** iconos por tipo, selección, doble clic abre en pestaña, menú contextual
   (renombrar, mover, copiar, eliminar, restaurar, revelar en SO, abrir externo, copiar ruta,
   copiar wikilink), drag & drop para mover dentro del vault.
4. **Inspector:** metadatos del archivo seleccionado (ruta relativa, tamaño, MIME, hash, modificado,
   notas/referencias que lo citan).
5. **Estado vacío:** si la app corre en web sin FS, el explorador se muestra deshabilitado con
   explicación ("File vault requires the desktop app or a Chromium browser with File System Access
   API") y botón para importar/exportar.

## 8. Pruebas previstas (RW-02/RW-03)

- Unitarias de `VaultFileSystem` con filesystem en memoria (operaciones, hashes, colisiones,
  atomicidad, rechazo de paths inválidos y symlinks).
- Integración Tauri (manual/automatizada si hay WebDriver) de creación/movimiento/renombre/borrado/
  restauración y watch de cambios externos.
- Regresión: todos los tests actuales (360) siguen verdes; import/export Markdown sigue funcionando.
- Seguridad: casos de path traversal (`../`, `..%2f`, absolutos, NUL, Windows reserved names),
  symlink fuera del vault, archivo > límite, nombre > 200 chars.
- Recuperación: matar la app durante una escritura → el archivo previo queda íntegro y el `.tmp`
  se limpia al reiniciar.

## 9. Decisiones pendientes

- Ruta por defecto del vault (ver `STORAGE_ARCHITECTURE.md` §9).
- Tamaño máximo de archivo y extensiones permitidas en la primera versión.
- Si los `.md` del vault se editan en la app como proyección del JSON o si se permite edición
  Markdown directa (se propone proyección + reimportación explícita con reporte de pérdida).
- Si se habilita `File System Access API` en web o se mantiene solo IndexedDB en web.
