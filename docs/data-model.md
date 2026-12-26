# Data model

Two schemas exist: the **device store** (IndexedDB / Dexie, system of record) and the
**repository layout** (GitHub, portable). A future Postgres schema is only an index (DERIVED).

## 1. Device store — Dexie schema v1

```
notebooks  : id (pk), title, category, updatedAt, [archivedAt+trashedAt+order+favorite], *tags
items      : id (pk), notebookId, parentId, kind, updatedAt, [notebookId+parentId+order],
             [notebookId+kind], [kind+trashedAt], *tags
docs       : itemId (pk), doc (JSON), plainText, wordCount, contentHash, revision, updatedAt
links      : id (pk), notebookId, fromItemId, toItemId, kind, createdAt   (added in Dexie v2)
assets     : id (pk), notebookId, mime, size, [notebookId], [hash]
search     : id (pk: token|itemId), token, itemId
outbox     : seq (pk auto), op, itemId, notebookId, payload, createdAt
conflicts  : id (pk), notebookId, itemId, remoteHash, localHash, remoteDoc, baseHash, createdAt
settings   : key (pk), value
templates  : id (pk), name, updatedAt
```

### 1.1 Entity: Notebook

| Field | Type | Notes |
| --- | --- | --- |
| id | string (ulid/uuid) | client-generated, stable |
| title | string | ≤ 200 chars, required |
| description | string | ≤ 2 000 chars |
| category | string \| null | free-form |
| color | string | hex from palette, validated `#rrggbb` |
| coverAssetId | string \| null | asset id (image) |
| logo | `{type:'image',assetId} \| {type:'emoji',value} \| {type:'icon',name}` | required default `{type:'icon',name:'book-open'}` |
| tags | string[] | normalized |
| favorite | boolean | |
| archivedAt | number \| null | ms epoch UTC |
| trashedAt | number \| null | ms epoch UTC |
| createdAt / updatedAt | number | ms epoch |
| order | number | fractional index (see §1.5) |
| sync | `{repo, branch, path, lastSyncedAt, lastCommitSha} \| null` | linkage, no secrets |

### 1.2 Entity: Item (chapter | page)

| Field | Type | Notes |
| --- | --- | --- |
| id | string | |
| notebookId | string | FK → notebooks.id (cascade delete on notebook purge) |
| parentId | string \| null | null = notebook root; chapters may nest; pages cannot contain items |
| kind | `'chapter' \| 'page'` | |
| title | string | ≤ 200 chars |
| icon | string \| null | emoji or lucide name |
| tags | string[] | |
| favorite | boolean | |
| archivedAt / trashedAt | number \| null | |
| order | number | fractional index within (notebookId, parentId) |
| createdAt / updatedAt | number | |
| trashedFrom | `{parentId, order} \| null` | restore target |

Invariants: a page has no children; moving a chapter into its own descendant is rejected;
duplicating copies the subtree with fresh ids.

### 1.3 Entity: Doc (page document)

| Field | Type | Notes |
| --- | --- | --- |
| itemId | string (pk) | 1:1 with page item |
| doc | ProseMirror JSON | canonical rich content; `{type:'doc',content:[...]}` |
| plainText | string | derived, for search |
| wordCount | number | derived |
| contentHash | string | sha-256 of canonical JSON (stable key-sorted serialization) |
| revision | number | monotonically increasing per local save |
| updatedAt | number | |

### 1.4 Entity: Asset

`{id, notebookId, name, mime, size, width?, height?, hash, blob: Blob, createdAt}`
`id = ulid`; `hash = sha-256(bytes)`; dedupe by (notebookId, hash).
Referenced from documents by `assetId` attribute — never by path — so renames/moves keep working.

### 1.5 Fractional ordering

`order` is a float64 midpoint: insert between neighbours → `(prev+next)/2`, prepend → `first-1`,
append → `last+1`. Deterministic, no renumbering on every drag. A compaction pass renumbers when
the gap collapses below `1e-9`.

### 1.6 Dexie schema declaration (implementation contract)

```ts
this.version(1).stores({
  notebooks: 'id, updatedAt, order, favorite, archivedAt, trashedAt, *tags',
  items: 'id, notebookId, parentId, kind, updatedAt, order, *tags, [notebookId+parentId+order], [notebookId+kind]',
  docs: 'itemId, updatedAt, contentHash',
  assets: 'id, notebookId, hash, [notebookId+hash]',
  search: 'id, token, itemId',
  outbox: '++seq, notebookId, itemId, createdAt',
  conflicts: 'id, notebookId, itemId, createdAt',
  settings: 'key',
  templates: 'id, updatedAt',
})
```

## 2. Repository layout (GitHub)

```
linux-fundamentals/
  README.md                      # generated: notebook title, description, index of pages
  notebook.json                  # canonical notebook metadata + item tree
  chapters/
    01-introduccion/
      apuntes.md                 # generated projection
      apuntes.json               # canonical page doc
    02-filesystem/
      apuntes.md
      apuntes.json
    03-comandos/
      navegacion.md
      navegacion.json
      enlaces.md
      enlaces.json
  assets/
    logo.png
    filesystem.png
```

`notebook.json`:

```json
{
  "schemaVersion": 2,
  "id": "01J...",
  "title": "Linux Fundamentals",
  "description": "Course notes",
  "category": "Operating Systems",
  "color": "#2563eb",
  "logo": { "type": "image", "path": "assets/logo.png" },
  "cover": "assets/cover.jpg",
  "tags": ["linux"],
  "assets": [
    { "assetId": "01J..LOGO", "path": "assets/logo-abcdef12.png", "hash": "<sha256>" }
  ],
  "items": [
    { "id": "01J..A", "kind": "chapter", "title": "Introducción", "order": 1, "path": "chapters/01-introduccion" },
    { "id": "01J..B", "kind": "page", "parentId": "01J..A", "title": "Apuntes", "path": "chapters/01-introduccion/apuntes", "hash": "sha256:..." }
  ]
}
```

Each `<page>.json` is `{"schemaVersion":1,"id":...,"title":...,"tags":[],"doc":{...},"hash":"sha256:..."}`.

`notebook.json` schemaVersion 2 adds the `assets` manifest (`assetId` → repo-relative `path` + `hash`);
reading accepts v1 (no manifest, remote assets cannot be downloaded) and v2. The manifest covers every
asset referenced by pages, logo and cover, so a second device can pull a page and its images with
matching content-addressed ids.

## 3. Postgres schema (Phase 3/4, optional, derived)

Not required for the MVP. When a sync gateway is introduced it stores only: `users`,
`oauth_sessions` (no raw tokens in plaintext; encrypted at rest), `notebook_links`,
`sync_log` (non-authoritative), and in Phase 4 `embeddings(item_id, chunk, vector)`. It never
becomes the authoring source; it can be rebuilt from GitHub + device.

## 4. Migrations

- Local: Dexie `version(n).upgrade(tx => …)`; each migration is idempotent and covered by a test
  that seeds a v(n-1) fixture and asserts post-state.
- Document: `doc.schemaVersion` on page JSON; `migrateDoc()` chain applied on read.
- Repository: `notebook.json.schemaVersion`; importer/sync support v1 and v2 and reject unknown
  versions with a clear error instead of guessing.
