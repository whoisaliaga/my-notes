# Target Architecture — Research Workspace

**Estado:** PROPUESTA (RW-00.0). No implementa código.
**Decisión central:** mantener el monolito modular React/TypeScript + Tauri, separando por capas
puras, adaptadores de plataforma y un motor de almacenamiento/sincronización desacoplado de
GitHub. Ver ADR-0001..ADR-0008 en `adr/`.

## 1. Vista general de la arquitectura objetivo

```mermaid
flowchart TB
  subgraph Shell["7.1 Application Shell (Next.js App Router + React 19 + Tauri 2)"]
    Nav["Navegación / pestañas / paneles / workspaces"]
    Prefs["Preferencias / comandos / command palette"]
    OS["Integración con el SO (abrir, revelar, file dialogs, single-instance)"]
  end

  subgraph Features["Módulos de producto"]
    KM["7.2 Knowledge Management\nnotas, editor, jerarquía, wikilinks, backlinks, grafo, tags, plantillas"]
    DM["7.3 Document Management\nvault, carpetas, import/export, adjuntos, watcher, integridad"]
    PDF["7.4 PDF Research Engine\nvisor, navegación, marcadores, anotaciones"]
    REF["7.5 Academic Reference Manager\nBibTeX/RIS/CSL, DOI, IEEE/APA 7, citas, bibliografía"]
    SRCH["7.8 Search Engine\nnotas, archivos, metadatos, texto PDF, operadores"]
    LEARN["7.9 Learning Engine (futuro)\nflashcards, SRS"]
    AI["7.10 AI Research Engine (futuro, opt-in)\nresumen, traducción, chat, semántica"]
  end

  subgraph Core["Núcleo de infraestructura"]
    STORAGE["7.6 Storage Engine\nVault, IndexedDB/Dexie, índices, caché, migraciones, backup, recuperación"]
    SYNC["7.7 Synchronization Engine\nSyncCoordinator, OperationQueue, ConflictResolver"]
    PLAT["Platform Adapter\nTauri (fs/dialog/opener/keychain) | Web (IDB / File System Access API opcional)"]
  end

  subgraph External["Sistemas externos"]
    FS[("Vault en disco\narchivos reales")]
    IDB[("IndexedDB / Dexie\níndices y estado operativo")]
    KC[("OS Keychain\ntokens OAuth")]
    GH["GitHub REST API"]
    GD["Google Drive API v3"]
    CR["Crossref API"]
  end

  Shell --> KM
  Shell --> DM
  Shell --> SRCH
  DM --> PDF
  DM --> REF
  KM --> SRCH
  REF --> CR
  DM --> STORAGE
  KM --> STORAGE
  PDF --> STORAGE
  REF --> STORAGE
  SRCH --> STORAGE
  STORAGE --> PLAT
  PLAT --> FS
  STORAGE --> IDB
  SYNC --> STORAGE
  SYNC --> GH
  SYNC --> GD
  PLAT --> KC
  LEARN -.futuro.-> STORAGE
  AI -.futuro.-> STORAGE
  DM --> SYNC
```

## 2. Reglas de dependencias entre capas

| Capa | Puede depender de | Nunca depende de |
| --- | --- | --- |
| `src/domain/**` | nada (TS puro) | React, Dexie, Tauri, red |
| `src/platform/**` (nuevo) | `src/domain` | `src/data`, `src/ui`, `src/state` |
| `src/data/**` | `src/domain`, `src/platform` (solo a través de interfaces) | `src/ui`, `src/state`, `src/editor` |
| `src/vault/**` (nuevo) | `src/domain`, `src/platform` | `src/ui`, `src/state` |
| `src/sync/**` | `src/domain`, `src/data`, `src/vault` | DOM, React, red directa (inyecta transportes) |
| `src/editor/**` | `src/domain`, `src/data/clientRepos`, `src/state` | Tauri directo |
| `src/pdf/**` (nuevo) | `src/domain`, `src/data`, `src/platform` | `src/ui` |
| `src/ui/**` | todo lo anterior a través de stores/hooks | Dexie directo |

Esta regla extiende el principio ya documentado en `docs/architecture.md` §7 ("Limits between
components") y permite testear todo lo nuevo con dobles (memoria, fake-indexeddb, mocks de
transporte y de filesystem).

## 3. Contratos transversales propuestos

Nombres orientativos; el propietario deberá aprobarlos en RW-01. Todos viven en `src/domain` o en
`src/platform` según su pureza.

