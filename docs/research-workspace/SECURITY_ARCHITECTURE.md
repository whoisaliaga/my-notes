# Security Architecture — Threat model y controles

**Estado:** PROPUESTA (RW-00.0).
**Alcance:** app web + desktop Tauri 2, vault local, PDFs, Markdown, referencias, Google Drive,
GitHub, IA futura.
**Fuentes existentes:** `docs/sync-strategy.md` Part A, `docs/PRD.md` §5 (NFR-2), `README.md`
§Security notes.

## 1. Activos a proteger

1. Notas y documentos científicos del usuario (confidencialidad e integridad).
2. Credenciales OAuth: token de GitHub (`keychain` clave `github_token`) y tokens de Google Drive
   (clave `google_drive_tokens`, nueva).
3. Integridad del vault y de la base local (no corrupción, no pérdida).
4. Claves de IA (futuras), si existieran.
5. Integridad del sistema del usuario (no ejecutar código de archivos importados).
6. Privacidad: no fuga de documentos a servicios externos sin consentimiento.

## 2. Límites de confianza

| Límite | Entrada no confiable | Control |
| --- | --- | --- |
| Usuario → app | selección de archivos, texto pegado, DnD, links | validación de tipos/tamaños, confirmaciones de acciones destructivas |
| Archivo/Markdown importado → editor | HTML crudo, links, imágenes, código, fórmulas | `markdownImport` descarta HTML crudo; `validateDoc` allow-list; `isSafeUrl`; KaTeX `trust:false`; Mermaid `securityLevel:'strict'` |
| PDF → visor | PDF malformado/malicioso | PDF.js sin ejecutar JS del documento; tamaño limitado; worker aislado; errores controlados |
| Vault → app | archivos creados/editados externamente, symlinks | path validation, symlink checks, scope Tauri, validación de tamaño/nombre |
| App → OS | escritura/borrado/ejecución | capabilities mínimas, opener allowlist, trash recuperable, escritura atómica |
| App → GitHub/Google | tokens, datos del usuario | HTTPS, PKCE/Device Flow, keychain, scopes mínimos, confirmación de repo público |
| Dependencias → app | código de terceros | lockfile, mínimo de dependencias, no scripts postinstall no revisados, `pnpm audit` manual |
| Importaciones/backups → app | JSON/zip/base64 malicioso | Zod validation, límites de tamaño, validación de rutas (`isSafeRepoPath`), verificación de hashes |
| IA → proveedor externo | contenido de notas/PDFs | opt-in por notebook, preview de lo que se envía, proveedor configurable |

## 3. Threat model preliminar y mitigaciones

