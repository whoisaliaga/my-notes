# PDF Research Engine — Visor y anotador PDF

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.4 PDF Research Engine · **Fases:** RW-04 (PDF-01/02), RW-05 (PDF-03), RW-08/RW-10
(PDF-04).
**ADR relacionado:** ADR-0004 (almacenamiento de anotaciones PDF).

## 1. Punto de partida verificado

- No existe visor PDF ni dependencia `pdfjs-dist` (`grep` sin coincidencias en `src` y
  `package.json`).
- Existe el nodo `fileAttachment` (`src/editor/nodes/FileAttachment.tsx`) y el asset PDF
  (`application/pdf`, máximo 25 MB, `src/domain/validation.ts:171`), referenciado por `assetId`.
- La exportación a PDF de notas usa el pipeline de impresión del navegador (`ExportDialog.tsx`,
  `printPage`); eso es otra cosa: exportar notas a PDF, no leer PDFs científicos.
- El webview de escritorio es WebKitGTK (Tauri 2); la web corre en navegadores modernos.
- El vault de archivos (RW-02/03) proveerá acceso a PDFs reales por ruta relativa; en web se
  usará el asset en IndexedDB o `File` seleccionado por el usuario.

## 2. Tecnología: PDF.js

Se adopta **Mozilla PDF.js** (`pdfjs-dist`) como motor de renderizado y parsing, ejecutado en un
Web Worker:

- `getDocument({ data, cMapUrl?, cMapPacked?, standardFontDataUrl?, disableAutoFetch?,
  disableStream? })` para cargar el documento.
- `GlobalWorkerOptions.workerSrc` apunta a un worker empaquetado localmente (nunca CDN: la app
  debe funcionar offline y la CSP es `self`).
- Render por página: `page.getViewport({ scale, rotation })` y `page.render({ canvasContext,
  viewport })` sobre `<canvas>`; capa de texto separada con `page.getTextContent()` para
  selección/copia y búsqueda.
- Outline: `doc.getOutline()`; metadatos: `doc.getMetadata()`.
- Enlace oficial: https://mozilla.github.io/pdf.js/ (docs: https://mozilla.github.io/pdf.js/api/).

**Consideraciones de CSP:** la web ya declara `worker-src 'self' blob:`
(`next.config.ts:23`). El `tauri.conf.json` no declara `worker-src`; con `default-src 'self'`
un worker del propio origen está permitido, pero si PDF.js necesita fallback blob se deberá
agregar `worker-src 'self' blob:` y verificar. Cualquier cambio de CSP debe hacerse en **ambos**
archivos (`next.config.ts` y `src-tauri/tauri.conf.json`).

## 3. Arquitectura del módulo

```
src/pdf/
  pdfWorker.ts        # carga y configuración del worker local
  loadDocument.ts    # abre Uint8Array/Blob/url local; gestiona Destroyable document
  types.ts             # PdfDocumentRef, PdfPageViewport, PdfAnnotation
  annotations.ts      # modelo puro de anotaciones, anclas, exportación
  annotationStore.ts  # sidecar JSON + tabla Dexie (cache)
  textIndex.ts        # extracción de texto por página → índice de búsqueda
  PdfViewer.tsx      # visor (toolbar, canvas, text layer, thumbnails, outline)
  PdfAnnotationLayer.tsx
  PdfThumbnails.tsx
```

Dependencias: `src/platform/fs` (lectura de bytes del vault), `src/data` (anotaciones, índice),
`src/editor` (insertar cita/extracto en una nota), `src/ui` (pestaña/panel).

## 4. Implementación incremental

### PDF-01 — Visualización básica

| Requisito | Diseño |
| --- | --- |
| Apertura de PDF local | Desde el explorador (ruta del vault), desde un nodo `fileAttachment` (assetId), o `dialog.open` en desktop / `<input type=file>` en web. Lectura en bytes y validación de cabecera `%PDF-` |
| Renderizado de páginas | `<canvas>` por página visible; render diferido con `IntersectionObserver`; cola de render serializada (1–2 páginas a la vez) |
| Navegación | Página anterior/siguiente, ir a página, scroll continuo, índice (outline) del PDF; siguiente/anterior en índice |
| Zoom | `scale` configurable (ajustar ancho, 50%–400%, +/-), recálculo dpr acotado (`Math.min(devicePixelRatio, 2)`) |
| Rotación | 0/90/180/270 por página o global (`viewport.rotation`) |
| Pantalla completa | API Fullscreen del elemento contenedor |
| Miniaturas | Render de baja resolución en `requestIdleCallback`/cola aparte, con caché LRU |
| Índice documental | `getOutline()` → árbol navegable; click → página destino |
| Última página leída | Persistida por `fileId` en Dexie (`pdfReadingState` o campo en `files`): `{fileId, lastPage, lastScrollTop, zoom, rotation, updatedAt}` |

