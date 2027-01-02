# Synchronization Architecture — GitHub + Google Drive en un mismo workspace

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.7 Synchronization Engine · **Fases:** RW-07 (abstracción + Drive) y mantenimiento en
RW-08..RW-11.
**ADRs:** ADR-0005 (arquitectura de sincronización), ADR-0007 (coexistencia GitHub/Google Drive).

## 1. Punto de partida verificado

- Motor actual específico de GitHub:
  - `src/sync/syncEngine.ts`: `syncNotebook` (línea 915), `resolveConflict` (1165),
    `restorePageFromCommit` (1301), `confirmPublicPublish` (1336). Usa `GitHubTransport`
    directamente.
  - Layout GitHub: `notebook.json` schemaVersion 2 con manifiesto de assets, `chapters/.../*.json`
    canónico, `*.md` proyección, `assets/*` (`src/domain/layout.ts`).
  - `src/state/sync.ts`: store de auto-sync (`manual` por defecto, `after-save` con debounce 30 s,
    `interval` default 5 min, listener `online`, guard `inFlight`, `SyncPhase`, `byNotebook`).
  - `src/sync/auth.ts` + `tokenStore.ts`: Device Flow de GitHub; token en keychain solo desktop
    (clave `github_token`), memoria en web.
  - `src/sync/importRepo.ts`: importa repos con `notebook.json` v1/v2 + páginas JSON o solo
    Markdown.
  - Tests: `syncEngine.test.ts` (28), `state/sync.test.ts` (12), `auth.test.ts` (11),
    `githubTransport.test.ts` (11), `importRepo.test.ts` (9), `tokenStore.test.ts` (7),
    `transportFactory.test.ts` (3).
- No hay abstracción de proveedores ni Google Drive (`grep` sin coincidencias).

## 2. Principios de la arquitectura objetivo

1. **Preservar GitHub:** el motor actual no se reescribe; se envuelve tras la interfaz
   `SyncProvider` conservando su comportamiento y sus tests.
2. **Un solo escritor por ruta:** por defecto ningún archivo del vault es escrito por dos
   proveedores independientes al mismo tiempo. Hasta tener una coordinación verificada, cada
   archivo pertenece a un provider (`providerOwners` en `SyncStateRepository`).
3. **Separación de conceptos:**
   - **Sincronización:** replicar el estado entre dispositivos/servicios y resolver divergencias.
   - **Versionado:** historial de commits (GitHub) para notas/texto/Markdown.
   - **Backup:** snapshot independiente y restaurable (BackupArchive JSON + copia del vault),
     aunque Drive/GitHub no estén disponibles.
4. **Nunca sobrescribir silenciosamente:** ante divergencia, conflicto explícito con recuperación
   de la versión descartada.
5. **Idempotencia y recuperación:** toda operación tiene clave idempotente, estado persistido y
   reintentos seguros tras crash.
6. **Sin credenciales fuera del keychain.**

## 3. Componentes propuestos

```
src/sync/
  types.ts                  # SyncProvider, SyncScope, PushPlan, PullResult, ConflictChoice...
  coordinator.ts            # SyncCoordinator: registro, scheduling, single-writer, conflict routing
  operationQueue.ts        # cola persistida (Dexie) de operaciones por provider
  syncStateRepository.ts   # estado por provider+archivo, tombstones, page tokens
  conflictResolver.ts      # decisiones keep-local / use-remote / keep-both + copias
  github/
    githubSyncProvider.ts  # adapta syncEngine.ts (no reimplementa)
    auth.ts                 # (re-export de src/sync/auth.ts)
    tokenStore.ts          # (re-export de src/sync/tokenStore.ts actual)
  googleDrive/
    googleDriveSyncProvider.ts
    auth.ts / transport.ts / resumableUpload.ts
  memoryTransport.ts       # (existente, para tests)
  importRepo.ts            # (existente)
```

### 3.1 Interfaces (orientativas, aprobables en RW-07)

```ts
export type ProviderId = "github" | "google-drive";
export type SyncScope = { providerId: ProviderId; notebookId?: string; vaultId?: string; paths?: string[] };

export interface SyncRunReport {
  providerId: ProviderId;
  pushed: number;
  pulled: number;
  deleted: number;
  conflicts: number;
  skipped: number;
  lossy: string[];
  errors: { path?: string; code: string; message: string }[];
  finishedAt: number;
}

export interface SyncProvider {
  id: ProviderId;
  loadAccount(): Promise<{ login?: string; email?: string; scopes?: string[] } | null>;
  disconnect(): Promise<void>;
  pull(input: SyncScope): Promise<PullResult>;
  push(input: PushPlan): Promise<PushResult>;
  resolveConflict(input: { conflictId: string; choice: ConflictChoice }): Promise<void>;
  verifyIntegrity?(input: SyncScope): Promise<IntegrityReport>;
}

export interface SyncStateRepository {
  getRemoteState(providerId: ProviderId, localId: string): Promise<RemoteFileState | null>;
  setRemoteState(providerId: ProviderId, localId: string, state: RemoteFileState): Promise<void>;
  getPageToken(providerId: ProviderId): Promise<string | null>;
  setPageToken(providerId: ProviderId, token: string): Promise<void>;
  addTombstone(t: Tombstone): Promise<void>;
  listTombstones(providerId: ProviderId): Promise<Tombstone[]>;
  getProviderOwner(localId: string): Promise<ProviderId | null>;
  setProviderOwner(localId: string, owner: ProviderId): Promise<void>;
}
```

