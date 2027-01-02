# ADR-0002 — Diseño del vault local

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-01 y D-03. **Fase prevista de implementación:** RW-02 (explorador en RW-03).
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `STORAGE_ARCHITECTURE.md`, `FILE_MANAGEMENT_DESIGN.md`, ADR-0001,
  ADR-0003, ADR-0008

## Contexto

Se requiere "incorporar un vault de archivos reales" y un explorador de archivos, manteniendo las
funcionalidades existentes y permitiendo Google Drive y GitHub. Tres alternativas se pidieron
evaluar: A (Markdown fuente de verdad), B (IndexedDB fuente de verdad), C (híbrida por tipo de
entidad).

## Decisión

Se adopta la **Alternativa C (híbrida)** con este layout de vault:

```
<vault>/
  .my-notes/
    manifest.json                 # vaultSchemaVersion:1, app, createdAt, notebooks[], integrity
    notebooks/<notebookId>.json   # metadata + árbol (layout notebook.json v2)
    docs/<itemId>.json            # página canónica {schemaVersion:1,id,title,tags,hash,doc}
    annotations/<fileId>.json     # anotaciones PDF (ADR-0004)
    files-index.json              # fileId -> {relPath,size,sha256,mime,createdAt,updatedAt}
    trash/                           # papelera recuperable
    backups/                        # snapshots previos a migraciones
  notes/<notebook-slug>/<chapter-slug>/<page-slug>.md   # proyección legible
  assets/<name>-<hash8>.<ext>                           # assets embebidos
  files/<carpetas del usuario>/...                      # documentos reales
```

Reglas:
- El vault es una carpeta elegida/confirmada por el usuario; la app nunca adopta una carpeta no
  vacía sin confirmación.
- `writeAtomic` escribe `<destino>.tmp-<uuid>`, verifica SHA-256 y renombra; luego actualiza
  `manifest.json`/`files-index.json`.
- El watcher ignora los hashes que la propia app escribió (anti-loop).
- "Eliminar" mueve a `.my-notes/trash/`; la purga requiere confirmación explícita.
- Los paths se validan por segmento contra `isSafeRepoPath` (`src/domain/validation.ts:275-280`) y
  reglas de nombres; nunca se sigue un symlink fuera del vault.
- Los `.md` son proyecciones; ediciones externas sobre ellos se importan con
  `markdownToDoc` y pueden abrir un conflicto si habría pérdida.
- La web sin sistema de archivos continúa con IndexedDB y muestra el vault como no disponible
  (progressive enhancement, ADR-0008).

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| A — Markdown fuente de verdad | Descartada: pérdida de fidelidad de Tiptap y round-trip no idempotente; migración muy alta. |
| B — IndexedDB fuente de verdad, filesystem espejo | Se conserva como fallback/degradación web, pero no se adopta como objetivo: el trabajo seguiría dependiendo del perfil del webview y no sería reconstruible desde disco. |
| **C — Híbrida** | **Adoptada**: JSON canónico en vault + `.md` legible + binarios reales; Dexie como índice/caché; keychain para secretos. |

Comparación completa de criterios en `STORAGE_ARCHITECTURE.md` §3.

## Consecuencias

- **Positivas:** portabilidad, interoperabilidad de lectura con Obsidian, recuperación desde disco,
  compatible con Google Drive/GitHub, fidelidad total del editor.
- **Negativas:** doble escritura por nota; watcher y reconciliación; migración y validación;
  permisos Tauri a ampliar con scopes mínimos.
- **Mitigaciones:** manifiesto con hashes; escritura atómica; escritor único; tests de
  parent/traversal/symlink; backup previo; rollback por feature flag.

## Requisitos de plataforma

- Tauri 2 con `@tauri-apps/plugin-fs` (incluye `watch`/`watchImmediate`; API con scope y protección
  contra path traversal: https://v2.tauri.app/plugin/file-system/), `plugin-dialog`,
  `plugin-opener`.
- Capabilities acotadas al vault; no `fs:default` sobre `$HOME`.
- Web: `File System Access API` solo opcional en Chromium.

## Seguimiento

- Decidir ruta por defecto, frontmatter en `.md`, y frecuencia de materialización (RW-01/02).
- Implementación y tests en RW-02, explorador en RW-03.

## Anexo RW-01.0 — recomendaciones registradas

- **D-01** (`ARCHITECTURE_DECISION_REGISTER.md`): Alternativa C (híbrida) como modelo de
  almacenamiento propuesto (ver ADR-0001).
- **D-03**: valores iniciales propuestos para la configuración del vault:
  - ruta sugerida `~/Documents/ResearchWorkspace/`, configurable por el usuario;
  - UUID estables para documentos (ver ADR-0003);
  - frontmatter YAML en la proyección Markdown (`notes/**/*.md`);
  - debounce inicial de autoguardado/materialización al vault de 1 segundo (el autosave actual
    del editor es de 800 ms, `src/state/workspace.ts:128` (`AUTOSAVE_DELAY_MS = 800`));
  - escrituras atómicas (`.tmp` + SHA-256 + rename);
  - flush de cambios pendientes al cerrar o cambiar de documento;
  - validación SHA-256 cuando corresponda;
  - recuperación ante fallos;
  - backups previos a migraciones.
  - La cadencia definitiva se valida con pruebas de rendimiento y recuperación en RW-02; no se
    implementa el vault en RW-01.0.
- Estado: **ACCEPTED** (2027-01-02) por aprobación explícita del propietario en RW-01.1. Restricciones: los parámetros de rendimiento y la cadencia de escritura se validan en RW-02; no se implementa el vault en RW-01.1.