```ts
// src/platform/types.ts
export type PlatformKind = "web" | "tauri";
export interface PlatformCapabilities {
  filesystem: boolean;          // vault real en disco
  fileDialog: boolean;          // abrir/guardar con diálogo nativo
  opener: boolean;              // abrir/revelar con apps externas
  secureKeychain: boolean;      // keychain del SO
  fileSystemAccessApi: boolean; // web: Chromium opcional
  watcher: boolean;             // detección de cambios externos
  print: boolean;               // PDF vía window.print
}
export interface PlatformAdapter {
  kind: PlatformKind;
  capabilities: PlatformCapabilities;
  fs: VaultFileSystem | null;   // null en web sin FS Access API
  secureStore: SecureStore;     // keychain en Tauri; memoria en web
  openExternal(pathOrUrl: string): Promise<void>;
  revealInOs(path: string): Promise<void>;
}
export interface SecureStore {
  get(service: string, key: string): Promise<string | null>;
  set(service: string, key: string, value: string): Promise<void>;
  delete(service: string, key: string): Promise<void>;
}
export interface VaultFileSystem {
  root(): Promise<string>;
  readText(relPath: string): Promise<string>;
  readBytes(relPath: string): Promise<Uint8Array>;
  writeAtomic(relPath: string, bytes: Uint8Array | string): Promise<{ sha256: string }>;
  mkdirp(relPath: string): Promise<void>;
  rename(fromRel: string, toRel: string): Promise<void>;
  copy(fromRel: string, toRel: string): Promise<void>;
  remove(relPath: string): Promise<void>;          // a papelera de la app, nunca rm directo
  list(relDir: string): Promise<FileEntry[]>;       // {path, kind, size, mtimeMs}
  watch(dirRel: string, cb: (events: FileEvent[]) => void): Promise<Unwatch>;
  exists(relPath: string): Promise<boolean>;
  stat(relPath: string): Promise<FileStat | null>;
}
```

```ts
// src/sync/types.ts
export type ProviderId = "github" | "google-drive";
export interface SyncProvider {
  id: ProviderId;
  /** Operaciones que el proveedor puede escribir (rutas o prefijos) */
  canWrite(path: string): boolean;
  pull(scope: SyncScope): Promise<PullResult>;
  push(plan: PushPlan): Promise<PushResult>;
  resolveConflict?(conflict: ConflictRecord, choice: ConflictChoice): Promise<void>;
  validateCredentials(): Promise<ProviderAccount>;
}
export interface SyncCoordinator {
  register(provider: SyncProvider): void;
  requestSync(scope: SyncScope, trigger: "manual" | "after-save" | "interval" | "online"): Promise<SyncRunReport>;
  resolveConflict(conflictId: string, choice: ConflictChoice): Promise<void>;
  status(): Promise<SyncStatusSnapshot>;
}
```

El contrato concreto de proveedores y la regla de escritor único se detallan en
`SYNC_ARCHITECTURE.md` y ADR-0005/ADR-0007.

## 4. Mapa de módulos (7.1 – 7.10)

### 7.1 Application Shell

**Responsabilidad:** navegación entre libretas/notas/archivos, pestañas, paneles
(izquierdo/centro/derecho), workspaces, preferencias, system de comandos, integración con el SO.

**Estado actual:** `src/app/layout.tsx`, `src/app/page.tsx`, `src/ui/Workspace.tsx`,
`TopBar.tsx`, `LibraryPanel.tsx`, `CenterPane.tsx`, `InspectorPanel.tsx`, `usePanels.ts`,
`useCompact.ts`, `src/state/workspace.ts` (settings: `theme`, `leftPanelWidth`,
`rightPanelWidth`, `leftCollapsed`, `rightCollapsed`, `focusMode`; `AUTOSAVE_DELAY_MS = 800`),
`SearchDialog.tsx` (command palette con comandos de tema y foco, búsqueda con `tag:`/`notebook:`).