`GitHubSyncProvider` delega en las funciones actuales (`syncNotebook`, `resolveConflict`,
`restorePageFromCommit`, `confirmPublicPublish`) y en `useSync` para credenciales/estado. Su
superficie de datos sigue siendo la libreta GitHub (`NotebookSyncLink` en
`src/domain/types.ts:30-39`).

`GoogleDriveSyncProvider` opera sobre archivos del vault (`fileId`/`relPath`) según
`GOOGLE_DRIVE_INTEGRATION.md`.

## 4. Coexistencia GitHub + Google Drive

### 4.1 División de responsabilidades

| Responsabilidad | GitHub | Google Drive |
| --- | --- | --- |
| Versionado de notas/texto y Markdown legible para humanos | **Sí (primario)** | Opcional (copia del vault) |
| Mistoria de commits y restore de páginas | **Sí** (`restorePageFromCommit`) | No (restringido; no es historial de versiones) |
| Sincronización de archivos/documentos (PDF, imágenes, bib, etc.) | Solo adjuntos referenciados | **Sí (primario)** |
| Backup completo independiente | No (depende del repo) | Parcial: no es backup (borrado se propaga) — usar BackupArchive |

### 4.2 Regla de escritura única (comportamiento inicial seguro)

```mermaid
flowchart TD
  A["Cambio local (nota o archivo)"] --> B{"¿Tiene dueño de proveedor?"}
  B -- "no (nuevo)" --> C["Asignar dueño según tipo:<br/>notas -> GitHub (si está vinculada)<br/>archivos/documentos -> Google Drive"]
  B -- "sí" --> D{"¿Dueño = provider que pide escribir?"}
  D -- "sí" --> E["Encolar operación en OperationQueue"]
  D -- "no" --> F["Rechazar/redirigir:<br/>no escribir doble"]
  C --> E
  E --> G["SyncProvider.push/pull"]
  G --> H{"¿Conflicto?"}
  H -- "no" --> I["Actualizar SyncStateRepository<br/>(base hash + remote id)"]
  H -- "sí" --> J["Crear ConflictRecord<br/>sin sobrescribir"]
  J --> K["UI resolución explícita:<br/>keep local / use remote / keep both"]
  K --> L["Aplicar resolución con recuperación<br/>de la versión descartada"]
```

Antes de permitir dos proveedores sobre la misma ruta se debe:
- demostrar con tests que ambos usan el mismo hash canónico y la misma detección de cambios, y
- agregar un `providerTuple` en `SyncStateRepository` que compare bases de ambos; si divergen →
  conflicto y nunca sobrescritura.

Hasta entonces, la UI muestra claramente qué archivos son "GitHub-managed" y cuáles
"Drive-managed" (por defecto: notas → GitHub si la libreta está vinculada; archivos del vault →
Drive). Un archivo sin dueño asignado puede sincronizarse por el proveedor que el usuario elija.

### 4.3 Flujo de sincronización de alto nivel

```mermaid
sequenceDiagram
  participant U as Usuario / Scheduler
  participant C as SyncCoordinator
  participant Q as OperationQueue
  participant G as GitHubSyncProvider
  participant D as GoogleDriveSyncProvider
  participant S as SyncStateRepository
  participant V as Vault/IndexedDB

  U->>C: requestSync(trigger)
  C->>C: Rechaza si ya hay un run en curso (inFlight)
  C->>Q: listPending()
  C->>G: pull/push (notas GitHub-linked)
  G->>V: lee/escribe docs, links y outbox
  G-->>C: PushResult/PullResult
  C->>D: pullChanges(changes.list) y push(chunks)
  D->>V: lee/escribe archivos del vault
  D-->>C: PullResult/PushResult
  C->>S: actualiza estados, pageToken, tombstones
  C->>Q: marca operaciones completadas
  C->>U: SyncRunReport (pushed, pulled, conflicts, lossy, errors)
```

### 4.4 Resolución de conflictos

```mermaid
stateDiagram-v2
  [*] --> Synced
  Synced --> LocalChanged: edición local
  Synced --> RemoteChanged: cambio remoto detectado
  LocalChanged --> Pushing: remote == base
  RemoteChanged --> Pulling: local == base
  LocalChanged --> Conflict: remote también cambió y difiere
  RemoteChanged --> Conflict: local también cambió y difiere
  Conflict --> UserDecision: ConflictDialog
  UserDecision --> KeepLocal: push local (base = remoto)
  UserDecision --> UseRemote: aplica remoto (base = remoto)
  UserDecision --> KeepBoth: copia divergente + update base
  KeepLocal --> Synced
  UseRemote --> Synced
  KeepBoth --> Synced
  Pushing --> Synced
  Pulling --> Synced
  Pushing --> RetryBackoff: error transitorio
  Pulling --> RetryBackoff: error transitorio
  RetryBackoff --> Pushing: reintento
  RetryBackoff --> Conflict: error 409 / divergencia
  RetryBackoff --> SyncError: límite de intentos
```

