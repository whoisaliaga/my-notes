# RW-01.0 Baseline Report — Estado real del repositorio y validación de RW-00.0

**Fase:** RW-01.0
**Fecha de ejecución:** sesión actual (comandos reproducibles abajo).
**Método:** inspección no destructiva; no se crearon ramas, commits ni push; no se modificó código.

## 1. Estado del repositorio (verificado)

| Dato | Comando | Resultado |
| --- | --- | --- |
| Rama activa | `git branch --show-current` | `main` |
| HEAD | `git rev-parse HEAD` | `6debc93b9ceffb331401051632867e7ef77cfd71` |
| Último commit | `git log --oneline -8` | `6debc93 feat(editor): collapsible toggle block with markdown details projection and toolbar option` |
| Ramas locales/remotas | `git branch -a` | `feat/pkms`, `* main`, `remotes/origin/main` |
| Staged | `git diff --cached --stat` | vacío (0 archivos) |
| Unstaged (tracked) | `git diff --stat` | 3 archivos: `src/editor/EditorPane.tsx` (+3), `src/editor/Toolbar.tsx` (-39/+1), `src/editor/extensions.tsx` (+2) |
| No trackeados | `git ls-files --others --exclude-standard` | `docs/research-workspace/**` (26 archivos de RW-00.0) + 5 archivos de `src/editor/` (Option 3.1–3.3) |
| Working tree final | `git status --short` | Igual al inicial + los 6 documentos nuevos de RW-01.0 bajo `docs/research-workspace/`; sin cambios en `src/` |

### 1.1 Clasificación de archivos

1. **Cambios preexistentes del editor (Option 3.1–3.3, preservados):**
   - Modificados: `src/editor/EditorPane.tsx`, `src/editor/Toolbar.tsx`, `src/editor/extensions.tsx`
   - Nuevos sin trackear: `src/editor/blockActions.ts`, `src/editor/InlineMenus.tsx`,
     `src/editor/InlineMenus.test.tsx`, `src/editor/slashMenu.ts`, `src/editor/slashMenu.test.ts`
2. **Documentación generada en RW-00.0:** `docs/research-workspace/` (16 documentos principales,
   8 ADRs y 2 `README.md` de índice = 26 archivos), sin trackear.
3. **Otros cambios no reconocidos:** ninguno.
4. **Cambios nuevos de RW-01.0:** solo 6 documentos nuevos en `docs/research-workspace/` y
   actualizaciones de ADRs/documentos de RW-00 ya existentes dentro de `docs/research-workspace/`
   (ningún archivo fuera de esa carpeta).

## 2. Entorno y toolchain

| Herramienta | Resultado |
| --- | --- |
| Node.js | `v26.14.0` |
| pnpm | `11.29.0` |
| Rust | `rustc 1.100.1 (20ddd017e 2026-11-25)` |
| Cargo | `cargo 1.100.1 (3acc79c0c 2026-11-05)` |
| Toolchain activa | `stable-x86_64-unknown-linux-gnu (default)` |
| WebKitGTK 4.1 | `2.52.6` (pkg-config) |
| librsvg | `2.62.1` (pkg-config) |
| ayatana-appindicator3 | `0.5.94` (pkg-config) |
| libxdo (`xdo.pc`) | **NO ENCONTRADO** (`Package 'xdo' was not found in the pkg-config search path`). `docs/desktop.md` lo lista como prerequisito (`libxdo-dev`). No bloqueó `cargo check --offline` (no enlaza), pero podría afectar una compilación completa si no está instalado. No se instaló nada. |

### 2.1 Configuración Tauri verificada

- `src-tauri/tauri.conf.json`: `productName: my-notes`, `version: 0.1.0`,
  `identifier: dev.mynotes.pkms`, ventana `main` 1320×860 (min 780×520), `bundle.targets: ["deb"]`,
  CSP con `connect-src 'self' ipc: http://ipc.localhost https://api.github.com https://github.com`.
- `src-tauri/Cargo.toml`: `tauri = "2"`, `serde`, `serde_json`, `keyring = "3"` (features
  `async-secret-service`, `async-io`, `crypto-rust`), edition 2021, `rust-version = "1.77"`.
- `src-tauri/capabilities/default.json`: ventana `main`, único permiso `core:default`
  (sin fs/dialog/opener/shell).
- `src-tauri/src/lib.rs`: comandos `keychain_set`, `keychain_get`, `keychain_delete`;
  `src-tauri/src/keychain.rs` implementa con `keyring::Entry`.

## 3. Verificaciones técnicas ejecutadas

Todos los comandos se ejecutaron en `/home/judainho/Desktop/my-notes` (salvo `cargo check`, en
`src-tauri/`). Duración medida con `date +%s` en la misma shell.

