# PKMS — Personal Knowledge Management System

Feature: `pkms` · Branch: `feat/pkms` · Phases: design docs → MVP (Phase 1) → Phase 2 → Phase 3 → Phase 4

## Specs

### S1 — Organización (request §1)
> Implementa una biblioteca de cuadernos con capítulos, subcapítulos y páginas. Cada cuaderno debe tener nombre, descripción, categoría, color, portada y logo personalizable mediante imagen subida, emoji o icono. Permite crear, editar, eliminar, duplicar, mover y reordenar elementos mediante drag and drop, gestionar etiquetas, favoritos, archivado y papelera con restauración. Incluye navegación jerárquica e índice automático.

### S2 — Editor enriquecido (request §2)
> Implementa un editor basado en bloques con selección de familia tipográfica, tamaño, color de texto y resaltado, negrita, cursiva, subrayado, tachado, alineación, sangría, interlineado y espaciado. Incluye encabezados H1-H6, listas numeradas, viñetas, checklists, hipervínculos, citas, notas al pie, tablas editables, bloques de definiciones, advertencias y observaciones. Permite deshacer y rehacer, atajos de teclado, copiar y pegar contenido y reordenar bloques. Añade bloques de código con resaltado de sintaxis (Bash, Python, Go, YAML, JSON y otros), ecuaciones LaTeX mediante KaTeX y diagramas Mermaid. Incluye guardado automático e indicador de estado de guardado.

### S3 — Imágenes y archivos (request §3)
> Permite subir imágenes desde el dispositivo, pegarlas desde el portapapeles y arrastrarlas al editor. Permite redimensionar, alinear, añadir pies de imagen y texto alternativo, reemplazar y eliminar imágenes. Admite imágenes como logos y portadas de cuadernos, y archivos PDF adjuntos. Gestiona los archivos asociados sin perder referencias al mover páginas. Valida tipos y tamaños de archivo.

### S4 — Integración con GitHub (request §4)
> Implementa autenticación segura con GitHub, creación y selección de repositorios públicos o privados, vinculación de cada cuaderno con un repositorio, sincronización manual y automática, commits con mensajes descriptivos, historial y restauración de versiones, importación de cuadernos y resolución explícita de conflictos. No sobrescribas cambios remotos silenciosamente. Almacena el contenido enriquecido en JSON como representación canónica y genera Markdown legible en GitHub, conservando los recursos gráficos mediante rutas relativas. Informa sobre formatos que no se pueden representar fielmente en Markdown. No incluyas credenciales en repositorios ni expongas tokens al cliente innecesariamente. Solicita permisos mínimos y confirma antes de publicar contenido en repositorios públicos.

### S5 — Productividad y portabilidad (request §5)
> Incluye búsqueda global por títulos, contenido y etiquetas; funcionamiento sin Internet; persistencia local; copias de seguridad y recuperación; importación y exportación Markdown; exportación PDF con imágenes, ecuaciones y formato; exportación HTML y DOCX; enlaces entre apuntes; plantillas personalizadas; modo concentración; modo claro, oscuro y según sistema. Diseña la sincronización para recuperar operaciones pendientes tras reconectarse. Permite exportar un cuaderno completo con sus recursos.

### S6 — Funcionalidades académicas y técnicas (request §6)
> Incluye gestión de referencias DOI y BibTeX, citas IEEE y APA, ecuaciones, matrices, diagramas de redes, infraestructura cloud, arquitecturas de software y documentación de código. Incorpora en fases posteriores un asistente de IA para resumir, explicar conceptos, analizar apuntes, generar exámenes y realizar búsqueda semántica. Añade enlaces bidireccionales y grafo de conocimiento. Considera colaboración en tiempo real como funcionalidad futura. Solicita autorización antes de enviar apuntes privados a proveedores de IA.

### S7 — Interfaz UX/UI (request §7)
> Diseña una interfaz minimalista, profesional y adaptable, similar a un IDE, con tres paneles:
> - Izquierdo: biblioteca, cuadernos con logos, capítulos, páginas, búsqueda y favoritos.
> - Central: editor de contenido, barra de herramientas, título, ruta de navegación y estado de guardado.
> - Derecho: índice automático, propiedades, referencias y estado de sincronización GitHub.
> Permite colapsar y redimensionar paneles. Incluye navegación por teclado, accesibilidad, estados vacíos, mensajes de error y confirmaciones de acciones destructivas. Evita saturación visual.

