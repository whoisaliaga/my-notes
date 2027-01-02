# Platform Compatibility — Web, Desktop y futuras plataformas

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.1 Application Shell + 7.6 Storage Engine (adaptadores de plataforma).
**ADR:** ADR-0008 (compatibilidad web y desktop).

## 1. Punto de partida verificado

- **Web:** Next.js 16 (`pnpm dev` / `pnpm build`), persistencia en IndexedDB vía Dexie
  (`src/data/db.ts`), GitHub Device Flow con token solo en memoria
  (`src/sync/tokenStore.ts`), sin acceso al sistema de archivos.
- **Desktop:** Tauri 2 (`src-tauri/`), ventana nativa, comando `keychain_set/get/delete`
  (`src-tauri/src/keychain.rs`), frontend estático `out/` (`pnpm build:desktop`), bundle
  `deb` únicamente (`src-tauri/tauri.conf.json`, `bundle.targets: ["deb"]`), identificador
  `dev.mynotes.pkms`, versión 0.1.0. `src-tauri/capabilities/default.json` solo tiene
  `core:default`.
- **Plataformas configuradas hoy:** Linux (escritorio prioritario, `docs/desktop.md`).
- **Sin plataformas móviles ni builds Windows/macOS configurados** (`grep` de targets y docs).
- **Almacenamiento web vs desktop no se comparte:** la origin de Tauri es distinta de
  `http://localhost:3000`; se pasa por Backup/Export (documentado en `docs/desktop.md`).

## 2. Matriz de capacidades por plataforma

| Capacidad | Web (navegador) | Linux Tauri | Windows Tauri | macOS Tauri | Android (futuro) | iOS (futuro) |
| --- | --- | --- | --- | --- | --- | --- |
| Editor Tiptap, búsqueda, grafo, wiki links, plantillas | Sí | Sí | Sí (a verificar) | Sí (a verificar) | Futuro | Futuro |
| IndexedDB / Dexie (estado operativo) | Sí | Sí | Sí | Sí | Futuro | Futuro |
| Vault de archivos reales (`@tauri-apps/plugin-fs`) | Solo con File System Access API (Chromium, opcional) — no en Firefox/Safari | **Sí (primario)** | Planificado (RW-11) | Planificado (RW-11) | No evaluado | No evaluado |
| Watcher de cambios externos | Limitado (FS Access API) / No | **Sí** (`watchImmediate`) | Planificado | Planificado | No evaluado | No evaluado |
| Diálogos nativos (abrir carpeta/archivo/guardar) | `<input type=file>`, download blobs | **Sí** (`plugin-dialog`) | Planificado | Planificado | No evaluado | No evaluado |
| Abrir con app externa / revelar en SO | Solo `https:` en nueva pestaña | **Sí** (`plugin-opener`) | Planificado | Planificado | No evaluado | No evaluado |
| Almacén seguro de tokens | Memoria (sin persistencia) | **OS keychain** (Secret Service) | Planificado (keyring crate) | Planificado (keychain) | No evaluado | No evaluado |
| Sync GitHub | Sí (Device Flow, token en memoria por sesión) | **Sí** (keychain) | Planificado | Planificado | No evaluado | No evaluado |
| Google Drive Sync (OAuth PKCE + loopback) | **No** en RW-07 (sin loopback; requiere cliente web OAuth si se decidiera) | **Sí** (navegador del sistema + loopback Rust) | Planificado | Planificado | No evaluado | No evaluado |
| Visor PDF (PDF.js + worker) | Sí (worker `self`/blob) | **Sí** (verificar WebKitGTK) | A verificar | A verificar | Futuro | Futuro |
| Anotaciones PDF (sidecar en vault) | Degradado: en IndexedDB | **Sí** | Planificado | Planificado | Futuro | Futuro |
| Exportación PDF (print) | Sí (`window.print()`) | Sí (diálogo de impresión WebKit) | A verificar | A verificar | Futuro | Futuro |
| Backup JSON / import-export Markdown/HTML/DOCX/ZIP | Sí | Sí | Sí | Sí | Futuro | Futuro |
| Integración con el SO (bandeja, apertura desde archivo) | No | Planificado | Planificado | Planificado | No evaluado | No evaluado |
| Empaquetado | Web server/estático | `.deb` (confirmado) + binario | RW-11 | RW-11 | RW-11 | RW-11 |

Nota: "Sí" en Linux Tauri para plugins FS/watcher implica que aún no están instalados
(`src-tauri/capabilities/default.json` solo `core:default`); se habilitan en RW-02/RW-03 según
`FILE_MANAGEMENT_DESIGN.md`.

## 3. Modelo de adaptadores