| Comando | Exit code | Duración | Resultado | Advertencias / errores |
| --- | --- | --- | --- | --- |
| `pnpm typecheck` (`tsc --noEmit`) | **0** | 1 s | Sin errores | Ninguno |
| `pnpm test` (`vitest run`) | **0** | 11 s (Vitest interno: 9.17 s) | `Test Files 33 passed (33)` · `Tests 360 passed (360)` | Vitest informa sugerencia sobre `pool: 'vmThreads'` (no es error) |
| `pnpm build` (`next build`) | **0** | 8 s | Next.js 16.5.3 (Turbopack): compilado en 3.0 s, TypeScript 1.159 s, 3/3 páginas estáticas (`/` y `/_not-found`) | Ninguno |
| `cargo check --offline` (en `src-tauri/`) | **0** | 44 s | Compila `my-notes 0.1.0` con `tauri 2.13.1`, `tauri-build 2.8.1`, `tauri-macros 2.8.1`, `keyring 3.6.3`, `webkit2gtk 3.1.0`, `tao 0.38.0` | Sin errores en la salida capturada; no se ejecutó `cargo build` ni `pnpm desktop:build` |

Observaciones:
- `pnpm build` no modificó archivos versionados: `git status --short` quedó igual (los artefactos
  `.next/`, `out/`, `*.tsbuildinfo`, `next-env.d.ts` están en `.gitignore`).
- No se ejecutó `pnpm build:desktop` ni `pnpm desktop:build`: el primero es un static export
  (`NEXT_OUTPUT=export next build`), el segundo implica compilación/link Rust y empaquetado, fuera
  del pedido de baseline; se recomienda ejecutarlos en RW-01.4.
- No se ejecutó la aplicación interactivamente ni con datos personales.
- La falta de `xdo.pc` y la ausencia de red/configuración de OAuth no bloquean `typecheck`,
  `test`, `build` ni `cargo check` (todos PASS).

## 4. Validación de los entregables de RW-00.0

### 4.1 Existencia

| Entregable pedido en RW-00.0 | Archivo | Resultado |
| --- | --- | --- |
| PRODUCT_VISION | `docs/research-workspace/PRODUCT_VISION.md` | OK |
| CURRENT_STATE_AUDIT | `docs/research-workspace/CURRENT_STATE_AUDIT.md` | OK |
| GAP_ANALYSIS | `docs/research-workspace/GAP_ANALYSIS.md` | OK |
| TARGET_ARCHITECTURE | `docs/research-workspace/TARGET_ARCHITECTURE.md` | OK |
| STORAGE_ARCHITECTURE | `docs/research-workspace/STORAGE_ARCHITECTURE.md` | OK |
| FILE_MANAGEMENT_DESIGN | `docs/research-workspace/FILE_MANAGEMENT_DESIGN.md` | OK |
| PDF_ENGINE_DESIGN | `docs/research-workspace/PDF_ENGINE_DESIGN.md` | OK |
| ACADEMIC_REFERENCE_DESIGN | `docs/research-workspace/ACADEMIC_REFERENCE_DESIGN.md` | OK |
| GOOGLE_DRIVE_INTEGRATION | `docs/research-workspace/GOOGLE_DRIVE_INTEGRATION.md` | OK |
| SYNC_ARCHITECTURE | `docs/research-workspace/SYNC_ARCHITECTURE.md` | OK |
| PLATFORM_COMPATIBILITY | `docs/research-workspace/PLATFORM_COMPATIBILITY.md` | OK |
| SECURITY_ARCHITECTURE | `docs/research-workspace/SECURITY_ARCHITECTURE.md` | OK |
| TESTING_STRATEGY | `docs/research-workspace/TESTING_STRATEGY.md` | OK |
| DEVELOPMENT_ROADMAP | `docs/research-workspace/DEVELOPMENT_ROADMAP.md` | OK |
| RISK_REGISTER | `docs/research-workspace/RISK_REGISTER.md` | OK |
| RW_00_REPORT | `docs/research-workspace/RW_00_REPORT.md` | OK |

**Total:** 16 documentos principales. Existen y no están vacíos.

### 4.2 ADRs

Los 8 ADR existen en `docs/research-workspace/adr/`:
`ADR-0001-canonical-persistence-model.md`, `ADR-0002-vault-design.md`,
`ADR-0003-document-identity.md`, `ADR-0004-pdf-annotations-storage.md`,
`ADR-0005-sync-architecture.md`, `ADR-0006-google-drive-oauth.md`,
`ADR-0007-github-google-drive-coexistence.md`, `ADR-0008-web-desktop-compatibility.md`.

Estado de cada uno (verificado con `grep -n 'Estado'`): **todos `PROPOSED`**. Ninguno está
`ACCEPTED`.

### 4.3 ¿Por qué 26 archivos si los entregables principales suman 24?
- 16 documentos principales (incluye `RW_00_REPORT.md`) + 8 ADRs = **24 entregables principales**.
- Hay **2 archivos adicionales de navegación**: `docs/research-workspace/README.md` y
  `docs/research-workspace/adr/README.md` (índices con enlaces a los documentos y tabla de ADR).
