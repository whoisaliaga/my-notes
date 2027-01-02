# ADR-0004 — Almacenamiento de anotaciones PDF

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-06. **Fase prevista de implementación:** RW-05 (visor en RW-04).
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `PDF_ENGINE_DESIGN.md` §5, ADR-0002, ADR-0003, ADR-0005

## Contexto

Las anotaciones científicas (resaltados, subrayados, comentarios, vínculos a notas) deben ser
no destructivas, estables ante renombre/movimiento/sincronización y recuperables. Se pidieron
evaluar cuatro estrategias: modificar el PDF, sidecar, base estructurada, híbrida.

## Decisión

Se adopta la **estrategia híbrida**:

1. **Canónico portable:** sidecar JSON en el vault
   `<vault>/.my-notes/annotations/<fileId>.json` con:
   ```json
   {
     "schemaVersion": 1,
     "fileId": "<uuid>",
     "pdfSha256": "<sha256 del PDF anotado>",
     "annotations": [
       {
         "id": "<uuid>",
         "fileId": "<uuid>",
         "pdfSha256": "<sha256>",
         "page": 12,
         "kind": "highlight",
         "color": "#fde047",
         "rects": [{"x":0.1,"y":0.2,"w":0.3,"h":0.02}],
         "textQuote": "texto citado",
         "prefix": "…",
         "suffix": "…",
         "comment": "…",
         "noteItemId": null,
         "createdAt": 0,
         "updatedAt": 0,
         "stale": false
       }
     ]
   }
   ```
2. **Caché/índice:** tabla Dexie `pdfAnnotations` (`id, fileId, page, kind, updatedAt`) para
   consultas rápidas, contadores y búsqueda.
3. **No destructivo por defecto:** nunca se modifica el PDF original; el hash del archivo se
   conserva. Exportar marcas al PDF (anotaciones estándar) queda fuera del alcance inicial y
   requeriría acción explícita.
4. **Identidad y anclaje:** `fileId` (ADR-0003) identifica el documento; `pdfSha256` y el ancla
   textual (`textQuote`+`prefix`+`suffix`) permiten detectar si el PDF cambió y reanclar o marcar
   `stale`.
5. **Ciclo de vida:**
   - renombrar/mover el PDF → `fileId` no cambia, anotaciones intactas;
   - reemplazar por otra versión con el mismo `fileId` → se reancla; no se borran; las no
     encontradas quedan `stale: true` y visibles para revisión;
   - eliminar PDF → el sidecar va a trash junto con el archivo (recuperable);
   - sync → el sidecar viaja con el vault; si llegan desincronizados se reporta divergencia.
6. **Exportación:** Markdown (por página: cita + color + texto + comentario) y JSON; insertable
   en una nota.

## Alternativas consideradas

| Alternativa | Por qué no como fuente principal |
| --- | --- |
| Modificar el PDF directamente | Destructivo, invalida firmas y hashes, difícil de mergear/sincronizar, riesgo de corrupción; complica el rollback. |
| Solo archivo sidecar | Es la base canónica, pero sin índice en Dexa la UI sería lenta para muchas anotaciones; se complementa con caché. |
| Solo base estructurada (Dexie) | No es portable ni reconstruible tras perder el perfil del webview; se complementa con sidecar. |
| **Híbrida (elegida)** | Portable + consultable + no destructiva + recuperable. |

## Consecuencias

- Necesita prueba de anclaje/reanclaje y de exportación; complejidad moderada.
- El sidecar debe validarse con Zod al leer (schemaVersion 1).
- La sincronización debe incluir `.my-notes/annotations/` (vault completo).

## Evidencia

- No hay anotaciones hoy (`grep` de `pdfjs` sin coincidencias; `validation.ts:171` solo valida PDF como asset).
- El layout de vault y `fileId` están definidos en ADR-0002/ADR-0003.

## Seguimiento

- Implementar en RW-05 (PDF-03/04) con tests de renombre/reemplazo/reanclaje.
- Decisión pendiente: colores y atajos por defecto; OCR.

## Anexo RW-01.0 — recomendaciones registradas

- **D-06** (`ARCHITECTURE_DECISION_REGISTER.md`): confirmar anotaciones no destructivas, sidecar
  JSON durable, Dexie como índice, identidad documental estable, referencias a páginas y
  posiciones, preservación del PDF original y OCR fuera del alcance inicial. Estado: **ACCEPTED**
  (2027-01-02); implementación prevista RW-05.
