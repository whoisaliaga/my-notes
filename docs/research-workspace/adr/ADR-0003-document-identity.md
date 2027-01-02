# ADR-0003 — Identidad de documentos y archivos

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-01 y D-03. **Fase prevista de implementación:** RW-02 y RW-03.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `STORAGE_ARCHITECTURE.md` §6, `FILE_MANAGEMENT_DESIGN.md`,
  `PDF_ENGINE_DESIGN.md`, ADR-0002, ADR-0004

## Contexto

Al incorporar un vault real, los archivos y carpetas tienen rutas mutables (renombrar, mover,
reorganizar en Obsidian o en el sistemas operativo). Las anotaciones, referencias bibliográficas y
wikilinks no deben romperse cuando cambia una ruta. Hoy existen identidades estables para
notebooks/items (`newId()` en `src/domain/id.ts`), assets (`Asset.id` + hash) y referencias por
`assetId` dentro de los documentos (`src/editor/nodes/PkmsImage.tsx`, `FileAttachment.tsx`).

## Decisión

1. **Notas y capítulos:** `Item.id` (UUID de `newId()`) es la identidad estable; la ruta del vault
   (`notes/...`) es derivada y puede cambiar. Los wikilinks dentro del JSON referencian
   `targetItemId`; en la proyección `.md` se resuelven a la ruta actual en el momento de
   materializar (`resolveWikiLink` en `src/domain/layout.ts:129-132`).
2. **Assets embebidos en notas:** se conserva `assetId` + `hash` SHA-256; la ruta en
   `assets/` deriva del nombre/hash (`assetRepoPath`, `src/domain/layout.ts:80-88`).
3. **Archivos del vault:** se introduce `fileId` (UUID nuevo) como identidad estable.
   `files-index.json` y la tabla `files` mapean `fileId ↔ relPath`, `sha256`, `mime`, `size`,
   timestamps. La ruta nunca es identidad.
4. **Referencias bibliográficas:** `reference.id` UUID local; `doi`/`bibtexKey` son claves de
   negocio únicas cuando existen. Las citas en el documento guardan `refIds`, no metadata
   duplicada.
5. **Anotaciones PDF:** `annotation.id` UUID; referencian `fileId` (identidad del documento) y
   además `pdfSha256` + `page` + `textQuote`/`prefix`/`suffix` como anclas para detectar
   versiones distintas.
6. **Reemplazo de contenido:** si un mismo `fileId` cambia de contenido (nuevo `sha256`), los
   vínculos se conservan; las anotaciones se reanclan y las que fallan se marcan `stale`, nunca
   se borran automáticamente.
7. **Duplicados/colisiones:** al copiar o importar un archivo con distinto contenido en la misma
   ruta, se genera un nombre único (`nombre (2).ext`) y un nuevo `fileId`; nunca se sobrescribe.

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| Usar la ruta del archivo como identidad | Descartada: rompe vínculos al renombrar/mover, especialmente con Drive/Obsidian. |
| Usar solo `sha256` como identidad | Descartada como identidad primaria: dos PDFs con mismo contenido podrían ser objetos distintos, y al editar/anotar el hash referencia el contenido, no el documento; se usa como ancla adicional. |
| **UUID local + ruta como atributo (+ hash de contenido)** | **Adoptada**: `itemId`, `assetId`, `fileId`, `reference.id`, `annotation.id`. |

## Consecuencias

- `files-index.json` debe mantenerse consistente con el filesystem (reconciliación por watcher y
  al iniciar).
- Los `.md` pueden regenerarse siempre desde el JSON canónico y la identidad de los items.
- Hay que validar que `files-index.json` no se corrompa (Zod + backup).

## Evidencia

- `src/domain/id.ts` (`newId`), `src/data/assets.ts:39-63` (dedupe por hash, `Asset.id`),
  `src/editor/nodes/PkmsImage.tsx`/`FileAttachment.tsx` (referencia por `assetId`),
  `src/domain/layout.ts:80-88` (`assetRepoPath`), `src/domain/types.ts:57-87` (`Item.id`).

## Seguimiento

- Implementar `files-index.json` y `fileId` en RW-02/RW-03; tests de renombre/movimiento con
  anotaciones y referencias en RW-05/RW-06.

## Anexo RW-01.0 — recomendaciones registradas

- **D-03** (`ARCHITECTURE_DECISION_REGISTER.md`): los documentos usan UUID estables
  (`newId()` / `crypto.randomUUID()` en `src/domain/id.ts`), independientes de la ruta; la ruta en
  el vault es un atributo mutable. Estado: **ACCEPTED** (2027-01-02); implementación prevista RW-02/RW-03.