| ID | Amenaza | Severidad | Mitigación existente (evidencia) | Mitigación a agregar |
| --- | --- | --- | --- | --- |
| SEC-01 | XSS vía Markdown/HTML importado | HIGH | No hay nodo HTML crudo en el editor; `markdownImport.ts` descarta `html` con `RAW_HTML_NOTE`; `renderHtml` escapa; `isSafeUrl` (`src/domain/validation.ts:149-158`) permite `#`, `/`, `http:`, `https:`, `mailto:`; CSP `next.config.ts:12-25` | Tests E2E/unitarios con payloads XSS; revisar SVG siempre aislado (nunca inline); `dangerouslySetInnerHTML` prohibido sobre contenido de usuario |
| SEC-02 | PDF malicioso (crash, consumo de memoria, corrupción) | MEDIUM | No hay visor aún | PDF.js en worker; límite de tamaño configurable; errores controlados; no ejecutar JavaScript del PDF; no guardar anotaciones dentro del PDF original; timeout/cancel de render |
| SEC-03 | Path traversal al importar/exportar o en el vault | HIGH | `isSafeRepoPath` (`src/domain/validation.ts:275-280`) rechaza `..`, `\`, absolutos y controles; `validateAsset` valida magic bytes y tamaños (`validation.ts:164-172`); Tauri capability actual sin fs | Validación por segmento en `VaultFileSystem`; rechazar symlinks que escapen; scope glob acotado en capabilities; tests dedicados con `../`, absolutos, NUL, nombres Windows reservados |
| SEC-04 | Pérdida/exposición de tokens OAuth | HIGH | `tokenStore.ts`: keychain solo desktop con `KEYCHAIN_SERVICE="dev.mynotes.pkms"`, `KEYCHAIN_KEY="github_token"`; web en memoria; `redactToken` en errores de auth/transport; nunca se persiste en IndexedDB | Nueva clave `google_drive_tokens` en keychain; nunca en logs/backups/vault; listener loopback en `127.0.0.1` con `state` y timeout; no embeber client secret; agregar tests que escaneen backup/export/repo por tokens |
| SEC-05 | OAuth Google Drive con redirect/CSRF | HIGH | No existe | `state` aleatorio verificado; PKCE S256; loopback literal `127.0.0.1`; navegador del sistema (no webview); listener efímero cerrado tras callback; validar `iss`/scope devuelto; no aceptar códigos después de timeout |
| SEC-06 | Permisos excesivos de Tauri | HIGH | `src-tauri/capabilities/default.json`: solo `core:default`, ventana `main`; `Cargo.toml` solo `tauri`, `serde`, `serde_json`, `keyring`; sin shell/fs/network plugins | Al agregar fs/dialog/opener usar scopes mínimos y allowlists explícitas; nunca `fs:default` sobre `$HOME`; revisar en cada PR; tests de que el webview web no importa módulos nativos |
| SEC-07 | Fuga de notas/documentos a IA | HIGH | No hay IA | Interfaz `AiProvider` con consentimiento por notebook y preview exacta; sin llamadas automáticas; claves de IA en keychain; proveedor local opcional |
| SEC-08 | Sobrescritura o borrado silencioso de datos | HIGH | Conflictos explícitos de GitHub (`syncEngine.ts:1165`, `ConflictDialog.tsx`); trash con restauración; backup/restore JSON; `saveDoc` en transacción (`repository.ts:666-696`) | Escritor único por ruta, trash recuperable también en el explorador, guarda de eliminación masiva, backups previos a migraciones, manifests SHA-256 |
| SEC-09 | Corrupción de IndexedDB / migración fallida | MEDIUM | Dexie versiones v1/v2 con upgrade + test `migration.test.ts`; backup JSON v1 | Backup previo a cada migración; reconstrucción desde vault; validación de integridad post-migración; no borrar tablas viejas hasta completar la migración |
| SEC-10 | Zip bombs / importaciones gigantes (DoS local) | MEDIUM | Límites de assets (imagen 10 MB, PDF 25 MB); `isSafeRepoPath`; backup Zod | Límite de tamaño/total para archivos del vault, captura de errores de `JSON.parse`, guardas de tamaño para importación de zip y de JSON, límite de líneas/filas en visores CSV/JSON |
| SEC-11 | Dependencias vulnerables | MEDIUM | `pnpm-lock.yaml` commiteado; deps mínimas; sin CI por decisión ADR-9 | Ejecutar `pnpm audit` manualmente y documentar resultados; revisar actualizaciones; evitar dependencias con postinstall |
| SEC-12 | Fuga de secrets en sync público / repos | HIGH | Guarda de repo público (`confirmPublicPublish`, `syncEngine.ts:1336`; `publicPublishConfirmed` en `NotebookSyncLink`); el contenido del repo no incluye settings/tokens/outbox (layout `src/domain/layout.ts`); tests de guards `syncEngine.test.ts:318,375` | Mantener el layout estricto al agregar vault/Drive; test automático que serialice export/backup/repo y busque patrones de token; nunca sincronizar `.my-notes/` con credenciales (no hay) |
| SEC-13 | Symlink attack en el vault | MEDIUM | No aplica aún | No seguir symlinks al listar/importar; comprobar que la ruta real está dentro del vault; no escribir a través de symlinks; tests |
| SEC-14 | HTML/SVG malicioso mostrado en el visor de archivos | MEDIUM | Editor sin nodo HTML | SVG solo como `<img src=blob:>` o sanitizado; nunca `innerHTML` de SVG/HTML del usuario; HTML del vault solo como texto o vista aislada (sandboxed iframe sin scripts si se decide renderizar) |
- SEC-15 | Error/crash leaks de rutas o tokens | LOW | Errores de keychain con strings fijos (`src-tauri/src/keychain.rs`); `redactToken` en auth/transport | Logs de sync sin tokens ni rutas sensibles; mensajes de error con códigos (`PkmsError`), no stack traces con credenciales |

| SEC-16 | Modificación externa concurrente del vault | MEDIUM | No aplica aún | Hash check antes de escribir, lock por ruta, conflicto explícito si cambió |

## 4. Controles por capa

### 4.1 Tauri
- Permisos mínimos y scoped (`src-tauri/capabilities/default.json`): `core:default`,
  `fs:*` solo sobre el vault, `dialog:*` (open/save), `opener:*` acotado, `keychain_*` existente.
- Sin `shell` plugin; sin ejecución de comandos del sistema.
- Loopback OAuth: bind exclusivo `127.0.0.1`, puerto efímero, validación `state`, timeout corto,
  sin exponer el `code` a otras ventanas.
- Binario con `panic = "abort"`, LTO y strip (ya configurado en `Cargo.toml`).
- CSP estricta en `tauri.conf.json:26`; al agregar Google Drive/Crossref, agregar solo los
  orígenes exactos (`https://oauth2.googleapis.com`, `https://www.googleapis.com`,
  `https://api.crossref.org`) en ambos archivos (`next.config.ts:19` y `tauri.conf.json:26`).