### PDF-02 — Herramientas de lectura

| Requisito | Diseño |
| --- | --- |
| Búsqueda de texto | Extracción con `getTextContent()` por página (cacheada) y búsqueda con `containsFolded`/índice; resultados con página + contexto; siguiente/anterior resalta coincidencias |
| Selección de texto | Text layer DOM encima del canvas; `getSelection()` normalizado |
| Copia de fragmentos | Copiar selección al portapapeles; acción "Copiar como cita" (referencia + página) |
| Marcadores | Marcadores de la app sobre página (independientes del outline del PDF), con etiqueta y color; lista en panel lateral |
| Modo de lectura | Ocultar toolbar/panel, ajustar ancho, tema; atajos de teclado |
| Pantalla dividida | Layout con PDF a la izquierda y nota/panel de notas a la derecha (misma pestaña o split) |
| Enlaces a páginas específicas | Esquema de link interno `my-notes://file/<fileId>?page=N` en notas y `[[archivo#page=N]]`; al hacer clic abre el visor en esa página |

### PDF-03 — Anotaciones científicas

| Requisito | Diseño |
| --- | --- |
| Resaltado por colores | Selección de texto → rectángulos de la selección (`Range.getClientRects()` relativos al canvas) + color (amarillo/verde/rosa/azul, configurable) |
| Subrayado | Mismo rectángulo, estilo underline |
| Comentarios | Nota libre asociada a la anotación (panel lateral) |
| Notas vinculadas | `noteItemId`: vínculo a una nota del workspace; acción "Crear nota de la selección" (crea página con cita del PDF + texto) o "Vincular nota existente" |
| Identificadores estables | `annotation.id` UUID generado al crear; nunca se reasigna al mover/renombrar |
| Referencias al documento y página | `fileId`, `pdfSha256`, `page` (1-based), `label`; en la UI: "p. 12" |
| Exportación de anotaciones | Markdown (por documento: cita + lista de anotaciones con página, color, texto citado y comentario) y JSON; copiar al portapapeles o insertar en una nota |

### PDF-04 — Procesamiento avanzado

- Extracción de texto completa por página → tabla de índice de búsqueda (permite buscar dentro
  del PDF desde la búsqueda global).
- OCR opcional (solo si el PDF no tiene capa de texto): evaluar `tesseract.js` en worker, como
  fase separada y no como dependencia inicial; requiere decisión del propietario por tamaño de
  bundle y rendimiento.
- Metadatos bibliográficos: leer `getMetadata()` (Info + XMP) y ofrecer "Crear referencia desde
  PDF" que precarga el formulario de referencia (título, autores, año, DOI si existe).
- Integración futura con IA (RW-10): enviar páginas/extractos solo con consentimiento explícito.

## 5. Almacenamiento de anotaciones

Alternativas evaluadas:

| Opción | Ventajas | Desventajas | Veredicto |
| --- | --- | --- | --- |
| 1. Modificar el PDF directamente | una sola fuente; otros lectores ven las anotaciones | destructivo, cambia el hash, rompe firma/integridad, difícil de mergear, riesgo alto de corrupción | **No** por defecto |
| 2. Archivos sidecar | simples, portables, versionables, sync-friendly, no tocan el original | requiere asociación por identidad, no lo ven otros visores, posible desalineación si cambia el PDF | **Sí, canónico** de anotaciones de la app |
| 3. Base de datos estructurada | consultas rápidas, integridad transaccional | dependiente del perfil/IndexedDB, no portable por sí sola | **Sí, caché/índice** |
| 4. Estratégia híbrida (RECOMENDADA) | sidecar JSON canónico + Dexie como caché + export opcional a anotaciones estándar PDF como acción explícita | más código | **Adoptar (ADR-0004)** |

### 5.1 Modelo de anotación

```ts
export interface PdfAnnotation {
  id: string;                  // UUID estable
  fileId: string;              // identidad del documento en el vault (ADR-0003)
  pdfSha256: string;           // hash del PDF al momento de anotar
  page: number;                // 1-based
  kind: "highlight" | "underline" | "comment";
  color: string;               // p.ej. "#fde047"
  rects: { x: number; y: number; w: number; h: number }[]; // en coordenadas normalizadas del viewport base de la página
  textQuote: string;           // texto seleccionado normalizado
  prefix?: string;             // contexto previo (para reanclar)
  suffix?: string;             // contexto posterior
  comment?: string;
  noteItemId?: string | null;  // nota vinculada (Item.id)
  createdAt: number;
  updatedAt: number;
  stale?: boolean;             // el hash del PDF cambió y el ancla no se encontró
}
```

- **Sidecar canónico:** `<vault>/.my-notes/annotations/<fileId>.json`
  `{ schemaVersion: 1, fileId, pdfSha256, annotations: PdfAnnotation[] }`.