### S8 — Stack y límites (request §8)
> Frontend: React, TypeScript, Next.js, Tailwind CSS y shadcn/ui. Editor: Tiptap / ProseMirror. Backend: FastAPI. Base de datos: PostgreSQL. Persistencia local: IndexedDB. Almacenamiento de recursos: MinIO / S3. Integración: GitHub REST API. Matemáticas: KaTeX. Diagramas: Mermaid. Búsqueda semántica: pgvector. Escritorio: Tauri. Contenedores: Docker. CI/CD: GitHub Actions. Infraestructura: Kubernetes únicamente cuando la escala lo justifique.
> Este stack es orientativo: justifica cambios y evita introducir servicios innecesarios en el MVP. Define claramente la fuente de verdad de los datos, el modelo de sincronización y los límites entre componentes.

### S9 — Roadmap (request §9)
> Fase 1 — MVP: gestión de cuadernos, capítulos, subcapítulos y páginas; editor enriquecido; imágenes y logos; persistencia y guardado automático; buscador. Diseña desde el inicio la persistencia local y el esquema de datos para soportar sincronización posterior. Fase 2 — Documentación técnica: código, LaTeX, Mermaid, tablas avanzadas, exportación PDF y Markdown, plantillas. Fase 3 — Integración y portabilidad: autenticación GitHub, sincronización de repositorios, historial, funcionamiento offline completo, importación de cuadernos y aplicación de escritorio. Fase 4 — Gestión inteligente: asistente IA, búsqueda semántica, grafo de conocimiento, referencias bibliográficas, generación de exámenes y colaboración en tiempo real.

### S10 — Requisitos no funcionales (request §10)
> Garantiza integridad de datos, seguridad, accesibilidad, rendimiento con cuadernos extensos, mantenibilidad, modularidad y capacidad de recuperación ante fallos. Valida entradas, sanitiza contenido enriquecido, protege credenciales y controla permisos de acceso. Define migraciones de datos, pruebas unitarias, de integración y end-to-end. Prueba especialmente guardado automático, recuperación offline, exportación, imágenes y conflictos GitHub. No consideres implementada una función únicamente porque exista un botón o una interfaz visual.

### S11 — Entregables y metodología (request §11)
> Antes de programar, prepara un PRD (Product Requirements Document), requisitos funcionales y no funcionales, criterios de aceptación, arquitectura de software, diagramas de componentes y flujos, modelo de datos, contratos API, wireframes, estrategia de seguridad, estrategia de sincronización y backlog priorizado. Identifica supuestos y decisiones pendientes. Implementa incrementalmente por fases, con código modular, documentación, instrucciones de instalación y ejecución, configuración de entorno de ejemplo sin secretos y pruebas reproducibles. Prioriza una primera versión funcional antes de incorporar funcionalidades avanzadas. No simules integraciones reales ni afirmes que una funcionalidad está completa sin verificarla.

## Tasks

| ID | Spec | Task | Route | Commit |
| --- | --- | --- | --- | --- |
| D1 | S11 | PRD, functional & non-functional requirements, acceptance criteria | inline | 26c6408 |
| D2 | S11, S8 | Architecture + component/flow diagrams, source of truth, sync model, decisions/ADRs | inline | 26c6408 |
| D3 | S11, S8 | Data model (local IndexedDB + server PostgreSQL) and API contracts | inline | 26c6408 |
| D4 | S7, S11 | Wireframes + UI/UX specification (3-panel IDE, a11y, empty/error states) | inline | 26c6408 |
| D5 | S4, S10 | Security strategy + GitHub sync strategy (JSON canonical, Markdown projection, conflicts) | inline | 26c6408 |
| D6 | S11, S9 | Assumptions, pending decisions, prioritized backlog | inline | 26c6408 |
| T1 | S8, S10 | Scaffold app (Next.js + TS + Tailwind + Vitest), tooling, env example | inline | 9710c05 |
| T2 | S1, S8 | Local data layer: Dexie schema v1, migrations, repositories, ordering, trash/restore | inline | 48c7edb |
| T3 | S1, S7 | Library UI: notebook tree, CRUD, duplicate/move, drag & drop, tags, favorites, archive, trash, TOC | inline | 9710c05, f2dd044 |
| T4 | S2 | Block editor (Tiptap): marks, headings, lists, checklists, links, quotes, footnotes, tables, callouts | inline | 9710c05 |
| T5 | S2 | Code blocks (highlight), KaTeX math, Mermaid diagrams, autosave + save status | inline | 9710c05, f2dd044 |
| T6 | S3 | Assets: upload/paste/drag images, resize/align/caption/alt/replace/delete; PDF attachments; validation | inline | 48c7edb, 9710c05 |
| T7 | S5 | Global search (title/content/tags), backlinks, templates, focus mode, themes | inline | 9710c05, 7f61dd8, c26e30c |
| T8 | S5 | Backup/restore, Markdown import/export, notebook export, PDF/HTML/DOCX export | inline | 9710c05, 55aeec5, 673d939 |
| T9 | S4 | GitHub integration: OAuth device flow, repo link, manual/auto sync, history, restore, conflicts | inline | c1b5ad8, 4957264, 0f1f9ec, 676b4f3, dc42888, 3636237 |
| T10 | S4, S5 | Markdown projection + lossy-format report; offline pending-ops queue and reconnect replay | inline | 48c7edb, c1b5ad8 |
| T11 | S12 | Tauri 2 desktop shell, static export, icons, .deb bundle (5de84dc) | inline | 5de84dc |
| T12 | S6, S9 | Academic: bidirectional links + knowledge graph (done), DOI/BibTeX references, IEEE/APA citations (pending RW-06) | inline | c6e2b0b, 7f61dd8, 7a859b6 (references pending) |
| T13 | S6, S9 | AI assistant, semantic search (pgvector), exam generation, real-time collaboration | inline | — |
| T14 | S2, S12 | Editor quality-of-life Option 3: slash menu (3.1), bubble menu (3.2), table toolbar (3.3), toggle block (3.4), consolidated in RW-01.1; 3.5–3.7 pending RW-01.2 | inline | 6debc93, 2405f43, bf5c0ca, 5e413d8 |

