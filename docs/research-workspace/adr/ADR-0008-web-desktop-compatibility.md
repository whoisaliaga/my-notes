# ADR-0008 — Compatibilidad entre web y desktop

- **Estado:** ACCEPTED
- **Fecha de aceptación:** 2027-01-02
- **Decisión aprobada:** D-08 y D-09. **Fase prevista de implementación:** RW-02 (adaptadores) y transversal; Playwright/axe en RW-01.3.
- **Fecha:** RW-00.0
- **Decisores:** propietario del proyecto
- **Documentos relacionados:** `PLATFORM_COMPATIBILITY.md`, ADR-0002, ADR-0006, `docs/desktop.md`

## Contexto

La app corre como web (Next.js + IndexedDB) y como app de escritorio Tauri 2 en Linux. Las
nuevas capacidades (vault real, watcher, diálogos nativos, keychain, OAuth loopback, PDF worker,
referencias) dependen en parte de APIs nativas que el navegador no ofrece. Se debe evitar que la
web se rompa silenciosamente y definir qué se puede hacer en cada plataforma.

## Decisión

1. **Adaptador de plataforma** (`src/platform/PlatformAdapter`) con capabilities explícitas:
   `filesystem`, `fileDialog`, `opener`, `secureKeychain`, `fileSystemAccessApi`, `watcher`,
   `print`.
2. **Tauri Linux es la plataforma primaria** para vault, watcher, Drive y keychain. Web
   mantiene: editor, búsqueda, grafo, import/export (MD/HTML/DOCX/PDF/ZIP), backup/restore,
   sync GitHub con token en memoria; sin vault en disco (salvo File System Access API opcional
   en Chromium si se decide) y sin Google Drive en RW-07.
3. **Progressive enhancement:** la UI muestra deshabilitadas las funciones que requieren FS/k
   nativo con un mensaje claro; nunca falla por ausencia de Tauri.
4. **Imports nativos dinámicos** (`@tauri-apps/plugin-fs`, `dialog`, `opener`) detrás de
   `PlatformAdapter`; `src/domain/**` no conoce Tauri.
5. **Capabilities Tauri mínimas y scoped** al vault. Sin plugin `shell`. No `fs:default` global.
6. Todo cambio de CSP se aplica en `next.config.ts` y `src-tauri/tauri.conf.json`.
7. Los builds/plataformas futuras (Windows, macOS, Android, iOS) se documentan en
   `PLATFORM_COMPATIBILITY.md`; no se promete soporte no verificado.

## Alternativas consideradas

| Alternativa | Evaluación |
| --- | --- |
| Solo desktop Tauri (abandonar web) | Rechazada: se pide preservar la implementación web existente (y sus tests/build). |
| Solo web con File System Access API | Rechazada: no soporta Firefox/Safari y no permite loopback OAuth; se ofrece como opción parcial en Chromium. |
| **Desktop primario + web degradado con adaptador de capacidades** | **Adoptada**: preserva la web, da experiencia completa en Linux. |

## Consecuencias

- Hay que testear el build web en cada fase (`pnpm build`, `pnpm test`, `pnpm typecheck`).
- La matriz de capacidades se actualiza al agregar cada módulo.
- La experiencia web puede diferir de la desktop; se documenta en UI.

## Evidencia

- `src/sync/tokenStore.ts:39` (`isTauriRuntime`), `src-tauri/capabilities/default.json`,
  `src-tauri/tauri.conf.json`, `next.config.ts:12-25`, `docs/desktop.md`.

## Seguimiento

- Implementar `src/platform` en RW-02; pruebas web/desktop por fase.

## Anexo RW-01.0 — recomendaciones registradas

- **D-08** (`ARCHITECTURE_DECISION_REGISTER.md`): proponer Playwright y `@axe-core/playwright`
  (o alternativa compatible) para E2E, accesibilidad y regresión; diferenciar pruebas web de las
  específicas de Tauri; no asumir que Playwright sobre un navegador convencional valida el
  webview ni las APIs nativas de escritorio.
- **D-09**: Linux Tauri como plataforma primaria; mantener la versión web operativa; feature
  detection y platform adapters; no implementar Windows, macOS ni plataformas móviles todavía.
- Estado: **ACCEPTED** (2027-01-02) por aprobación explícita del propietario en RW-01.1. Restricciones: Playwright y axe se incorporan en RW-01.3; no se implementan plataformas adicionales en esta etapa.