- **Caché/índice:** tabla Dexie `pdfAnnotations` (`id, fileId, page, kind, updatedAt`) para
  consultas, contadores y búsqueda en la UI.
- **No destructivo:** el PDF original se conserva byte a byte; nunca se reescribe sin una acción
  explícita "Exportar anotaciones al PDF" (fuera del alcance inicial).

### 5.2 Ciclo de vida ante renombre, movimiento, sync o reemplazo

| Evento | Comportamiento |
| --- | --- |
| Renombrar o mover el PDF dentro del vault | La identidad es `fileId`, no la ruta. `files-index.json` actualiza `relPath`; las anotaciones no se tocan. El `.md` enlaza por `fileId`/ruta actualizada. |
| Sincronizar (Google Drive/GitHub) | El sidecar viaja junto al PDF dentro de `.my-notes/annotations/`; si llega solo el PDF y no el sidecar, se conservan las anotaciones locales y se marca divergencia para resolución. |
| Reemplazar por una versión distinta del mismo `fileId` | Se compara `sha256`; si cambia, no se borran anotaciones: se intenta reanclar por `textQuote`+`prefix`+`suffix` en la nueva versión; las que no se encuentren se marcan `stale: true` y se muestran como "no ancladas — revisar". |
| Archivo eliminado | Sus anotaciones pasan a trash junto con el archivo, recuperables; nunca se borran antes que el archivo. |
| Restaurar desde trash | Vuelven anotaciones por `fileId`. |

## 6. Rendimiento y memoria

Objetivos de diseño (a verificar con benchmarks en RW-04/05):

- **Worker dedicado** para parsing/renderizado: el hilo de UI no se bloquea.
- **Render diferido** solo de páginas visibles ± 1; cancelar tareas de render con `RenderTask.cancel()`
  al desmontar o cambiar de página; `page.cleanup()` y `doc.destroy()` al cerrar la pestaña.
- **Caché LRU de canvas/texto** con tope de memoria configurable (p. ej. 150–250 MB); las páginas
  fuera del tope se liberan y se re-renderizan.
- **DPR acotado** (máx. 2) y tamaño máximo de canvas por lado para evitar texturas enormes en
  WebKitGTK.
- **Carga por rango** si el origen lo permite (Tauri fs puede leer rangos de bytes; para PDF.js se
  evalúa `disableRange`/`rangeChunkSize` con un `RangeTransport` propio). Si se lee completo, el
  límite de tamaño se advierte al usuario.
- **Thumbnails** en cola de baja prioridad y caché separada.
- **Compatibilidad WebKitGTK:** verificar en el binario Tauri Linux; si hay problemas de DMABUF,
  la documentación existente ya prevé `GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1`
  (`docs/desktop.md`). El visor debe funcionar con `canvas` estándar.

## 7. Integración con notas y referencias

- Insertar cita en la nota: `[texto citado — Archivo.pdf, p. 12]` con link interno
  `my-notes://file/<fileId>?page=12` (o wiki link si se define sintaxis `[[archivo#page=12]]`).
- Referencia bibliográfica asociada: `reference.fileIds` incluye el `fileId`; desde el PDF se
  puede abrir la referencia y viceversa.
- Buscar en el workspace devuelve anotaciones y páginas del PDF (RW-08).
- Panel de anotaciones: lista por página, filtros por color/tipo, edición de comentarios, saltar
  a la página.

## 8. Pruebas previstas

- **Unitarias (puras):** normalización de rectángulos, reanclaje por quote/prefix/suffix,
  exportación Markdown de anotaciones, asociación por `fileId`/hash, migración de sidecar v1.
- **Integración:** PDF.js con PDFs fixture pequeños (texto, múltiple página, outline, sin texto);
  verificar extracción de texto, número de páginas, outline.
- **Seguridad:** PDF malformado/malicioso → error controlado sin crash; tamaño excesivo → mensaje;
  PDF con JavaScript embebido no se ejecuta (PDF.js no ejecuta JS de documentos).
- **Performance:** PDF de 100+ MB, 500+ páginas; medir tiempo a primer render, memoria, fluidez de
  scroll; documentar resultados reales (no inventar métricas).
- **Recuperación:** cerrar la pestaña con anotaciones guardadas → reabrir en la última página con
  las anotaciones intactas; renombrar/mover el PDF → anotaciones siguen visibles.

## 9. Decisiones pendientes

- Límite máximo de tamaño de PDF a abrir (p. ej. 500 MB) y si se lee completo en memoria o por
  rangos.
- Si se ofrece OCR en RW-04 o se posterga a RW-08.
- Si se exporta a anotaciones estándar del PDF en alguna versión (fuera del alcance inicial).
- Colores y atajos de anotación por defecto.
