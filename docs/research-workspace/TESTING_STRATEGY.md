# Testing Strategy — Research Workspace

**Estado:** PROPUESTA (RW-00.0).
Aplica a todo el roadmap (actividad transversal).
Herramientas existentes: Vitest 5.1.2, jsdom, `fake-indexeddb` 6.2.9, `@testing-library/react`
16.3.3, `@testing-library/jest-dom`, `@testing-library/user-event`.

## 1. Línea base verificada en RW-00.0

| Comando | Resultado |
| --- | --- |
| `pnpm typecheck` | exit 0 |
| `pnpm test` | 33 archivos de test, **360 tests passed**, 4.14 s |
| `git status` | 3 modificados + 5 sin trackear (editor Option 3.1–3.3), sin commitear |

Cobertura existente por área (ver detalle en `CURRENT_STATE_AUDIT.md` §2.1): data 41, domain 108,
editor 48 (incluye 12+14 del working tree), state 19, sync 80, UI 61.

**Ausencias confirmadas:** no hay Playwright/Cypress en `package.json`, no hay suite E2E, no hay
tests de accesibilidad automatizada, no hay benchmarks de performance, no hay tests de seguridad
dedicados, no hay CI (decisión ADR-9: verificación local).

## 2. Pirámide de pruebas propuesta

```mermaid
flowchart TB
  E["E2E / UI (Playwright web; manual/WebDriver desktop)"] --> I["Integración (Dexie + repositorios + adaptadores en memoria)"]
  I --> U["Unitarias puras (domain, parsers, formaters, vault path, sync planners)"]
  U --> P["Property-based / fuzz load (opcional: fast-check)"]
  E --> S["Seguridad, accesibilidad y performance (transversal)"]
```
### 2.1 Unit tests (obligatorios)
- TODO módulo nuevo en `src/domain/**` y `src/vault/**` (funciones puras):
  - parsers BibTeX/RIS (`src/domain/bibtex.ts`, `ris.ts`) con fixtures por tipo y malformados;
  - formateadores IEEE/APA 7 con snapshots por tipo y orden;
  - modelo de anotaciones PDF (anclas, reanclaje, exportación);
  - path mapping/normalización y validación de nombres;
  - planificación de sync (tres vías, tombstones, idempotencia, conflictos);
  - validación de esquema del vault y manifiesto.
- Cualquier bug corregido agrega primero un test que lo reproduce (RED→GREEN), como en el resto
  del repo.

### 2.2 Integration tests
- `PkmsRepository` y migraciones Dexie con `fake-indexeddb` (patrón existente):
  - v1→v2 (ya existe), v2→v3 (`references`), v3→v4 (`pdfAnnotations`), v4→v5 (`syncOps`/`files`)
    con fixtures de la versión anterior y verificación de que los datos previos no se alteraron.
- `VaultFileSystem` con `MemoryVaultFileSystem`: escribir, leer, mover, renombrar, copiar, trash,
  restore, watcher simulado, colisiones, symlink (mock), path traversal.
- `BackupArchive` v1 y v2: export/import replace y merge idempotente.
- `GitHubSyncProvider` con `InMemoryGitHubTransport` (los 28 tests actuales de `syncEngine` +
  contrato nuevo).
- `GoogleDriveSyncProvider` con `FakeGoogleDriveTransport` en memoria (nunca red real).
- `VaultWriter` + `Dexie`: materialización y reconstrucción completa desde vault.
- `PDF engine`: PDF.js con PDFs fixture pequeños; extracción de texto; anotaciones sidecar +
  Dexie.
- `References`: CRUD, búsqueda, duplicados, asociación con PDF/notas; Crossref con `fetch`
  mockeado.

### 2.3 End-to-end tests
- **D-08 (RW-01.0):** se proponen **Playwright** y **`@axe-core/playwright`** (o alternativa
  compatible) como devDependencies a agregar en RW-01.3 con autorización del propietario. Las
  pruebas de navegador convencional validan la **versión web**; la verificación de Tauri (webview,
  vault, watcher, keychain, loopback OAuth, diálogos nativos) se realiza aparte en el binario
  Linux y no se considera cubierta por Playwright.
