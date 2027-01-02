# Academic Reference Manager — Referencias, citas y bibliografía

**Estado:** PROPUESTA (RW-00.0).
**Módulo:** 7.5 Academic Reference Manager · **Fase:** RW-06.
**Base existente:** `docs/plan-options-1-4.md:214-256` (Option 4, no implementada).

## 1. Punto de partida verificado

- No existe tabla `references`, ni parsers BibTeX/RIS, ni cliente Crossref, ni nodos de cita.
- `ALLOWED_DOC_NODES` (`src/domain/validation.ts:58-92`) no incluye `citation` ni
  `bibliography`.
- La tabla `links` (Dexie v2, `src/data/db.ts:65-89`) se diseñó con `kind: "wiki" | "link" |
  "citation"` (`docs/plan-options-1-4.md` §Global), así que el índice ya contempla citas.
- `BackupArchive` (`src/data/backup.ts`) no incluye referencias: se versionará el backup.
- La CSP actual solo permite GitHub; un lookup de DOI explícito necesitará permitir
  `https://api.crossref.org` en `next.config.ts:19` y `src-tauri/tauri.conf.json:26`.

## 2. Alcance funcional

| Capacidad | Requerida |
| --- | --- |
| Importar BibTeX (archivo/pegado) | Sí |
| Exportar BibTeX | Sí |
| Importar RIS | Sí |
| Exportar RIS | Sí |
| Lookup de DOI vía Crossref | Sí, solo por acción explícita del usuario |
| Formatos de cita | IEEE y APA 7 (mínimo); arquitectura extensible a CSL |
| Campos | Autores, editores, título, revista/conferencia, año, mes, volumen, número, páginas, editorial, lugar, DOI, URL, ISBN/ISSN, abstract, keywords, tipo de entrada |
| Archivos PDF asociados | Sí (`fileIds` del vault) |
| Notas asociadas | Sí (`itemIds` de páginas) |
| Estado de lectura | `unread` / `reading` / `read` / `archived` (+ opcional rating) |
| Citas dentro del editor | Nodo inline `citation` con `refIds` y estilo |
| Generación automática de bibliografía | Nodo bloque `bibliography` y exportación Markdown |
| Duplicados | Detección por DOI normalizado o `bibtexKey`; nunca se fusiona silenciosamente sin confirmación |

## 3. Modelo de datos (Dexie v3)

```ts
export type ReferenceType =
  | "article" | "book" | "inproceedings" | "thesis" | "report" | "online" | "misc";

export interface ReferenceAuthor {
  family: string;   // apellido
  given?: string;   // nombre
}

export interface ReferenceRecord {
  id: string;                    // UUID local
  type: ReferenceType;
  title: string;
  authors: ReferenceAuthor[];
  editors?: ReferenceAuthor[];
  year?: number;
  month?: number;
  venue?: string;                 // journal / booktitle / conference
  volume?: string;
  issue?: string;
  pages?: string;
  publisher?: string;
  place?: string;
  doi?: string;                  // normalizado (sin https://doi.org/)
  url?: string;
  isbn?: string;
  issn?: string;
  abstract?: string;
  keywords: string[];
  language?: string;
  bibtexKey?: string;            // clave de cita estable
  rawBibtex?: string;            // preserva campos desconocidos
  rawRis?: string;
  fileIds: string[];             // PDFs del vault (VaultFileIndexRow.id)
  itemIds: string[];             // notas asociadas (Item.id)
  readingStatus: "unread" | "reading" | "read" | "archived";
  rating?: number;               // 1..5 opcional
  notes?: string;
  createdAt: number;
  updatedAt: number;
}
```

Esquema Dexie v3:

```ts
this.version(3).stores({
  references: "id, doi, bibtexKey, title, year, readingStatus, updatedAt, *keywords",
});
```

- **Índice** completo en Dexie; persistencia portable opcional: export `.bib`/`.ris` y backup.
  El vault puede guardar `.my-notes/references.json` (propuesta) para reconstrucción sin IndexedDB.
- **Relaciones:** `ReferenceRecord.fileIds` → `VaultFileIndexRow.id` (PDF), `ReferenceRecord.itemIds`
  → `Item.id` (notas), `LinkRow.kind = "citation"` (`fromItemId` nota, `toItemId` podría ser
  página; para referencias se usará `refIds` en los nodos, y opcionalmente un campo extra en
  `LinkRow` o tabla `noteReferences` — a decidir en implementación; lo relevante es no duplicar
  metadata).
- La metadata bibliográfica vive **solo** en `references`; las citas guardan `refIds`; las notas
  vinculadas son ids; los PDFs son `fileId`.

## 4. Entidades y relaciones