- 24 + 2 = **26 archivos**. No es un error ni un archivo inesperado.

### 4.4 Coherencia de enlaces y referencias cruzadas
- Se verificaron todos los enlaces Markdown relativos de `docs/research-workspace/**`: **no hay enlaces rotos**.
  El único resultado inicial fueron dos falsos positivos en `STORAGE_ARCHITECTURE.md` §4:
  `[label](path.md)` y `[📎 name](path)` son ejemplos literales dentro de code spans, no enlaces.
- Los dos únicos documentos no enlazados desde otro archivo son los dos `README.md` (son índices).
- Las fases referenciadas en los documentos son consistentes: `RW-00` a `RW-11` (la
  autoridad de dependencias es `DEVELOPMENT_ROADMAP.md`).

### 4.5 Revisión de evidencia respecto del código fuente
- Se verificaron con `grep -n`/`sed -n` las líneas citadas en los docs de RW-00.
- Se encontraron referencias de línea imprecisas (por ejemplo `markdown.ts:76-82` en lugar de
  `64-73`, `markdown.ts:238-249` en lugar de `212-222`, `layout.ts:73-79` en lugar de `80-88`,
  `types.ts:137-148` en lugar de `169-180`, `validation.ts:149-161` en lugar de `149-158`,
  `extensions.tsx:24/26` en lugar de `36/38`, `repository.ts:886-914` en lugar de `894-914`).
  **Ninguna conclusión cambia**; se corrigieron las referencias en los documentos de RW-00
  (listados en §7 del informe `RW_01_0_REPORT.md`).
- Las conclusiones sobre pérdida de Markdown, allow-list, hashes, esquema Dexie y estado GitHub
  coinciden con el código.

### 4.6 Contradicciones arquitectónicas detectadas y resueltas
1. `ACADEMIC_REFERENCE_DESIGN.md` recomendaba implementar formatters propios IEEE/APA 7 como
   primera opción; D-07 establece evaluar Citation.js y usar un motor CSL compatible,
   reservando formatters propios solo si hay necesidad técnica demostrada. Se actualizó
   `ACADEMIC_REFERENCE_DESIGN.md` §6.1 para reflejar D-07.
2. `STORAGE_ARCHITECTURE.md` mencionaba debounce de vault de 500–800 ms; D-03 fija 1 s inicial
   para materialización al vault (el autosave del editor actual sigue en 800 ms,
   `src/state/workspace.ts:128`). Se actualizó la referencia en `STORAGE_ARCHITECTURE.md` y ADR-0002.
3. `GOOGLE_DRIVE_INTEGRATION.md` y ADR-0006 describían `drive.appdata` como opción inicial; D-05
   fija `drive.file` como scope inicial y deja `drive.appdata` solo si aparece una necesidad
   concreta. Se actualizaron ambos.

## 5. Revisión del editor (resumen)
Detalle completo en `EDITOR_PENDING_CHANGES_REVIEW.md`.
- Option 3.1 (slash menu): implementado en `src/editor/slashMenu.ts` (296 líneas), registrado en
  `extensions.tsx:212`; 14 tests verdes en `slashMenu.test.ts`.
- Option 3.2 (bubble menu): implementado en `src/editor/InlineMenus.tsx`, montado en
  `EditorPane.tsx:354`; cubierto por `InlineMenus.test.tsx` (12 tests, incluida lógica de tabla).
- Option 3.3 (barra de tablas): implementado en `src/editor/InlineMenus.tsx` (`TableToolbar`),
  montado en `EditorPane.tsx:252`; 10 acciones; cubierto por 7 tests de tabla.
- Estado: funcional, tests verdes, **sin commitear**.
- Cobertura faltante y mejoras identificadas: ver documento de revisión (interacción DOM del popup,
  accesibilidad del bubble menu al navegar con teclado, clamping del popup, etc.).

## 6. Bloqueos y limitaciones de la evidencia

1. **No verificado en runtime:** la app no se ejecutó interactivamente; UI, Tauri, keychain,
   clipboard y flujos reales de GitHub no se validaron en ejecución en esta fase.
2. **`libxdo` no detectado** por pkg-config: puede afectar un build completo futuro; no se instaló
   (restricción de la fase). `cargo check --offline` pasó.
3. **Sin red:** OAuth real y GitHub real no se probaron. No se descargó ningún paquete.
4. **Sin dependencias nuevas:** Playwright y `@axe-core/playwright` no están instalados; solo se
   proponen (D-08).

## 7. Conclusión de baseline
- `pnpm typecheck`: **PASS** (exit 0)
- `pnpm test`: **PASS** (exit 0; 33 archivos, 360 tests)
- `pnpm build`: **PASS** (exit 0)
- `cargo check --offline`: **PASS** (exit 0)
- RW-00 deliverables: **PASS** (16 docs + 8 ADRs, todos PROPOSED, sin enlaces rotos reales)
- Sin bloqueos para iniciar RW-01.1, sujeto a autorización del propietario.