- Cualquier conflicto conserva **ambas** versiones: local en IndexedDB/vault, remota descargada o
  referenciada; la resolución crea o conserva copias antes de descartar.
- `ConflictRecord` se extiende con `providerId` y, si aplica, `remoteFileId` (hoy `ConflictRecord`
  en `src/domain/types.ts:169-180` es específico de GitHub: `remoteDoc`, `remoteItem`,
  `remoteNotebook`).

## 5. Operación offline y recuperación

- **OperationQueue** persistida en Dexie (`syncOps`): `{id, providerId, op, localId, relPath,
  payload, idempotencyKey, state: "pending"|"running"|"retry"|"done"|"failed", attempts,
  lastError, nextAttemptAt, createdAt, updatedAt}`.
- Antes de ejecutar una op de escritura se registra `running` con la clave; tras éxito se marca
  `done` y se actualiza el estado remoto en la misma transacción lógica. Si la app muere, al
  reiniciar la op se revalida con hash remoto antes de reejecutar (idempotencia).
- Backoff exponencial con jitter (p. ej. 1 s, 2 s, 4 s… máx. 5 min) y límite de intentos con
  error visible.
- El outbox actual (`outbox` en Dexie, usado por GitHub) se conserva; el `OperationQueue` nuevo
  puede unificarse o coexistir adaptando `GitHubSyncProvider` para leer ambos (decisión de
  implementación en RW-07; lo importante es que no se pierdan entradas existentes).
- Eventos `online` y arranque de la app disparan reintentos de la cola; nunca se descartan datos
  locales.

## 6. Sync vs versionado vs backup

| concepto | Quién lo da | Qué garantiza | Qué NO garantiza |
| --- | --- | --- | --- |
| Sincronización | GitHub y/o Google Drive | mismo estado en varios lugares/dispositivos | No es un historial completo ni protege de borrados propagados |
| Versionado | GitHub (commits, `restorePageFromCommit`) | poder volver a una versión de una página/json | No cubre archivos binarios no pusheados a GitHub |
| Backup | `BackupArchive` JSON + snapshot del vault | restauración completa e independiente | Requiere acción del usuario/programación periódica |

**Google Drive no debe considerarse por sí solo un sistema de backup independiente**: si un archivo
se borra o se corrompe localmente y se sincroniza, Drive replica el borrado/corrupción. El backup
local (y opcionalmente copias en Drive con retención) sigue siendo necesario.

## 7. Integración con el store actual (`src/state/sync.ts`)

- Mantener la interfaz actual de UI (`useSync`: `token`, `phase`, `byNotebook`, `syncNow`,
  `resolveConflictAction`, `confirmPublic`, `setAutoSync`, `startScheduler`) para no romper
  `GitHubDialog.tsx`, `InspectorPanel.tsx` ni sus tests.
- Agregar selectores por proveedor (`byProvider.googleDrive`) y un `SyncCoordinator` de dominio
  que el store instancia; el store sigue siendo la capa React/Zustand.
- Los modos de auto-sync (`manual`/`after-save`/`interval`) se aplican por proveedor (decisión de
  UI en RW-07; default conservador: Drive `manual` al inicio).

## 8. Migración e implementación incremental (RW-07)

1. **Tests de caracterización** del motor GitHub actual (ya existen 28 + 12 + 11 + ...; agregar
   test de contrato `SyncProvider` que valide que `GitHubSyncProvider` produce el mismo resultado
   que `syncNotebook` para un fixture de `InMemoryGitHubTransport`).
2. Extraer interfaz y envolver `syncEngine.ts` sin cambiar su lógica ni sus firmas internas.
3. Crear `SyncStateRepository`/`OperationQueue` y adaptar el estado de GitHub (sin romper
   `syncState` actual).
4. Implementar `GoogleDriveSyncProvider` con `FakeGoogleDriveTransport` en memoria y tests
   completos antes de tocar la API real.
5. Integrar UI de Drive (conectar, desconectar, carpeta remota, estado, conflictos, historial) y
   feature flag `settings.googleDriveEnabled` (default off hasta validación).
6. Prueba manual documentada con cuenta de prueba del propietario; nunca commitear tokens.
7. Rollback: desactivar feature flag → la app sigue usando IndexedDB + GitHub sin cambios; los
   archivos del vault no se borran.

## 9. Decisiones pendientes del propietario

1. Confirmar el reparto: GitHub = notas Markdown/JSON versionables; Drive = documentos/archivos y
   copia documental (recomendado).
2. Si un mismo archivo podrá sincronizarse por ambos proveedores más adelante (requiere
   coordinación de dos bases) o si se mantiene la regla de escritor único por ruta
   (recomendado al inicio).
3. Si Google Drive reemplaza o complementa al backup JSON.
4. Proveedor por defecto para notas nuevas cuando ambos estén conectados.