- **Web (Playwright, a agregar en RW-01 como devDependency si el propietario lo aprueba):**
  - crear libreta/capítulo/página, escribir, autosave (estado `saved`), recargar y verificar;
  - importar Markdown (archivo y carpeta), exportar MD/HTML/DOCX/ZIP, backup y restore;
  - búsqueda global, wiki link y backlinks, grafo, plantillas;
  - PDF: abrir desde archivo, navegar, anotar, reabrir;
  - referencias: agregar por DOI (mock de red), insertar cita, ver bibliografía.
- **Desktop Linux (Tauri):** Playwright no controla el webview Tauri; usar `tauri-driver` con
  WebDriver si está disponible en la versión de Tauri 2, o una checklist manual documentada
  (crear archivo en vault, watcher ante cambio externo, keychain, abrir con app externo). El
  resultado real se reporta, nunca se simula.
- **No** se ejecutan E2E contra GitHub/Google Drive reales en la suite; las pruebas reales son
  manuales, documentadas y con cuenta de prueba del propietario.

### 2.4 Regression tests
- La suite actual (360 tests) es la línea base: **ningún sprint puede terminar con un test
  existente rojo**.
- Por cada capacidad existente que se toque (editor, markdown, export, sync, backup), agregar un
  test que pruebe que el comportamiento anterior se conserva. En particular:
  - `renderMarkdown`/`markdownToDoc` para nodos existentes;
  - `buildNotebookFiles` con layout v2;
  - `syncNotebook` push/pull/conflict;
  - `exportBackup`/`importBackup`.
- Al cambiar código compartido (opciones, parsers, helpers), ejecutar el chequeo diferencial
  descripto por la metodología ODD: comparar la salida anterior y la nueva para los comandos que
  comparten código.

