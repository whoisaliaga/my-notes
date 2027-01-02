# ADR-0006 — Integración OAuth con Google Drive

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-05. **Fase prevista de implementación:** RW-07.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `GOOGLE_DRIVE_INTEGRATION.md`, ADR-0005, ADR-0007,
  `SECURITY_ARCHITECTURE.md`
- **Fuentes oficiales:**
  - https://developers.google.com/identity/protocols/oauth2/native-app
  - https://developers.google.com/workspace/drive/api/guides/api-specific-auth
  - https://developers.google.com/workspace/drive/api/guides/manage-changes
  - https://developers.google.com/workspace/drive/api/guides/manage-uploads

## Contexto

Se requiere autenticación nativa de escritorio con Google Drive API v3, sin exponer credenciales,
sin conexiones reales en esta fase y preservando la sincronización GitHub existente (que ya usa
Device Flow con client ID público y almacena el token en el keychain del SO). La web actual guarda
tokens solo en memoria (`src/sync/tokenStore.ts`).

## Decisión

1. **Flujo:** OAuth 2.0 Authorization Code + **PKCE (S256)** para aplicaciones de escritorio.
   El usuario autoriza en el **navegador del sistema** (no en el webview), con
   `redirect_uri = http://127.0.0.1:<puerto efímero>` (loopback IP literal) y `state` aleatorio
   verificado.
2. **Endpoints oficiales:** autorización
   `https://accounts.google.com/o/oauth2/v2/auth`; token/refresh
   `https://oauth2.googleapis.com/token`; revocación
   `https://oauth2.googleapis.com/revoke`.
3. **Client ID público** de un OAuth client de tipo **Desktop app** en Google Cloud Console. No
   se embebe ni se distribuye `client_secret` (la documentación oficial lo declara opcional para
   apps instaladas).
4. **Tokens:** `access_token` + `refresh_token` + `expiresAt` + `scope` guardados **solo** en el
   OS keychain bajo `service = "dev.mynotes.pkms"`, `key = "google_drive_tokens"`, usando los
   comandos Rust existentes (`src-tauri/src/keychain.rs`). Nunca en IndexedDB, localStorage,
   vault, backups, exports ni repositorios.
5. **Scopes mínimos:** scope inicial único
   `https://www.googleapis.com/auth/drive.file`. `https://www.googleapis.com/auth/drive.appdata`
   se evalúa únicamente si aparece una necesidad concreta (D-05). **No** se solicita
   `https://www.googleapis.com/auth/drive` ni `drive.readonly`.
6. **Carpeta remota:** la app crea su propia carpeta (`my-notes-vault`) con `drive.file` y
   sincroniza su contenido porque todos los archivos fueron creados por ella. Se documenta que
   `drive.file` no otorga acceso automático a archivos existentes de una carpeta existente
   (ver `GOOGLE_DRIVE_INTEGRATION.md` §4.1).
7. **Web:** Drive deshabilitado en el web build de RW-07 (sin loopback; no se abre OAuth en webview).

## Requisitos de configuración (Google Cloud Console)

- Proyecto, Drive API habilitada, OAuth consent screen configurada (External/Internal; test
  users en modo Testing), OAuth Client ID tipo Desktop app.
- Para distribución pública: verificación de la app y posible evaluación por scopes
  sensibles/restringidos según las políticas de Google.
- Sin secretos en el repositorio; client ID por variable de entorno de build.

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| Flujo OAuth web embebido en el webview | Rechazado: Google bloquea user agents embebidos (`disallowed_useragent`). |
| Device flow para Google | Google no ofrece device flow general para Drive en este caso; el flujo oficial para desktop es Authorization Code con loopback (o esquema custom) + PKCE. |
| **Loopback + PKCE + navegador del sistema + keychain** | **Adoptado**: alineado con la doc oficial y con el modelo de seguridad actual de Tauri. |
| Guardar tokens en IndexedDB/vault | Rechazado: incumple la política de secretos existente y `docs/sync-strategy.md` Part A. |

## Consecuencias

- Requiere un pequeño comando Rust que abra/gestione el listener loopback (`src-tauri/src/oauth.rs`,
  a crear en RW-07) y permission correspondiente en capabilities.
- Requiere actualizar CSP para `oauth2.googleapis.com`/`www.googleapis.com` (o hacer el intercambio
  de token desde Rust para no exponer `oauth2.googleapis.com`).
- La app no puede leer archivos preexistentes de Drive sin Picker o scope adicional: es una
  limitación aceptada por seguridad.

## Evidencia

- `src/sync/tokenStore.ts:18-19` (`KEYCHAIN_SERVICE`, `KEYCHAIN_KEY`),
  `src-tauri/src/keychain.rs` (comandos `keychain_set/get/delete`),
  `src-tauri/capabilities/default.json` (solo `core:default`),
  `next.config.ts:19` y `src-tauri/tauri.conf.json:26` (CSP actual solo GitHub).

## Seguimiento

- Aprobar scopes iniciales y nombre de carpeta remota.
- Implementar `oauth.rs`, `googleDrive/auth.ts` y tests con mocks en RW-07.

## Anexo RW-01.0 — recomendaciones registradas

- **D-05** (`ARCHITECTURE_DECISION_REGISTER.md`): scope inicial `drive.file`; OAuth 2.0 con PKCE
  para desktop; autenticación mediante navegador del sistema; almacenamiento seguro de tokens;
  integración inicial exclusiva de escritorio; no solicitar permisos globales de Drive sin
  justificación; evaluar `drive.appdata` únicamente si aparece una necesidad concreta; documentar
  las limitaciones de acceso a archivos existentes bajo `drive.file`; no realizar autenticación
  real en RW-01.0. Estado: **ACCEPTED** (2027-01-02); implementación prevista RW-07, sin autenticación
  real en esta etapa.
