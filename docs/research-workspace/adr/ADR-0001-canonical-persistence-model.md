# ADR-0001 — Modelo de persistencia canónica

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-01 (Alternativa C híbrida). **Fase prevista de implementación:** RW-02.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `STORAGE_ARCHITECTURE.md`, ADR-0002, ADR-0003,
  `docs/architecture.md` (ADR-3, ADR-7), `src/data/db.ts`, `src/domain/markdown.ts`

## Contexto

El proyecto tiene hoy IndexedDB/Dexie como único sistema de registro (`docs/architecture.md:117`,
ADR-3), con documentos ProseMirror/Tiptap JSON (`src/domain/types.ts:88-104`) validados por
allow-list (`src/domain/validation.ts:58-92`). El propietario quiere incorporar un vault de
archivos reales compatible con Obsidian y sincronizable con Google Drive además de GitHub.

La pregunta central es qué formato es canónico para las notas:

- **Markdown** es interoperable, pero la proyección actual es lossy: `src/domain/markdown.ts`
  descarta color/fuente/tamaño/interlineado (líneas 76-82), ancho/alineación de imagen
  (líneas 112-126), título de callout (líneas 220-221), aplana definiciones (líneas 251-256),
  convierte toggle blocks en `<details>` HTML (líneas 238-249), y el importador
  `src/domain/markdownImport.ts` descarta HTML crudo (`RAW_HTML_NOTE`), no importa `$…$`
  inline ni assets que no sean imágenes.
- **ProseMirror JSON** conserva todo y ya tiene validación, hashing canónico
  (`src/domain/hash.ts`: `canonicalStringify`, `contentHashOf`) y tests.

## Decisión

1. **El JSON ProseMirror/Tiptap sigue siendo el formato canónico del contenido de las notas**
   (blocks, marks, attrs), validado por `validateDoc`.
2. **El vault en disco es la fuente durable de verdad** del contenido canónico de notas y
   archivos: cada página se persiste como `.my-notes/docs/<itemId>.json` (mismo esquema que el
   repo: `{schemaVersion, id, title, tags, hash, doc}`) y se materializa una proyección legible
   `notes/**/*.md` generada por `renderMarkdown`.
3. **IndexedDB/Dexie sigue siendo el store operativo e índice** (búsqueda, links, estado de UI,
   caché de documentos) y debe poder reconstruirse desde el vault.
4. **Los metadatos** de libreta/árbol viven en `.my-notes/notebooks/<notebookId>.json` (mismo
   layout que `notebook.json` v2 de `src/domain/layout.ts`) y su caché en Dexie.
5. **Binarios y documentos de usuario** son canónicos en el sistema de archivos
   (`assets/`, `files/`) con identidad estable (ADR-0003).
6. **Los índices** (`search`, `links`, extracción PDF) son derivados y reconstruibles.
7. **Credenciales/tokens OAuth** viven exclusivamente en el keychain del SO (desktop) o memoria
   (web); nunca en Dexie, vault, backup o repo.
8. Ninguna edición externa del `.md` reemplaza silenciosamente el JSON: se detecta por hash y
   requiere decisión explícita si difiere.

## Alternativas consideradas

| Alternativa | Motivo de descarte / adopción |
| --- | --- |
| A — Markdown como fuente de verdad | Descartada como fuente única: pérdida demostrada de atributos del editor (`markdown.ts`, §4 de `STORAGE_ARCHITECTURE.md`), round-trip no idempotente, incompatibilidad con Tiptap. |
| B — IndexedDB como única fuente de verdad | Descartada como objetivo final: el trabajo queda atado al perfil del webview; no cumple portabilidad/vault/Obsidian. |
| **C — Híbrida por entidad** | **Adoptada**: JSON canónico + `.md` materializado en vault; binarios en disco; Dexie como índice/caché; keychain para secretos. |

## Consecuencias

- **Positivas:** se preservan todas las capacidades del editor y sus 360 tests; el vault es
  portable y reconstruible; los binarios se mantienen como archivos reales; Google Drive y GitHub
  pueden operar sobre archivos.
- **Negativas / costos:** doble representación por nota (JSON + MD) que debe mantenerse
  consistente; más lógica de reconciliación y watcher; la escritura debe ser atómica; la web sin
  filesystem queda degradada (solo IndexedDB).
- **Riesgos:** divergencia JSON/MD (R-02), pérdida en migración (R-01). Mitigaciones en
  `STORAGE_ARCHITECTURE.md` §7 y `RISK_REGISTER.md`.

## Evidencia

- `src/domain/markdown.ts:64-73,102-115,204-205,212-222,227-232` (proyección lossy).
- `src/domain/markdownImport.ts` (`RAW_HTML_NOTE`, `blockMathFrom`, cases sin callout/toggle/
  definition/footnote).
- `src/domain/validation.ts:58-92` (allow-list de nodos).
- `src/domain/hash.ts` (hashing canónico).
- `src/data/db.ts:51-89` (esquema Dexie v1/v2).

## Seguimiento

- Aprobación del propietario antes de RW-02.
- Implementación del manifiesto y validación de integridad en RW-02; tests de round-trip vault →
  Dexie → vault.

## Anexo RW-01.0 — recomendaciones registradas

- **D-01** (`ARCHITECTURE_DECISION_REGISTER.md`): se registra Alternativa C (híbrida) como
  recomendación: ProseMirror JSON canónico para notas; persistencia durable en el vault local de
  escritorio; Markdown como proyección portable e interoperable; binarios en el sistema de
  archivos; Dexie como índice y caché reconstruible en desktop; IndexedDB como almacenamiento
  persistente de la versión web mientras corresponda; credenciales en el almacén seguro del SO;
  migraciones reversibles y verificadas; evitar múltiples fuentes de verdad independientes para
  una misma entidad.
- Estado: **ACCEPTED** (2027-01-02) por aprobación explícita del propietario en RW-01.1. Restricciones: la implementación se difiere a RW-02; esta decisión no autoriza todavía cambios de código en RW-01.1.
