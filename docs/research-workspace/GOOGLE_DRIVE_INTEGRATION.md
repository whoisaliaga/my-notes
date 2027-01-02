# Google Drive Integration — OAuth 2.0 + Drive API v3

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.7 Synchronization Engine (proveedor Google Drive) · **Fase:** RW-07.
**ADRs:** ADR-0005 (sync), ADR-0006 (OAuth Google Drive), ADR-0007 (coexistencia GitHub/Drive).
**Fuentes oficiales consultadas:**
- Google Identity — OAuth 2.0 for desktop apps:
  https://developers.google.com/identity/protocols/oauth2/native-app
- Google Drive API scopes:
  https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Google Drive changes:
  https://developers.google.com/workspace/drive/api/guides/manage-changes y
  https://developers.google.com/workspace/drive/api/reference/rest/v3/changes/list
- Subida de archivos (resumable):
  https://developers.google.com/workspace/drive/api/guides/manage-uploads
- Google Picker: https://developers.google.com/workspace/drive/picker/guides/web-picker

## 1. Punto de partida verificado

- No hay integración con Google Drive, ni PKCE, ni cliente HTTP de Google (`grep` sin coincidencias
  en `src`). `package.json` no tiene dependencias de Google.
- La CSP actual solo permite `https://api.github.com` y `https://github.com`
  (`next.config.ts:19`, `src-tauri/tauri.conf.json:26`).
- El único almacén seguro es `keychain_get/set/delete` (`src-tauri/src/keychain.rs`), usado hoy con
  `service = "dev.mynotes.pkms"`, `key = "github_token"` (`src/sync/tokenStore.ts:18-19`).
- El motor de sync actual es específico de GitHub (`src/sync/syncEngine.ts`).

## 2. Decisión de alcance: desktop primero

Google no permite el flujo OAuth dentro de webviews embebidos (`disallowed_useragent`), y una app
web no puede abrir un listener loopback. Por lo tanto:

- **Desktop Tauri (Linux primero):** flujo completo con navegador del sistema + loopback
  `http://127.0.0.1:<puerto>` y PKCE. Es el entorno de referencia para RW-07.
- **Web:** la función de Drive se muestra deshabilitada con explicación (progressive
  enhancement). Si más adelante se quisiera, se implementaría como cliente OAuth de tipo "Web
  application" con redirect a la propia URL (fuera de alcance inicial; no introducir secretos ni
  romper la web).

## 3. Autenticación (OAuth 2.0 Authorization Code + PKCE)

### 3.1 Flujo

```mermaid
sequenceDiagram
  participant U as Usuario
  participant App as App Tauri (frontend + Rust)
  participant B as Navegador del sistema
  participant G as Google OAuth (accounts.google.com / oauth2.googleapis.com)
  participant KC as OS Keychain

  U->>App: Click "Connect Google Drive"
  App->>App: code_verifier = random(43..128 chars)<br/>code_challenge = base64url(SHA256(verifier))<br/>state = random
  App->>App: Inicia listener HTTP en 127.0.0.1:<puerto libre>
  App->>B: Abre https://accounts.google.com/o/oauth2/v2/auth?client_id=...&redirect_uri=http://127.0.0.1:<puerto> &response_type=code&scope=...&code_challenge=...&code_challenge_method=S256&state=...
  B->>G: Consentimiento del usuario
  G->>B: Redirect http://127.0.0.1:<puerto>/?code=...&state=...
  B->>App: GET al loopback (Rust captura code/state)
  App->>App: Verifica state
  App->>G: POST https://oauth2.googleapis.com/token<br/>client_id, code, code_verifier, redirect_uri, grant_type=authorization_code
  G-->>App: { access_token, expires_in, refresh_token, scope, token_type }
  App->>KC: keychain_set("dev.mynotes.pkms", "google_drive_tokens", JSON)
  App-->>U: Conectado como <cuenta>
```