### 2.5 Security tests (obligatorios por fase)
1. Path traversal en vault y en importación de repos/backups: `../`, `..\`, `/abs`, NUL, nombres
   reservados de Windows, unicode.
2. Symlink fuera del vault: rechazado.
3. XSS: Markdown con `<script>`, `<img onerror>`, `javascript:` links, SVG con `<script>`.
4. Tokens: ningún valor de keychain aparece en `docs`, `settings`, backup, vault materializado ni
   mensajes de error (test que serializa todo).
5. Tamaños: archivo > límite, PDF truncado/malformado, backup con JSON inválido → error sin
   escritura parcial.
6. Backup/JSON malicioso: Zod rechaza estructura inválida; `isSafeRepoPath` rechaza rutas.
7. BibTeX/RIS malformados → no crash, no ejecución.
8. CSP: orígenes permitidos exactos.

### 2.6 Accessibility tests
- `@axe-core/playwright` (o alternativa compatible) en Playwright (a agregar en RW-01.3) sobre
  las pantallas principales: árbol de librería, editor, explorador, visor PDF, dialogs.
- Test manual de navegación por teclado (Ctrl+K, Tab, Enter, Esc, árbol con flechas, F2, Delete).
- Reglas: landmarks, `aria-label` en iconos, focus visible, contraste AA, formularios con labels.

### 2.7 Performance tests (benchmarks; valores a medir, no afirmados)
Escenarios pedidos y métricas:
| Escenario | Métrica | Objetivo inicial propuesto (a validar) |
| --- | --- | --- |
| 1.000 notas | tiempo de arranque hasta UI lista | < 2 s (desktop Linux) |
| 10.000 notas | búsqueda de título/contenido | < 300 ms p95 (NFR-4 actual: < 300 ms) |
| 1.000 notas | render del árbol | < 200 ms (NFR-4 actual) |
| 100 PDFs | abrir visor y primer render de página | < 1 s |
| 1.000 PDFs | indexar texto (incremental, tras apertura) | medir throughput; no bloquear UI |
| PDF de 100 MB / 500 páginas | memoria pico y tiempo a primer render | mem ≤ 500 MB, primer render < 1.5 s |
| Vault de varios GB | listar carpeta y reconciliar índice | < 2 s con índice; medir escaneo completo |
| Offline prolongado (1000 ops encoladas) | replay sin duplicados, tiempo | < 60 s; 0 pérdidas |
| Conflictos entre dispositivos | detección y conflicto explícito | 0 sobrescrituras silenciosas |

El benchmark se ejecuta en el entorno del propietario y los resultados reales se documentan; no se
inventan métricas. Como base, existen NFR-4 (< 200 ms árbol, < 300 ms búsqueda) que hasta ahora
no tienen prueba ejecutable en el repo.
## 3. Escenarios de falla obligatorios (sync/vault/storage)
- Pérdida de conexión durante push/pull (corte a mitad de operación).
- Interrupción durante una escritura de archivo (matar proceso; `.tmp` queda huérfano).
- Fallo durante una migración Dexie (transacción abortada; DB anterior intacta).
- Conflictos simultáneos (dos cambios en el mismo archivo en ambos proveedores).
- Archivo eliminado externamente desde el sistema operativo.
- Carpeta renombrada externamente.
- Token expirado / refresh fallido (`invalid_grant`).
- Permiso revocado en Google Drive o GitHub.
- Cuota excedida / rate limit (403).
- Page token vencido (410) → full resync.
- Restauración completa desde backup JSON en una DB vacía (y desde vault sin IndexedDB).
- Borrado masivo accidental → guarda pide confirmación; trash permite restaurar.

## 4. Property-based testing (evaluar)
`fast-check` como devDependency opcional (requiere aprobación, no está instalado). Candidatos:
- `escapeInline`/`renderMarkdown` no produce Markdown inválido para textos arbitrarios.
- Round-trip BibTeX/RIS: parse(export(ref)) conserva campos principales.
- Normalización de paths: resultado siempre dentro del root o rechazo.
- `canonicalStringify` determinista (ya hay test básico en `domain.test.ts:117`).
## 5. Matriz de verificaciones por fase
| Fase | Unitarias nuevas | Integración | E2E | Seguridad | Performance |
| --- | --- | --- | --- | --- | --- |
| RW-01 | editor (reading/typography/numbering) | settings | Playwright base + regresión UI | payload XSS | baseline |
| RW-02 | vault path/manifest/atomic | vault con FS en memoria + migración | desktop manual vault | path traversal/symlink | 1000 notas |
| RW-03 | explorador helpers | watcher/CRUD con FS en memoria | desktop manual explorador | colisiones/trash | listado 10k archivos |
| RW-04 | PDF helpers | PDF.js fixtures | abrir/navegar/zoom | PDF malformado | PDF 100 MB/500 págs |
| RW-05 | anotaciones/anclas | sidecar+Dexie | anotar/reabrir/renombrar | contenido de anotaciones escapado | memoria render |
| RW-06 | BibTeX/RIS/formaters/Crossref | references repo + migración v3 | bibliografía en editor | parser malformado/red mock | 1000 refs |
| RW-07 | PKCE/Drive mapping/resumable | FakeDriveTransport + coordinator | manual cuenta de prueba | OAuth state/scope/token storage | subida de archivos grandes |
| RW-08 | search operators/PDF index | search across PDFs/files | búsqueda global | límites de input | 1000/10000 notas |
| RW-09/10 | SRS/AI consent | stores | manual | consentimiento IA | — |
| RW-11 | — | builds | matriz de plataformas | capabilities | arranque por plataforma |

## 6. Gates de calidad (Definition of Done de pruebas)
Cada unidad de trabajo debe terminar con:
1. `pnpm typecheck` exit 0.
2. `pnpm test` exit 0 (todos los tests previos + nuevos).
3. `pnpm build` exit 0 (web) y `pnpm desktop:build` cuando cambie frontend/desktop.
4. Tests nuevos que cubran cada requisito/regla nueva, más tests de regresión de lo existente
   tocado.
5. Escenarios de falla definidos para la fase, ejecutados y documentados (comando, resultado,
   limitaciones).
6. Evidencia registrada en el documento de la fase/ODD (commit, comandos, salida real).
## 7. Cosas que NO se consideran prueba
- Mockear la integración y presentarla como validación real (NFR-9).
- Tests que solo verifican que un componente renderiza sin ejercer la regla de negocio.
- Afirmar performance sin medirla.