```mermaid
erDiagram
  REFERENCE {
    string id PK
    string type
    string title
    string[] authors
    number year
    string venue
    string doi UK
    string bibtexKey UK
    string readingStatus
  }
  FILE {
    string id PK
    string relPath
    string sha256
  }
  NOTE {
    string itemId PK
    string title
  }
  CITATION {
    string id PK
    string[] refIds
    string style
  }
  BIBLIOGRAPHY {
    string style
  }
  REFERENCE }o--o{ FILE : "attachedPdf (fileIds)"
  REFERENCE }o--o{ NOTE : "linkedNotes (itemIds)"
  NOTE ||--o{ CITATION : "contiene"
  NOTE ||--o| BIBLIOGRAPHY : "contiene"
  CITATION }o--o{ REFERENCE : "refIds"
  BIBLIOGRAPHY }o--o{ REFERENCE : "lista citadas"
```

## 5. Importación / exportación

### 5.1 BibTeX (parser puro `src/domain/bibtex.ts`)

- Soporta entradas `@article`, `@book`, `@inproceedings`, `@incollection`, `@phdthesis`,
  `@mastersthesis`, `@techreport`, `@misc`, `@online`.
- Maneja llaves `{}` y comillas `""`, anidamiento de llaves, concatenación con `#`, campos
  multilínea, escapes y acentos LaTeX básicos (`{\\'e}`, `{\"u}`, `\\c{c}`, `\\&`, etc.),
  `author = {A and B and Others}`, `pages = {12--34}`.
- Campos desconocidos se preservan en `rawBibtex`; los errores de una entrada se reportan sin
  romper el resto.
- Exportación: `@article{key, ...}` con campos ordenados determinísticamente y escaping de llaves;
  `bibtexKey` generado `familyYearWord` si falta.
- Tests: fixtures article/book/inproceedings/online, llaves anidadas, acentos, malformados.

### 5.2 RIS (parser puro `src/domain/ris.ts`)

- Tags estándar: `TY`, `TI`/`T1`, `AU`/`A1`, `PY`/`Y1`, `JO`/`JF`/`T2`, `VL`, `IS`, `SP`/`EP`,
  `DO`, `UR`, `AB`, `KW`, `PB`, `SN`, `ER`.
- Mapeo bidireccional a `ReferenceRecord`; exportación con `TY  - JOUR`, etc.
- Tests de parsers con fixtures; round-trip.

### 5.3 DOI lookup vía Crossref