```mermaid
flowchart TB
  UI["UI / Stores"] --> PA["PlatformAdapter (detección en runtime)"]
  PA --> T["TauriPlatformAdapter"]
  PA --> W["WebPlatformAdapter"]
  T --> FS["TauriVaultFileSystem (plugin-fs + plugin-dialog + plugin-opener)"]
  T --> KS["KeychainSecureStore (invoke keychain_*)"]
  T --> OL["OAuthLoopback (Rust)"]
  W --> IDB["IndexedDBVault? (sin FS real)"]
  W --> MEM["MemorySecureStore"]
  W --> FSA["FileSystemAccessAdapter (opcional Chromium)"]
  FS --> DISK[("Vault en disco")]
  IDB --> DEXIE[("IndexedDB / Dexie")]
```

### 3.1 Detección y progresive enhancement

- `isTauriRuntime()` ya existe en `src/sync/tokenStore.ts:39`; se generaliza a
  `detectPlatform(): PlatformAdapter`.
- Cada módulo consulta `adapter.capabilities` (ver `TARGET_ARCHITECTURE.md` §3): si
  `filesystem` es `false`, el explorador/vault se oculta o se muestra deshabilitado con mensaje
  honesto, y la app sigue con IndexedDB + import/export.
- Los módulos nativos se cargan dinámicamente (`await import("@tauri-apps/plugin-fs")`) para que el
  bundle web no falle por dependencias nativas.
- Ningún archivo de `src/domain` importa `@tauri-apps/*`.
- `File System Access API`: en navegadores compatibles (Chromium) se puede ofrecer "Abrir carpeta
  del proyecto" con `showDirectoryPicker({ mode: "readwrite" })`; el permiso se pierde al recargar
  y requiere gesto del usuario. Se implementa como adaptador opcional, nunca requisito.

### 3.2 Storage adapters

| Adaptador | Estado | Uso |
| --- | --- | --- |
| `IndexedDbVaultStorage` (Dexie) | Existente (`src/data/db.ts`) | Web y desktop como estado operativo/índice; también caché del vault |
| `TauriVaultFileSystem` | Nuevo (RW-02) | Desktop: fuente de verdad durable del vault |
| `WebFileSystemAccessVault` | Opcional (RW-03) | Web Chromium con permiso explícito |
| `MemoryVaultFileSystem` | Nuevo para tests | Tests unitarios/integración |

## 4. Compatibilidad con la web y no romperla

Reglas obligatorias para cada fase:
1. `pnpm build` y `pnpm typecheck` y `pnpm test` (jsdom) siguen funcionando sin Tauri.
2. Todo `import` de `@tauri-apps/*` es dinámico o está detrás de un adaptador.
3. Los contratos de dominio y datos no dependen del sistema de archivos.
4. La web importa/exports Markdown/HTML/DOCX/PDF/ZIP y backup/restore igual que hoy.
5. Un cambio de CSP se hace en `next.config.ts` **y** en `src-tauri/tauri.conf.json`, con el
   mínimo de orígenes necesarios.

## 5. Requisitos de cada plataforma

### Linux (prioridad RW-02..RW-07)
- Mismas dependencias de sistema ya documentadas en `docs/desktop.md` (WebKitGTK 4.1, GTK3,
  librsvg, xdo, ayatana-appindicator, etc.).
- Plugins Tauri a agregar en RW-02/03: `tauri-plugin-fs`, `tauri-plugin-dialog`,
  `tauri-plugin-opener` (y en RW-07 un comando Rust propio para el loopback OAuth; no hace falta
  plugin de shell).
- Verificar `watchImmediate` y permisos scoped en capabilities.
- Bundle `.deb` y binario (ya verificados); AppImage sigue fuera por limitaciones de
  `linuxdeploy`/FUSE documentadas en `docs/desktop.md`.

### Windows / macOS (RW-11)
- Tauri 2 soporta ambas; el uso de `keyring` crate es multiplataforma (Windows Credential
  Manager / macOS Keychain).
- Requerirá bundle targets, iconos, menú/atajos, y pruebas manuales; no se garantiza en RW-00.
- Rutas de vault con separadores `\` en Windows: normalizar siempre a `/` en la lógica de dominio
  y convertir en el adaptador.

### Android / iOS (futuro, RW-11+)
- Tauri 2 tiene soporte móvil, pero el proyecto usa Next.js static export y plugins desktop; no se
  evalúa ni promete. La web app podría servir como experiencia móvil básica si se adapta el layout
  compacto (ya existe `useCompact`).

## 6. Pruebas previstas

- Unitarias de `PlatformAdapter` y capabilities en jsdom (web).
- Pruebas de `TauriVaultFileSystem` con filesystem en memoria (mock del módulo) y prueba manual en
  el binario Tauri Linux.
- Regresión: `pnpm build` (web) y `pnpm build:desktop` + `pnpm desktop:build` (cuando cambie el
  shell).
- Verificar que el bundle web no incluye módulos nativos (grep en `out/` o fallo de import
  dinámico controlado).