Detalles verificados en la documentación oficial (https://developers.google.com/identity/protocols/oauth2/native-app):

- **Client ID:** crear un OAuth client de tipo **Desktop app** en Google Cloud Console; habilitar
  Google Drive API en el proyecto.
- **PKCE obligatorio/recomendado:** `code_verifier` de 43–128 caracteres de `[A-Za-z0-9-._~]`;
  `code_challenge = BASE64URL(SHA256(verifier))`, método `S256`.
- **Redirect URI:** `http://127.0.0.1:<puerto>` (loopback IP literal) o `http://[::1]:<puerto>`.
  Se usa un listener HTTP local efímero; se recomienda `state` aleatorio para CSRF.
- **`client_secret`:** la documentación oficial lo marca como **opcional** para apps instaladas
  ("Desktop apps are public clients and cannot keep secrets confidential"). La app **no** debe
  embeber ni sincronizar un client secret. El flujo usa PKCE.
- **Tokens:** se guardan **solo** en el keychain del SO bajo una clave nueva
  (`google_drive_tokens`); nunca en IndexedDB, localStorage, vault, backups, exports ni repos. Se
  guarda `{accessToken, expiresAt, refreshToken, scope, tokenType}` (además del `accountEmail`
  opcional para mostrar en UI).
- **Refresh:** `POST https://oauth2.googleapis.com/token` con `grant_type=refresh_token`,
  `client_id`, `refresh_token` (sin secret). Se refresca antes de expirar; si falla con
  `invalid_grant` se pide reconectar.
- **Revocación/desconexión:** `POST https://oauth2.googleapis.com/revoke?token=<token>` y borrar la
  entrada del keychain. La UI muestra "Disconnect Google Drive".
- **El frontend no abre tokens en logs ni en errores** (seguir el patrón `redactToken` de
  `src/sync/githubTransport.ts`).

### 3.2 Separación web/desktop

| Aspecto | Desktop Tauri | Web |
| --- | --- | --- |
| Flujo OAuth | Loopback + PKCE en navegador del sistema | Deshabilitado en RW-07 (no hay loopback) |
| Almacén de tokens | OS keychain (`keychain_*`) | Memoria únicamente (si se implementara) |
| Apertura del browser | `opener.openUrl` / comando Rust | no aplica |
| Drive sync | Completo | Deshabilitado con aviso |

### 3.3 Configuración real en Google Cloud Console (requisitos)

1. Crear un proyecto en Google Cloud.
2. Habilitar **Google Drive API** (APIs & Services → Library → Google Drive API → Enable).
3. Configurar **OAuth consent screen**:
   - User type: "External" (o "Internal" si es Google Workspace).
   - App name, support email, developer contact.
   - Scopes declarados: según §4. En modo "Testing" se limita a cuentas de prueba
     (`test users`) sin verificación pública; para distribución pública se requiere verificación
     de la app y, para scopes restringidos, evaluación de seguridad de Google.
4. Crear **OAuth Client ID** de tipo **Desktop app** (client ID público; no hace falta usar ni
   almacenar el secret).
5. (Opcional) Habilitar **Google Picker API** si se quiere seleccionar archivos/carpetas existentes
   (requiere API key y App ID según la guía oficial del Picker).
6. Guardar el client ID en configuración de build (`NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` o
   similar); nunca en el repositorio con valor real, nunca un secret.
7. Agregar a la CSP (`next.config.ts:19` y `src-tauri/tauri.conf.json:26`):
   `https://oauth2.googleapis.com https://www.googleapis.com https://drive.google.com` (solo lo
   necesario; evaluar si el token exchange se hace desde Rust para no exponer `oauth2.googleapis.com`
   al webview). **El loopback HTTP es local (`http://127.0.0.1:<puerto>`)**: en Tauri el listener
   corre en Rust, no en el webview, así que no necesita CSP de `connect-src`.

## 4. Permisos y scopes

| Scope | Qué permite | Clasificación / uso |
| --- | --- | --- |
| `https://www.googleapis.com/auth/drive.file` | Acceso a archivos y carpetas creados o abiertos por la app (per-file access) | **Recomendado por defecto.** No da acceso a archivos existentes que el usuario no haya abierto con la app. |
| `https://www.googleapis.com/auth/drive.appdata` | Archivos internos de la app en la carpeta oculta `appDataFolder` | **Opcional** para estado/journal interno de sync; no visible en Drive del usuario. |
| `https://www.googleapis.com/auth/drive.readonly` | Leer todos los archivos del usuario | **Restringido**; solo si el usuario pide leer una carpeta existente. Requiere consentimiento específico y verificación pública. Evitar por defecto. |
| `https://www.googleapis.com/auth/drive` | Acceso completo (lectura y escritura) a todo el Drive | **No usar.** Principio de mínimo privilegio. |

### 4.1 Consecuencia real de `drive.file` (mínimo privilegio)

- Con `drive.file`, la app **solo** ve y modifica archivos que ella misma crea o que el usuario le
  entrega explícitamente (por ejemplo, a través del Google Picker).
- **Seleccionar una carpeta existente no otorga automáticamente acceso a todos los archivos de
  esa carpeta**: el picker otorga acceso por archivo, no por carpeta. Hay confirmación comunitaria de
  este comportamiento (https://stackoverflow.com/questions/79702574/selecting-a-folder-in-the-google-picker-with-the-drive-file-scope)
  y la guía del Picker indica que el picker no permite organizar/mover/copiar archivos entre
  carpetas (https://developers.google.com/workspace/drive/picker/guides/web-picker).
- Por eso la estrategia inicial es: **la app crea su propia carpeta remota** (`my-notes-vault`, o
  `my-notes-vault-<vaultId>`) usando `drive.file` y sincroniza todo lo que está dentro porque lo
  creó ella. Para adjuntar una carpeta existente se ofrece un flujo separado que explica el
  requisito de scope y pide decisión del usuario.
- Para uso personal en modo "Testing" con la cuenta del propietario no hace falta verificación
  pública; para distribución pública con scopes sensibles/restringidos sí se necesita
  verificación y posible evaluación de seguridad (documentado por Google).

## 5. Funcionalidades

1. **Conectar cuenta Google:** botón "Connect Google Drive" → flujo §3 → guarda tokens en keychain
   → muestra cuenta y scopes otorgados.
2. **Desconectar cuenta:** revoca token, borra keychain, limpia estado en memoria (no borra datos
   locales ni remotos).
3. **Selección de carpeta remota:**
   - Modo default: crear/Seleccionar `my-notes-vault` (creada por la app, visible en Drive).
   - Opcional: pegar el ID de una carpeta existente creada por la app, o usar Picker para archivos
     puntuales (según scope).
   - Se guarda `remoteFolderId` en `SyncStateRepository` (no es un secreto).
4. **Sincronización manual / automática / selectiva:** botón "Sync now", programador con modos
   `manual | after-save | interval` (mismo patrón que `src/state/sync.ts`); por carpeta/archivo se
   puede excluir de Drive.
5. **Subida / descarga / creación de carpetas:** mantiene el mismo layout del vault remoto
   (`.my-notes/**`, `notes/**`, `assets/**`, `files/**`).
6. **Detección de cambios remotos:** `changes.list` desde el último `pageToken` + verificación de
   `remoteId`/checksum.
7. **Estado de sincronización por archivo:** tabla `syncState`/`syncOps` (pendiente, subiendo,
   bajando, synced, conflict, error) expuesta en UI.
8. **Cola de operaciones pendientes:** persistente en Dexie, reintenta al volver online / abrir la
   app.
9. **Reintentos:** exponential backoff con jitter, máximo de intentos, respeta cuota y `Retry-After`.
10. **Recuperación tras desconexiones:** operaciones idempotentes con checkpoint y hash; nunca se
    duplica un archivo si la subida anterior se completó pero la respuesta se perdió.
11. **Transferencias reanudables:** subidas resumibles para archivos grandes (ver §7).
12. **Gestión de conflictos:** ver §8 y `SYNC_ARCHITECTURE.md`.
13. **Historial de operaciones:** log local de operaciones con timestamp, provider, path, hash,
    resultado (sin tokens ni credenciales).

## 6. Arquitectura del proveedor

```
src/sync/googleDrive/
  auth.ts                  # PKCE, loopback listener (invoke Rust), refresh, revoke
  googleDriveTransport.ts # fetch a Drive API v3, manejo de errores/rate limit
  googleDriveProvider.ts  # implementa SyncProvider (pull/push/delete/mkdir)
  mapping.ts              # remoto <-> vault: remoteId, hashes, appProperties
  resumableUpload.ts      # subida resumible en chunks con checkpoint
  types.ts
src-tauri/src/
  oauth.rs (nuevo)        # listener loopback efímero + redirect del código; devuelve code/state
  keychain.rs (existente) # keychain_get/set/delete genérico ya sirve para claves nuevas
```

Funciones Rust propuestas: `oauth_loopback_start(client_id, auth_url_base, response_type, scope,
code_challenge, code_challenge_method, state)` → abre el navegador del sistema (o devuelve la URL
para que el frontend use `opener`) y espera el callback; `oauth_loopback_cancel()`. El listener
solo escucha en `127.0.0.1` en un puerto efímero, responde una página HTML mínima "Puedes cerrar
esta ventana" y se cierra tras recibir el código o timeout (p. ej. 5 minutos).

## 7. Motor de sincronización con Google Drive

### 7.1 Identificadores y metadatos

- Cada archivo remoto se identifica por `remoteFileId` (Drive `id`, estable ante renombre/movimiento)
  guardado en `SyncStateRepository` junto a `localFileId`, `relPath`, `localSha256`, `remoteSha256`
  (o `md5Checksum` si `sha256Checksum` no está disponible) y `baseSha`.
- Al subir un archivo, se escriben `appProperties` en Drive:
  `appProperties: { myNotesFileId, myNotesSha256, myNotesSchema: "1" }` para poder reconocer
  archivos propios aun si se pierde el estado local (verificar que Drive permite `appProperties` en
  `files.create`/`files.update`).
- `modifiedTime` y `size` son pistas, nunca la única fuente de decisión de conflicto.

### 7.2 Detección de cambios remotos (Drive Changes API)

1. En la primera sincronización: `changes.getStartPageToken` → guardar `startPageToken`.
2. En cada ciclo: `changes.list` con `pageToken` guardado, `includeRemoved=true`,
   `fields=nextPageToken,newStartPageToken,changes(changeType,fileId,removed,file(id,name,mimeType,parents,md5Checksum,sha256Checksum,size,modifiedTime,trashed,appProperties))`.
   Paginar hasta agotar `nextPageToken`; guardar el `newStartPageToken` al terminar.
3. Filtrar cambios por `remoteFolderId` (o descendientes) y por `appProperties.myNotesFileId`
   cuando exista.
4. Para cada archivo cambiado: obtener metadata (`files.get`) y descargar contenido solo si es
   necesario (comparar checksum remoto con base/local).
5. Limitación documentada: la Changes API puede requerir `driveId` para shared drives; para el
   caso personal (My Drive) se usa el flujo estándar. Los archivos subidos en modo `appDataFolder`
   se consultan con `spaces=appDataFolder` si se decide usarlos.

### 7.3 Subida

- Archivos pequeños: `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`
  (metadata + media) o `files.update` si ya existe `remoteFileId`.
- Archivos grandes: **resumable upload**:
  1. `POST .../upload/drive/v3/files?uploadType=resumable` (o `files/{id}` con `PATCH`) con
     metadata y headers `X-Upload-Content-Type`, `X-Upload-Content-Length`;
  2. Respuesta `Location` = URL de sesión;
  3. `PUT` de chunks (múltiplos de 256 KiB); respuestas `308 Resume Incomplete` con
     `Range: bytes=0-N` permiten reanudar desde el offset confirmado;
  4. Persistir `uploadUrl` + offset en `syncOps` (idempotente).
- Al terminar: verificar `id` y checksum remoto; actualizar `SyncStateRepository` en la misma
  transacción que la operación local.
- Subidas concurrentes: pool acotado (1–2) para respetar cuota y memoria.

### 7.4 Descarga

- `GET https://www.googleapis.com/drive/v3/files/{fileId}?alt=media` (con `Range` para descargas
  reanudables si aplica).
- Verificar checksum antes de reemplazar el archivo local; escribir en `.tmp` y renombrar.

### 7.5 Eliminaciones y tombstones

- Borrado local → mover a trash local + registrar operación `delete` (tombstone con
  `remoteFileId`, `deletedAt`, `sha256`); al sincronizar, se borra remotamente (o se mueve a
  papelera de Drive, `files.update {trashed:true}` — preferible a borrado definitivo).
- Borrado remoto detectado → no borrar automáticamente si hay cambios locales; crear conflicto o
  mover a trash local con aviso.
- **Guarda contra eliminaciones masivas:** si una operación implicaría eliminar más de N archivos
  (p. ej. > 20% del vault o > 50 archivos) se pide confirmación explícita.
- Los tombstones se conservan al menos 30 días o hasta que el cambio remoto se confirme.

### 7.6 Manejo de errores y límites

| Situación | Estrategia |
| --- | --- |
| `401` token expirado | Refrescar con refresh token; si falla → pedir reconexión |
| `403` `rateLimitExceeded` / `userRateLimitExceeded` | Exponential backoff con jitter, máximo de reintentos, estado `retrying` visible |
| `403` scope insuficiente | Mensaje explicando scope faltante y ofrecer reconectar |
| `404` archivo remoto desapareció | Tratar como remoto eliminado / conflicto, nunca subir ciego |
| `5xx` | Reintentar con backoff; la operación queda en cola |
| `410` pageToken vencido | Re-sincronizar con full listing (`files.list`) del folder remoto y reconciliar por hash |
| Sin red | Modo offline: las operaciones se encolan; no se descartan datos |
| Usuario revoca acceso | `invalid_grant` → limpiar tokens, avisar, ofrecer reconectar |
| Cuota excedida / archivo > límite | Error explícito; marcar archivo como no sincronizado; no corromper local |

### 7.7 Qué se sincroniza

- Se sincronizan: contenido del vault (`.my-notes/**`, `notes/**`, `assets/**`, `files/**`).
- **No se sincronizan**: IndexedDB (índices), tokens OAuth, logs locales, backups locales.
- **Config**: settings no sensibles pueden ir en `.my-notes/settings.json`; tokens nunca.

## 8. Conflictos

Se usa el mismo esquema de tres vías que el motor GitHub (`docs/sync-strategy.md` §3):

1. `local == base && remote == base` → nada.
2. `local != base && remote == base` → subir (`upload`).
3. `local == base && remote != base` → bajar (`download`).
4. `local != base && remote != base && local == remote` → converger, actualizar base.
5. ambos cambiaron y difieren → **conflicto**: no se sobrescribe nada; se guarda `ConflictRecord`
   con `localSha`, `remoteSha`, `baseSha`, `remoteFileId`, copia local y descarga diferida del
   remoto; la UI ofrece **Mantener local / Usar remoto / Mantener ambos** (copia local
   `"<nombre> (conflicto local <fecha>)"` o remota análoga).
6. Solo local → subir; solo remoto → bajar; local eliminado y remoto cambiado → conflicto.

Nunca se descarta una versión divergente: si el usuario elige "Mantener local" o "Usar remoto", la
otra queda disponible en el historial de conflictos/local trash hasta resolución definitiva.
Los timestamps no deciden solos un conflicto.

## 9. Testing (sin conexiones reales)

- `googleDriveTransport` con `fetch` mockeado (patrón de `src/sync/githubTransport.test.ts` y
  `src/sync/memoryTransport.ts`).
- Tests unitarios de PKCE (`code_challenge` conocido), construcción de URL de autorización,
  parseo de callback, refresh y revocación.
- Tests de provider con un `FakeGoogleDriveTransport` en memoria: push/pull/delete/mkdir,
  cambios remotos, conflictos, tombstones, guarda de eliminaciones masivas, replay de cola.
- Tests de subida resumible con respuestas `308` simuladas y corte a mitad de chunk.
- Migración/estado: `SyncStateRepository` y `OperationQueue` persisten entre reinicios.
- No se corre ningún test contra Google real durante RW-07 salvo una prueba manual documentada
  con una cuenta de prueba explícita del propietario (fuera de la suite automatizada).

## 10. Riesgos específicos

- Verificación OAuth: si la app se distribuye públicamente con scopes restringidos, Google puede
  exigir verificación/evaluación de seguridad; mitigación: `drive.file` por defecto y modo
  Testing con la cuenta del dueño.
- Cuotas y rate limits de Drive; mitigación: backoff, batching y poll moderado (no por cada
  tecleo).
- `drive.file` no ve archivos existentes no abiertos por la app: se documenta explícitamente en
  la UI.
- El webview de Tauri necesita `opener` y un listener loopback en Rust; verificar permisos y CSP.
- No confundir sync con backup: Drive no reemplaza al backup local (`SYNC_ARCHITECTURE.md` §6).

## 11. Decisiones pendientes del propietario

1. Scopes iniciales: `drive.file` solo, o `drive.file` + `drive.appdata`.
2. Si la app crea su propia carpeta remota automáticamente o deja que el usuario elija una carpeta
   vacía.
3. Si la web queda sin Drive (recomendado) o se implementa OAuth web más adelante.
4. Si se usa Google Picker para adjuntar archivos existentes puntuales.
5. Límite de tamaño de archivo subible y frecuencia de sincronización automática en Drive.
