# API contracts

There are three surfaces:

1. **Local repository contract** (TypeScript, internal boundary between UI and IndexedDB).
2. **GitHub REST API contract** (external, 2022-11-28 REST, used through a transport interface).
3. **Optional sync gateway** (FastAPI, Phase 3) — HTTP/JSON + OpenAPI 3.1.

---

## 1. Local repository contract (domain boundary)

Types in `src/domain/types.ts`; implementation in `src/data/`.

```ts
// notebooks
listNotebooks(opts?: { includeArchived?: boolean; includeTrashed?: boolean }): Promise<Notebook[]>
createNotebook(input: NotebookInput): Promise<Notebook>
updateNotebook(id: string, patch: Partial<NotebookInput>): Promise<Notebook>
duplicateNotebook(id: string): Promise<Notebook>          // deep copy: items, docs, assets refs
trashNotebook(id: string): Promise<void>                  // soft, restorable
restoreNotebook(id: string): Promise<void>
purgeNotebook(id: string): Promise<void>                  // hard delete incl. assets
reorderNotebooks(ids: string[]): Promise<void>

// items (chapters + pages)
listItems(notebookId: string, opts?: { includeArchived?: boolean; includeTrashed?: boolean }): Promise<Item[]>
createItem(input: CreateItemInput): Promise<Item>
updateItem(id: string, patch: Partial<ItemInput>): Promise<Item>
moveItem(id: string, target: { notebookId: string; parentId: string | null; index: number }): Promise<Item>
reorderItem(id: string, target: { parentId: string | null; index: number }): Promise<Item>
duplicateItem(id: string): Promise<Item>                  // deep copy of subtree + docs
trashItem(id: string): Promise<void>                      // subtree → trash
restoreItem(id: string): Promise<void>
purgeItem(id: string): Promise<void>
archiveItem(id: string, archived: boolean): Promise<void>
setFavorite(id: string, favorite: boolean): Promise<void>

// docs
getDoc(itemId: string): Promise<PageDocRecord | null>
saveDoc(itemId: string, doc: JSONContent, opts?: { revision?: number }): Promise<PageDocRecord>
  // recomputes plainText, contentHash, revision, updates search index; writes outbox 'doc.update'

// assets
putAsset(input: { notebookId: string; file: File | Blob; name: string }): Promise<Asset>   // validates
getAssetBlob(id: string): Promise<Blob | null>
deleteAsset(id: string): Promise<void>                    // refused if referenced unless force

// search
search(query: string, opts?: { notebookId?: string; limit?: number }): Promise<SearchHit[]>
  // SearchHit = { itemId, notebookId, title, snippet, matchedIn: ('title'|'tag'|'content')[] }

// templates / settings / backup
listTemplates(); saveTemplate(name, doc); deleteTemplate(id)
getSetting(key); setSetting(key, value)
exportBackup(): Promise<BackupArchive>                   // JSON, includes base64 assets
importBackup(archive: BackupArchive, opts: { mode: 'replace' | 'merge' }): Promise<ImportReport>
```

Error contract: every method throws `PkmsError` with `code`
(`VALIDATION`, `NOT_FOUND`, `CONFLICT`, `FORBIDDEN_OPERATION`, `QUOTA`, `SYNC_CONFLICT`, `IO`)
and a human-readable `message`. UI maps codes to messages; tests assert codes.

---

## 2. GitHub REST API (transport interface)

`GitHubTransport` (implemented over `fetch` in `src/sync/githubTransport.ts`; mocked in tests):

```ts
type RepoRef = { owner: string; repo: string; branch: string };

requestDeviceCode(clientId): Promise<{ deviceCode, userCode, verificationUri, interval, expiresIn }>
pollAccessToken(clientId, deviceCode): Promise<{ accessToken, scope, tokenType } | { error }>
getViewer(token): Promise<{ login, id }>
listRepos(token, opts?: { visibility?: 'all' | 'public' | 'private' }): Promise<RepoSummary[]>
createRepo(token, { name, private: boolean, description?, autoInit: boolean })
getRef(token, ref: RepoRef): Promise<{ sha: string }>
getTree(token, ref: RepoRef, path: string): Promise<{ entries: { path, sha, type }[] }>
getFile(token, ref: RepoRef, path: string): Promise<{ sha, contentBase64 }>
putFile(token, ref: RepoRef, path: string, contentBase64, message, sha?): Promise<{ commitSha }>
deleteFile(token, ref: RepoRef, path: string, message, sha): Promise<{ commitSha }>
listCommits(token, ref: RepoRef, path: string, perPage): Promise<CommitSummary[]>
```

Rules:
- Never log `token`; strip from errors; never persist to IndexedDB.
- Use `If-None-Match`/ETag-based conditional requests where possible; handle 409 (sha mismatch) as
  a conflict, 403 rate-limit with explicit user message.
- Commit message format: `<kind>: <summary>` e.g. `sync: update 2 pages, add 1 asset`.

### Device flow endpoints used
`POST https://github.com/login/device/code` (scope minimal), `POST https://github.com/login/oauth/access_token`,
`GET https://api.github.com/user`, `GET/POST /user/repos`, `GET /repos/{o}/{r}/git/ref/heads/{b}`,
`GET /repos/{o}/{r}/contents/{path}?ref=`, `PUT/DELETE /repos/{o}/{r}/contents/{path}`,
`GET /repos/{o}/{r}/commits?path=`.

---

## 3. Optional sync gateway (FastAPI, Phase 3)

Base: `/api/v1`. Session cookie `HttpOnly; Secure; SameSite=Lax`; CSRF header `X-CSRF-Token`.
Token never returned in any response.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| POST | `/auth/github/device` | `{}` | `{device_code_handle, user_code, verification_uri, interval, expires_in}` (device_code stored server-side) |
| POST | `/auth/github/device/poll` | `{device_code_handle}` | `{status:'pending'|'authorized'|'slow_down'|'expired'}` + sets session cookie |
| POST | `/auth/logout` | `{}` | 204 |
| GET | `/auth/session` | — | `{authenticated, login, scopes}` |
| GET | `/repos?visibility=` | — | `{repos:[{full_name,private,default_branch}]}` |
| POST | `/repos` | `{name, private, description}` | `{full_name}` |
| POST | `/notebooks/{notebookId}/link` | `{owner, repo, branch, path}` | `{linked:true}` |
| POST | `/notebooks/{notebookId}/sync` | `{baseSha, ops:[FileOp]}` | `SyncResult` |
| GET | `/notebooks/{notebookId}/history` | — | `{commits:[{sha,message,date,author}]}` |
| POST | `/notebooks/{notebookId}/restore` | `{path, sha}` | `FileSet` |
| GET | `/notebooks/{notebookId}/import?owner&repo&path` | — | `NotebookBundle` |

`SyncResult = { commitSha, applied:[path], conflicts:[{path, remoteSha, baseSha}], lossyReport:string[] }`

Errors: RFC 7807 `{type,title,status,detail}`.

OpenAPI file generated at `api/openapi.yaml` in Phase 3; contract tests against it.

---

## 4. Serialized formats (interfaces)

`NotebookBundle` (export/import/download) =
`{ schemaVersion:1, notebook, items:[...], docs:[{itemId, doc, hash}], assets:[{id,name,mime,hash,dataBase64}] }`
(zip archive: `notebook.json` + `chapters/...` + `assets/...`, same as repository layout).

`BackupArchive` = `{ schemaVersion:1, exportedAt, notebooks:[...], items:[...], docs:[...], assets:[...], templates:[...] }`