### 4.2 Web
- CSP `default-src 'self'` con `connect-src` solo hacia GitHub (actual) y, cuando corresponda,
  orígenes exactos de Google/Crossref.
- Tokens en memoria; nunca localStorage/sessionStorage/IndexedDB.
- Sin scripts de terceros; sin telemetría.

### 4.3 Datos en reposo
- IndexedDB no está cifrado; el sistema operativo aporta cifrado de disco.
- Backup JSON contiene todo en texto claro/base64 (ya advertido en README): la UI debe advertir
  antes de exportar y los backups nunca se suben automáticamente.
- Las credenciales nunca entran en backups ni en el vault.

### 4.4 PDF y archivos
- PDF.js no ejecuta JavaScript embebido; el contenido de anotaciones se guarda como datos
  (texto/JSON) y se escapa al renderizar.
- Nunca abrir automáticamente un archivo del vault con app externa: requiere acción del usuario.
- Los archivos `.docx/.pptx/.xlsx/.zip` no se parsean en v1 (solo metadata y apertura externa):
  menor superficie de ataque.

### 4.5 Google Drive
- Scopes mínimos (`drive.file`; opcional `drive.appdata`); sin `drive`.
- Solo se suben archivos del vault elegido; nunca configuraciones con secretos ni backups
  automáticamente.
- Confirmación explícita antes de vincular una carpeta remota y antes de borrar remotamente.
- Tokens solo keychain; revocación al desconectar.

### 4.6 GitHub (existente)
- Device Flow con client ID público; token solo keychain (desktop) o memoria (web).
- Confirmación antes de publicar en repo público.
- No se sincronizan credenciales; el layout del repo es solo contenido del notebook.

## 5. Pruebas de seguridad obligatorias (agregar a la suite)

1. `validateDoc` rechaza nodos/marcas no permitidos y URLs `javascript:`.
2. `markdownImport` descarta HTML crudo y links peligrosos.
3. Import de backup/JSON inválido no escribe datos parciales (transacción).
4. Path traversal en `VaultFileSystem` (unit, con FS en memoria) y symlinks fuera del vault.
5. Tokens nunca aparecen en: serialización de backup, `files`/`docs`/`settings` de Dexie, contenido
   del vault materializado, mensajes de error.
6. CSP: verificar que los orígenes agregados son exactos y que el build web no carga scripts externos.
7. El importador de `.bib`/`.ris` no ejecuta código y limita tamaño.
8. Tests de límites de tamaño y de rechazo de archivos vacíos.
9. Simulación de PDF malformado (fixture truncado) → error controlado, sin crash.

## 6. Privacidad

- Sin telemetría.
- Crossref solo por acción explícita de lookup de DOI; no se envían notas.
- No se envían documentos/notas/papers a IA sin consentimiento explícito del usuario, con preview
  y opción de proveedor local.
- El contenido del vault solo se sincroniza con los servicios que el usuario conecte (GitHub y/o
  Google Drive).

## 7. Participantes automáticos y dependencias

- No se ejecutan scripts remotos ni código descargado.
- Todas las llamadas de red usan HTTPS; los dominios están en la CSP y en constantes de código
  (`GITHUB_API_BASE`, `GITHUB_OAUTH_BASE` en `githubTransport.ts`).
- Las dependencias nuevas se justifican en cada fase (PDF.js en RW-04; nada nuevo para BibTeX/RIS
  si se implementan parsers puros; `citation-js` solo si se aprueba).

## 8. Riesgos residuales aceptados

- IndexedDB no cifrado más allá del cifrado de disco del SO.
- Backups en texto plano (advertencia al usuario).
- Apps externas abren archivos con sus propios permisos (fuera de nuestro control).
- Sin verificación OAuth pública de Google en modo de uso personal (consent screen aparece como
  "unverified app" si se distribuye; con test users no).