- Endpoint: `GET https://api.crossref.org/works/<doi>` (DOI codificado como path segment; URL
  oficial de API: https://api.crossref.org/works/).
- Función pura `lookupDoi(doi, fetchImpl)` en `src/references/crossref.ts`; mapear `message`
  (`title[0]`, `author[{given, family}]`, `issued.date-parts[0]`, `container-title[0]`, `volume`,
  `issue`, `page`, `type`, `DOI`, `URL`, `abstract`, `publisher`, `ISSN`, `ISBN`) a
  `ReferenceRecord` sin `id`/timestamps.
- Normalización de DOI: trim, quitar prefijos `https://doi.org/`, `http://dx.doi.org/`,
  `doi:`; validar formato `10.\d{4,9}/\S+`.
- Solo acción explícita (botón "Add by DOI"); sin llamadas en background; error offline claro;
  consentimiento visible de que se consulta Crossref. CSP: agregar `https://api.crossref.org` a
  `connect-src` en web y desktop.
- Tests con `fetch` mockeado; sin red real.

## 6. Formatos de cita

### 6.1 Estrategia

Dos capas intercambiables gracias a una interfaz pura:

```ts
export interface CitationFormatter {
  id: "ieee" | "apa7" | string;
  formatInText(ctx: CitationContext): string;     // p.ej. [1] o (García, 2021)
  formatEntry(ref: ReferenceRecord, index: number): string; // entrada de bibliografía
  sortForBibliography(refs: ReferenceRecord[]): ReferenceRecord[];
}
```

- **D-07 (RW-01.0, recomendación vigente):** evaluar **Citation.js** y utilizar **CSL mediante un
  motor compatible** (por ejemplo `@citation-js/core` + `citeproc-js`, con estilos CSL oficiales)
  como base para IEEE y APA 7. La interfaz `CitationFormatter` se mantiene como contrato, pero la
  implementación preferida es el motor CSL; **evitar formatters bibliográficos propios salvo
  necesidad técnica demostrada**. No se instalaron dependencias en RW-01.0.
- Importación/exportación de **BibTeX y RIS** obligatoria; CSL-JSON se considera formato adicional
  si el motor CSL lo requiere (mapeo directo con `ReferenceRecord`).
- El soporte de estilos adicionales queda cubierto por el motor CSL (no se limita a estilos
  escritos a mano).
- **Reglas concretas IEEE:** numeración por orden de primera aparición (`[1]`); agrupación
  `[1], [2]` o `[1]–[3]`; autores `G. Pérez and M. Álvarez` (máx. 6, luego `et al.`); iniciales
  con punto; título del artículo entre comillas; revista en itálica (en Markdown `*…*`); volumen,
  número, pp., mes año, doi.
- **Reglas concretas APA 7:** `(Pérez & Álvarez, 2021)`; 3+ autores `(Pérez et al., 2021)`;
  bibliografía alfabética por primer autor (hasta 20 autores, luego `et al.`); título de artículo
  en mayúscula inicial, revista en itálica, volumen en itálica, número entre paréntesis, páginas,
  https://doi.org/...
- Se documentará cada simplificación en la UI y en el reporte de exportación (lossy report).

### 6.2 Citas dentro del editor

- Nodo inline atom `citation` (`attrs: { refIds: string[], style: "ieee" | "apa7" }`), render
  `[1]`/`(Autor, año)` con tooltip del título; al hacer click abre selector/editar cita.
- Bloque `bibliography` (`attrs: { style }`): node view que lee las citas del documento en
  orden de aparición y renderiza la lista numerada/ordenada; se actualiza al cambiar citas.
- Comando `Insert citation` / `/citation` (queda integrado al slash menu): buscador de la
  biblioteca local con selección múltiple; permite crear referencia nueva por DOI o BibTeX
  pegado.
- Se actualizan: `ALLOWED_DOC_NODES`, `validateDoc`, `markdown.ts`, `markdownImport.ts`
  (importar `[@key]` y `[@doi]` si se define), `renderHtml.ts`, `exportDocx.ts`, y los tests
  correspondientes.

### 6.3 Proyección Markdown

- Cita IEEE → `[1]`; APA → `(Pérez & Álvarez, 2021)`; se agrega al final del Markdown un bloque
  "References" con las entradas numeradas/ordenadas; `lossy` informa simplificaciones.
- Importación: `[@bibtexKey]` o `[@doi:10.xxxx/yyy]` enlazado a referencias existentes o creado
  como stub "unresolved reference".

## 7. UI

- `src/ui/ReferencesDialog.tsx`:
  - Lista con búsqueda (título, autor, año, keywords, estado de lectura), filtros por estado/tipo.
  - Acciones: "Add by DOI", "Import .bib", "Import .ris", "Import CSL-JSON", "Export .bib",
    "Export .ris", editar, eliminar (con confirmación), ver notas asociadas, ver PDFs asociados.
  - Al pasar un PDF desde el vault: botón "Create reference from PDF" (RW-04 lee metadatos).
- Pestaña `Refs` del Inspector: secciones actuales (backlinks/outgoing) + "References in this
  page" + "Linked notes/PDFs".
- Lectura de DOI en la referencia: link externo con `openExternal`.
- Plantillas académicas integradas: "Lab report", "Lecture notes", "Paper reading notes"
  (`docs/plan-options-1-4.md` §4.7).

## 8. Migración y compatibilidad

- Dexie v3 solo agrega tabla `references`; los datos v1/v2 no se modifican. Test de upgrade
  v2→v3 con fixture (patrón `src/data/migration.test.ts`).
- Backup v2 incluye `references` y `pdfAnnotations`; import v1 sigue funcionando.
- Los nodos nuevos son aditivos; documentos existentes no se migran ni se tocán.
- El proyecto Markdown actual ignora nodos desconocidos si se importara un doc con citas antes de
  implementarlos: se agregan al allow-list en la misma unidad de trabajo que el nodo.

## 9. Pruebas previstas

| Nivel | Casos |
| --- | --- |
| Unitario | Parser BibTeX (tipos, acentos, multilínea, malformados), parser RIS, mapeo Crossref (título/autores/año/venue/DOI, 404, error de red), formateadores IEEE/APA por tipo, agrupación de citas, orden de bibliografía, export .bib/.ris |
| Integración | Repositorio `references` (CRUD, búsqueda, duplicados), migración Dexie v2→v3, backup/restore con referencias |
| Editor | Round-trip del nodo `citation` y del bloque `bibliography`; markdown export/import; validateDoc |
| UI | ReferencesDialog: agregar por DOI, importar archivo, editar, insertar cita, exportar; Refs tab |
| Regresión | Todos los tests actuales (360) siguen verdes; exportación HTML/DOCX no rompe con nodos nuevos |

## 10. Decisiones pendientes

- Formatters propios vs adición de `citation-js` en RW-06 (se recomienda propio para IEEE/APA 7
  en RW-06 y evaluar CSL en RW-08).
- Si se importa/exporta CSL-JSON desde la primera versión.
- Cómo se resuelven duplicados (por DOI / bibtexKey) y si se combina metadata automáticamente.
- Si la bibliografía se renderiza solo como bloque dentro de la nota o también como listado global
  del notebook.
