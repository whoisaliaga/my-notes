# ADR-0005 — Arquitectura de sincronización multiproveedor

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-04. **Fase prevista de implementación:** RW-07.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `SYNC_ARCHITECTURE.md`, `GOOGLE_DRIVE_INTEGRATION.md`, ADR-0006,
  ADR-0007, `docs/sync-strategy.md`

## Contexto

La sincronización actual es específica de GitHub y no tiene interfaz de proveedor
(`src/sync/syncEngine.ts` usa `GitHubTransport` directamente; `syncNotebook` en línea 915). Se
requiere agregar Google Drive sin romper GitHub y sin permitir doble escritura que pierda datos.

## Decisión

1. Definir la interfaz `SyncProvider` (`src/sync/types.ts`):
   `id`, `loadAccount`, `disconnect`, `pull`,
   `push`, `resolveConflict`, `verifyIntegrity?`.
2. Mantener el motor GitHub existente **sin reescribirlo**, envuelto por `GitHubSyncProvider`.
   Las funciones actuales (`syncNotebook`, `resolveConflict`, `restorePageFromCommit`,
   `confirmPublicPublish`) y todos sus tests siguen siendo la implementación de GitHub.
3. Crear `GoogleDriveSyncProvider` implementando la misma interfaz, usando un transporte
   inyectado (`FakeGoogleDriveTransport` en tests, `GoogleDriveTransport` real).
4. Crear un `SyncCoordinator` único que:
   - serializa corridas (guard `inFlight`),
   - decide qué proveedor es dueño de cada ruta (`providerOwner`),
   - despacha pull/push a cada proveedor,
   - registra conflictos y exige resolución explícita,
   - actualiza `SyncStateRepository` (base hash, remoteId, pageToken, tombstones).
5. Persistir operaciones pendientes en una `OperationQueue` (tabla Dexie `syncOps`) con clave
   idempotente, estado, intentos y backoff exponencial con jitter.
6. Mantener `src/state/sync.ts` como capa de UI (no romper su API actual usada por
   `GitHubDialog.tsx`/`InspectorPanel.tsx`), agregando estado por proveedor.
7. Ningún proveedor sobrescribe un cambio divergente sin decisión del usuario; toda versión
   descartada queda recuperable (copia local/trash/historial).

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| Mantener GitHub acoplado y agregar llamadas Google Drive ad-hoc | Descartada: duplicaría lógica de conflictos/cola y haría imposible razonar sobre quién escribe qué. |
| Reescribir el motor GitHub sobre una base común nueva | Descartada: alto riesgo de regresión en 80+ tests de sync y en funcionalidad ya verificada. |
| **Interfaz + wrapper + coordinador** | **Adoptada**: preserva GitHub, agrega Drive y un punto único de verdad/coordinación. |

## Consecuencias

- La lógica de GitHub no se toca hasta tener tests de contrato que demuestren equivalencia.
- La regla de "escritor único por ruta" (ADR-0007) es el comportamiento inicial seguro; habilitar dos proveedores sobre el mismo archivo requiere coordinación adicional verificada.
- `OperationQueue` convivirá con el `outbox` actual hasta consolidarse (decisión de implementación en RW-07).

## Evidencia

- `src/sync/syncEngine.ts:915,1165,1301,1336`
- `src/state/sync.ts:24-31,69-71,108` (`manual`/`after-save`/`interval`, debounce 30 s, `inFlight`)
- `src/sync/githubTransport.ts:9` (`GITHUB_API_BASE`)
- `src/sync/syncEngine.test.ts` (28 tests), `src/state/sync.test.ts` (12 tests)

## Seguimiento

- Implementación en RW-07; tests de contrato antes de agregar Drive.

## Anexo RW-01.0 — recomendaciones registradas

- **D-04** (`ARCHITECTURE_DECISION_REGISTER.md`): GitHub orientado al versionado de notas y
  contenido textual; Google Drive orientado a documentos y archivos; escritor único por entidad o
  ruta inicialmente; prohibir doble sincronización no coordinada; mantener la integración GitHub
  existente; no confundir sincronización con backup. Estado: **ACCEPTED** (2027-01-02);
  implementación prevista RW-07.
