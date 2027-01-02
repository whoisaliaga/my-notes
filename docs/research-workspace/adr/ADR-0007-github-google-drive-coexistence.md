# ADR-0007 — Coexistencia entre GitHub y Google Drive

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-04. **Fase prevista de implementación:** RW-07.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `SYNC_ARCHITECTURE.md`, `GOOGLE_DRIVE_INTEGRATION.md`,
  ADR-0005, ADR-0006

## Contexto

La app ya sincroniza libretas con GitHub (push/pull de JSON canónico + proyección Markdown +
assets, detección de conflictos de tres vías, historial/restore, cola offline). Se agrega Google
Drive como sincronización documental. Ambos proveedores podrían tocar los mismos archivos si no
se define una regla.

## Decisión

1. **Reparto de responsabilidades:**
   - **GitHub:** versionado y sincronización de notas/contenido textual y proyección Markdown.
     Se conserva el layout actual (`notebook.json` v2, `*.json`, `*.md`, `assets/*`) y el motor
     existente.
   - **Google Drive:** sincronización de documentos y archivos del vault (PDFs, imágenes, `.bib`,
     `.ris`, `.docx`, `.zip`, etc.) y copia documental del vault.
2. **Regla de escritor único por ruta (comportamiento inicial seguro):** hasta contar con
   coordinación verificada entre ambos proveedores, cada archivo tiene un único `providerOwner`
   en `SyncStateRepository`. Por defecto:
   - notas de una libreta vinculada a GitHub → GitHub;
   - archivos/documentos del vault → Google Drive;
   - si un proveedor intenta escribir una ruta cuyo owner es otro → se rechaza/redirige y se
     informa, nunca se sobrescribe.
3. Si en el futuro se quiere que ambos proveedores sincronicen el mismo archivo, se deberá
   implementar una coordinación de doble base de sync (comparar bases de ambos) con tests de
   convergencia y conflicto; queda explícitamente fuera de RW-07.
4. **Separación de conceptos:** sincronización ≠ versionado ≠ backup.
   - GitHub da versionado de notas.
   - Drive replica archivos, pero no es un backup independiente: un borrado local se propaga.
   - El BackupArchive JSON + snapshot del vault sigue siendo el mecanismo de backup/restore.
5. **Historial y conflictos:** `ConflictRecord` se extiende con `providerId`/`remoteFileId`;
   la UI de conflictos distingue origen. Toda versión divergente se conserva hasta decisión
   definitiva.
6. Mejora de `backup.ts`: nueva versión de backup que incluya `links`, `syncState`, `conflicts`,
   `references`, `pdfAnnotations`, `files` (manteniendo lectura v1).

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| Ambos proveedores sincronizan todo el workspace sin coordinación | Rechazada: riesgo alto de sobrescritura silenciosa y bucles. |
| GitHub para todo (incluidos binarios) | Posible pero no deseado: los binarios grandes y documentos no son el objetivo declarado; Drive se pide explícitamente para documentos. |
| Deshabilitar GitHub al conectar Drive | Rechazada: el objetivo es preservar la integración existente. |
| **Reparto por tipo + escritor único por ruta + coordinador** | **Adoptada**: bajo riesgo, preserva GitHub y agrega Drive. |

## Consecuencias

- El usuario ve en la UI qué proveedor gestiona cada ruta.
- Sync de Drive no reemplaza al backup.
- Hay que mantener los tests de GitHub para asegurar que no se rompió nada.

## Evidencia

- `src/sync/syncEngine.ts`, `src/sync/githubTransport.ts`, `src/state/sync.ts`,
  `src/domain/types.ts:30-39` (`NotebookSyncLink`), `src/domain/types.ts:169-180` (`ConflictRecord`).
- `src/data/backup.ts` (`BackupArchive` v1).

## Seguimiento

- El propietario decide si acepta el reparto propuesto y si más adelante quiere doble escritor coordinado.

## Anexo RW-01.0 — recomendaciones registradas

- **D-04** (`ARCHITECTURE_DECISION_REGISTER.md`): se registra el reparto GitHub = versionado de
  notas/texto, Google Drive = documentos/archivos, escritor único por entidad/ruta inicialmente,
  prohibición de doble sincronización no coordinada, preservación de la integración GitHub
  existente y separación entre sincronización, versionado y backup. Estado: **ACCEPTED**
  (2027-01-02); implementación prevista RW-07.