## Log

- L1 (user, original request): full request verbatim — see the feature brief in the session transcript; summary: design and build a local-first PKMS (Notion/Obsidian/GitHub inspired) for engineering, learning and academic research with 11 requirement sections, deliverables-first methodology, incremental phases, and verification-before-claiming-complete.
- L2 (2026-12-24): Plan options 1–4 approved (`docs/plan-options-1-4.md`, commit 2e225b8); user chose to execute all sprints A→J. Sprint A done: 1.1 sync engine hardening (c1b5ad8) and 1.2 auth/keychain (4957264); 136 tests green, tsc clean, cargo release build OK.
- L3: Sprint B done — sync store + scheduler (0f1f9ec), GitHub dialog/repo linking/sync card/public confirmation (`676b4f3`); 162 tests green, tsc clean, browser smoke of disconnected flow and missing client id alert. Real device flow requires NEXT_PUBLIC_GITHUB_CLIENT_ID.
- L4: Sprint C done — import repo JSON (dc42888, + dangling asset-ref cleanup) and conflicts/history UI (3636237); 180 tests green, tsc clean, build OK. Deps added for Sprint D: marked, fflate, docx.
- L5: Sprint D done — domain parsers/renderers/zip (55aeec5, 54 tests) and Export/Import dialogs + Markdown-only repo import (`673d939`); 247 tests green, tsc clean, build OK, browser smoke of Export/Import dialogs.
- L6: Sprint E done — link index (Dexie v2) + wikiLink node/[[ suggestions/markdown projection (c6e2b0b) and Refs tab backlinks/outbound (`7f61dd8`); 283 tests green; browser smoke: [[ suggestion popup, wiki link insertion + navigation to target, backlink shown in Refs tab.
- L7: Sprint F done — knowledge graph dialog (forced layout in SVG, scope/tag filter/zoom, click-to-open), tag/notebook search filters + library Tags section, find & replace bar (Ctrl+F). 321 tests green; browser smoke: graph 5 nodes/1 edge + click navigates, find bar 1/1 active match, tag chip in palette. Commit `c26e30c`; tag counts aligned to items only.
- L8 (2027-01-02): Sprint G / Option 3.4 toggle block committed as `6debc93` (markdown `<details>` projection and toolbar option).
- L9 (2027-01-02): RW-00.0 audit and design completed — 16 documents + 8 ADRs created under `docs/research-workspace/`; baseline 33 test files / 360 tests green, typecheck exit 0. No commits in RW-00.0.
- L10 (2027-01-02): RW-01.0 baseline completed — 6 documents under `docs/research-workspace/`; verified `pnpm typecheck` (exit 0), `pnpm test` (33 files / 360 tests), `pnpm build` (exit 0), `cargo check --offline` (exit 0). ADRs remained PROPOSED pending owner approval.
- L11 (2027-01-02, RW-01.1): owner approved D-01..D-09. Created branch `feat/research-workspace-rw01` and committed docs/ADRs (`f144412`), extracted `blockActions` (`fe27753`), consolidated Option 3.1–3.3 (`2405f43`), fixed E-01 bubble menu focus (`bf5c0ca`), fixed E-02/E-03/E-04/E-05 slash menu dismissal, viewport positioning, ARIA and media commands (`5e413d8`). Verification: `pnpm typecheck` exit 0; `pnpm test` 33 files / 388 tests passed; `pnpm build` exit 0. Browser smoke on localhost verified slash popup/ARIA/keyboard/Escape/reopen/clamping, table toolbar 3→4 rows and bubble menu rendering. Option 3.5–3.7 remain pending for RW-01.2.