**Brechas:** pestañas múltiples (hoy una página seleccionada), workspaces guardados, diálogo de
preferencias, comandos extensibles, integración SO (abrir archivo desde el SO, "revelar en
carpeta", recientes), manejo de ventana única/múltiples ventanas.

**Objetivo:** agregar un store `useTabs` (lista de `{kind:"page"|"file"|"pdf", id, title,
pinned}`) y un registro de comandos (`CommandRegistry`) que unifique `SearchDialog` y los menús.
Mantener los 3 paneles actuales; el explorador de archivos se integra como modo/sección del panel
izquierdo (pestaña "Library" / "Files"). No romper atajos existentes.

**Dependencias:** `workspace.ts`, `usePanels.ts`, `TopBar.tsx`, `SearchDialog.tsx`.
**Fase:** RW-03 (explorador) y RW-08 (pestañas/quick switcher).

### 7.2 Knowledge Management

**Responsabilidad:** notas, editor Tiptap, jerarquía, wiki links, backlinks, grafo, etiquetas,
plantillas, metadatos.

**Estado actual (verificado):**
- Modelo `Notebook`, `Item` (`chapter` | `page`), `PageDocRecord` (`src/domain/types.ts`).
- Editor `src/editor/extensions.tsx`: StarterKit, CodeBlockLowlight, TextStyle, Color,
  FontFamily, FontSize, LineHeight, Highlight multicolor, TextAlign, TaskList/TaskItem, Table
  resizable, Callout, Definition, ToggleBlock, Footnote, Mermaid, PkmsImage, FileAttachment,
  Indent, InlineMath/BlockMath (KaTeX `trust:false`), BlockMove, WikiLink, WikiSuggestion,
  SlashMenu (working tree).
- Nodos personalizados en `src/editor/nodes/`: Callout, Definition, FileAttachment, Footnote,
  Indent, Mermaid, PkmsImage, ToggleBlock, WikiLink.
- Índices: `search` (tokens), `links` (Dexie v2). Backlinks/outgoing en `InspectorPanel.tsx`
  (`RefsTab`). Grafo puro en `src/domain/graph.ts` (tope 800 nodos, layout determinista).
- Plantillas: `templates` table + UI.
- Modo lectura/tipografía/numeración de secciones: **no implementado** (`plan-options-1-4.md`
  §3.6–3.7).

**Objetivo:**
- RW-01: commitear Option 3.1–3.3, implementar 3.5–3.7.
- RW-02/03: mantener JSON canónico y sincronizar con la proyección `.md` del vault.
- RW-06/08: agregar nodos `citation` y `bibliography` (con allow-list en
  `src/domain/validation.ts:58-92`), embeds/transclusiones (`[[nota]]` como bloque), links a
  encabezados/bloques (`[[nota#título]]`), propiedades/frontmatter y alias. Cada nodo nuevo debe
  actualizar: `ALLOWED_DOC_MARKS/NODES`, `markdown.ts`, `markdownImport.ts`, `renderHtml.ts`,
  `exportDocx.ts`, `exportDialog` y los tests de round-trip.

**Dependencias:** `src/domain/types.ts`, `validation.ts`, `markdown.ts`, `db.ts`, `links.ts`.
**Fase:** RW-01, RW-06, RW-08.

### 7.3 Document Management

**Responsabilidad:** archivos, carpetas, subcarpetas, importación, exportación, metadatos,
adjuntos, detección de cambios externos, integridad documental.

**Estado actual:** adjuntos solo imagen/PDF por `AssetRepository.putAsset` (`src/data/assets.ts`)
con validación por magic bytes (`src/domain/validation.ts:164-172`); import/export Markdown, HTML,
DOCX, PDF (print), ZIP (`src/domain/markdownImport.ts`, `renderHtml.ts`, `exportDocx.ts`,
`notebookZip.ts`); layout de repo GitHub v1/v2 (`src/domain/layout.ts`); backup JSON
(`src/data/backup.ts`). Sin vault ni watcher.

**Objetivo:** ver `FILE_MANAGEMENT_DESIGN.md`. Introducir `src/vault/` y `src/platform/fs.ts`;
el explorador opera sobre `VaultFileSystem`; los archivos se describen con una tabla Dexie
`files` (índice) y el vault es la fuente de verdad.

**Dependencias:** `platform/fs`, `platform/tauri`, `data/db`, `data/assets`, `domain/layout`.
**Fase:** RW-02, RW-03.

### 7.4 PDF Research Engine

**Responsabilidad:** visualización PDF, navegación, selección de texto, anotaciones, resaltado,
marcadores, referencias a páginas, integración con notas.

**Estado actual:** inexistente como visor; solo el nodo `fileAttachment` y el asset PDF ≤ 25 MB.
No hay `pdfjs-dist` en `package.json`.

**Objetivo:** ver `PDF_ENGINE_DESIGN.md`. Nuevo módulo `src/pdf/` con PDF.js, worker dedicado,
render canvas + text layer, anotaciones en `.my-notes/annotations/<documentId>.json` + tabla
Dexie.

**Dependencias:** `platform/fs` (leer bytes del vault), `data` (anotaciones, índice de texto),
`editor` (insertar cita/extracto en nota).
**Fase:** RW-04, RW-05, RW-08.

### 7.5 Academic Reference Manager

**Responsabilidad:** referencias bibliográficas, DOI, BibTeX, RIS, CSL, IEEE, APA 7, citas,
bibliografías, metadatos científicos.

**Estado actual:** inexistente (Option 4 de `docs/plan-options-1-4.md` sin implementar).
`ALLOWED_DOC_NODES` no incluye `citation` ni `bibliography`.

**Objetivo:** ver `ACADEMIC_REFERENCE_DESIGN.md`. Tabla `references` (Dexie v3), `src/references/`
(parsers BibTeX/RIS, cliente Crossref, formateadores IEEE/APA 7 o CSL), nodos de editor,
`ReferencesDialog.tsx`, asociación con documentos del vault (`fileId`) y notas (`itemId`).

**Dependencias:** `data/db`, `domain/types`, `editor`, `platform/http` (fetch con consentimiento).
**Fase:** RW-06.

### 7.6 Storage Engine

**Responsabilidad:** persistencia local, vault, IndexedDB, índices, caché, migraciones, backup,
recuperación, integridad de datos.

**Estado actual:** Dexie v1 (10 stores) → v2 (`links`). Esquemas en `src/data/db.ts:51-89`.
Entidades en `src/domain/types.ts`: `Notebook`, `Item`, `PageDocRecord`, `Asset`, `Template`,
`OutboxEntry`, `ConflictRecord`, `SyncStateRow`, `Settings`. Hash canónico SHA-256
(`src/domain/hash.ts`: `canonicalStringify`, `contentHashOf`). Backup JSON versión 1
(`src/data/backup.ts`). Assets como `ArrayBuffer` con dedupe por `(notebookId, hash)`.

**Objetivo:** ver `STORAGE_ARCHITECTURE.md` y ADR-0001/0002/0003. Vault híbrido con JSON canónico
y `.md` materializado; IndexedDB como store operativo/index reconstruible; migraciones versionadas
y reversibles; manifiesto de integridad SHA-256.

**Fase:** RW-02 (base), actualizado en cada fase con migraciones.

### 7.7 Synchronization Engine

**Responsabilidad:** Google Drive, GitHub, cola offline, detección de cambios, resolución de
conflictos, reintentos, estado, recuperación ante fallos.

**Estado actual:** GitHub-specific: `syncNotebook` (`src/sync/syncEngine.ts:915`), `resolveConflict`
(`:1165`), `restorePageFromCommit` (`:1301`), `confirmPublicPublish` (`:1336`); autosync en
`src/state/sync.ts`; transporte REST en `src/sync/githubTransport.ts`; device flow en
`src/sync/auth.ts`; token en `src/sync/tokenStore.ts` (`KEYCHAIN_SERVICE = "dev.mynotes.pkms"`,
`KEYCHAIN_KEY = "github_token"`).

**Objetivo:** ver `SYNC_ARCHITECTURE.md` y ADR-0005/0007. Envolver el motor GitHub sin reescribir
su lógica; agregar `GoogleDriveSyncProvider`; `SyncCoordinator` serializa y decide escritor único
por ruta; `OperationQueue`/`SyncStateRepository` unifican estado.

**Fase:** RW-07 (abstracción + Drive), manteniendo tests actuales de GitHub.

### 7.8 Search Engine

**Responsabilidad:** búsqueda de notas, archivos, metadatos, indexación del contenido PDF,
filtros, operadores, búsqueda semántica futura.

**Estado actual:** `src/data/searchIndex.ts` (tokens por item; score 100 título / 50 tag / 30
contenido; snippet); `src/domain/searchQuery.ts` (operadores `tag:` y `notebook:`);
`SearchDialog.tsx` (también comandos de tema y foco). No indexa PDF ni archivos del vault.

**Objetivo:** nueva tabla/índice para archivos y texto extraído de PDF (`fileSearch`, o extender
`search` con `sourceKind`), filtros `type:`, `folder:`, `file:`, `before:`/`after:` (a definir),
y un comando de índice incremental al modificar el vault. Búsqueda semántica queda como interfaz
futura (RW-10).

**Fase:** RW-04 (texto PDF), RW-08 (búsqueda documental avanzada).

### 7.9 Learning Engine (futuro)

**Responsabilidad:** flashcards, recuperación activa, repetición espaciada, seguimiento del
aprendizaje.

**Estado actual:** inexistente. **Objetivo (propuesta):** tabla `flashcards` (`id`, `noteId`,
`front`, `back`, `dueAt`, `interval`, `ease`, `reviews`, `createdAt`, `updatedAt`), algoritmo
SM-2 o FSRS (a decidir en RW-09), vista de repaso y generación manual/opcional desde bloques.
No es requisito del núcleo. **Fase:** RW-09.

### 7.10 AI Research Engine (futuro)

**Responsabilidad:** traducción de documentos, resumen de papers, asistencia académica,
búsqueda semántica, conversación con documentos, generación asistida de notas.

**Estado actual:** inexistente. **Objetivo (propuesta):** interfaz `AiProvider` con proveedor
configurable por el usuario (clave en keychain), consentimiento explícito por notebook con
previsualización de lo que se enviará, proveedores locales (Ollama) o remotos (OpenAI/Anthropic
— decisión del propietario), y sin dependencia del núcleo. **Fase:** RW-10.

## 5. Modelo de entidades objetivo

```mermaid
erDiagram
  NOTEBOOK ||--o{ ITEM : contains
  ITEM ||--o| DOC : has
  ITEM }o--o{ ITEM : "parentId (chapter -> chapter/page)"
  ITEM ||--o{ LINK : "fromItemId"
  ITEM ||--o{ LINK : "toItemId"
  NOTEBOOK ||--o{ ASSET : owns
  NOTEBOOK ||--o{ FILE : indexes
  FILE ||--o{ PDF_ANNOTATION : "documentId"
  FILE ||--o{ PDF_TEXT : "indexed pages"
  REFERENCE ||--o{ CITATION : "cited by"
  ITEM ||--o{ CITATION : contains
  REFERENCE }o--o{ FILE : "attached Pdf"
  REFERENCE }o--o{ ITEM : "linked notes"
  ITEM ||--o{ FLASHCARD : generates
  NOTEBOOK ||--o{ SYNC_STATE : tracks
  NOTEBOOK ||--o{ OUTBOX_ENTRY : queues
  NOTEBOOK ||--o{ CONFLICT_RECORD : records
```

Notas sobre identidad y evitación de duplicación:
- `ITEM.id` (UUID/ULID de `newId()`, `src/domain/id.ts`) es la identidad estable de notas; no
  depende de la ruta. `FILE.id` será la identidad estable de archivos del vault; la ruta es un
  atributo (ver ADR-0003).
- `REFERENCE` usa `id` local + `doi`/`bibtexKey` únicos cuando existan; los citas dentro de una
  nota almacenan `refIds`, nunca copias de la metadata.
- `PDF_ANNOTATION` referencia `documentId` (FILE.id), `page`, `pageTextQuote` y `pdfSha256`.
- `LINK` ya existe (`links`) con `fromItemId`/`toItemId`/`kind: "wiki"|"link"|"citation"`; las
  citas reutilizarán esa tabla con `kind:"citation"` (ya previsto en el comentario de
  `docs/plan-options-1-4.md` §Global).

## 6. Estrategia de integración entre módulos

1. **Contratos puros primero:** parsers, formateadores, planificación de sync, path mapping y
   validaciones se escriben en `src/domain/**` con tests unitarios (patrón ya aplicado en el
   proyecto).
2. **Adaptadores detrás de interfaces inyectables:** `VaultFileSystem`, `SyncProvider`,
   `SecureStore`, `PdfDocumentSource`. El código de UI nunca importa Tauri directamente.
3. **Migraciones Dexie versionadas y en un solo punto** (`src/data/db.ts`), cada una con test de
   upgrade desde la versión anterior (patrón de `src/data/migration.test.ts`).
4. **Compatibilidad web:** si `capabilities.filesystem` es `false`, el explorador de vault se
   muestra deshabilitado con explicación y la app sigue operando con IndexedDB + import/export
   (progressive enhancement).
5. **Compatibilidad hacia atrás del contrato de sync:** el layout `notebook.json` schemaVersion
   1/2 y `*.json` schemaVersion 1 se siguen leyendo (`src/sync/importRepo.ts:66-117`).
