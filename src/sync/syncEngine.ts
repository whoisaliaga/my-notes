import { z } from "zod";
import { collectAssetIds } from "@/data/assets";
import type { PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { replaceSearchRows } from "@/data/searchIndex";
import { PkmsError, isPkmsError } from "@/domain/errors";
import { contentHashOf, sha256Hex } from "@/domain/hash";
import { newId } from "@/domain/id";
import {
  NOTEBOOK_SCHEMA_VERSION,
  REPO_SCHEMA_VERSION,
  buildNotebookFiles,
  type NotebookFiles,
  type RepoItemMeta,
  type RepoNotebookMeta,
} from "@/domain/layout";
import { orderForIndex, sortByOrder } from "@/domain/order";
import {
  conflictCopyTitle,
  decidePageSync,
  planOutboxReplay,
  type ConflictResolution,
  type PageSyncAction,
  type SyncBase,
  type SyncBaseEntry,
} from "@/domain/sync";
import { MAX_TITLE_LENGTH, countWords, normalizeTags, plainTextFromDoc } from "@/domain/text";
import type { Asset, ConflictRecord, DocNode, Item, Notebook, NotebookSyncLink, PageDocRecord } from "@/domain/types";
import { validateAsset, validateDoc } from "@/domain/validation";
import {
  base64ToBytes,
  base64ToText,
  bytesToBase64,
  isSafeRepoPath,
  type GitHubTransport,
  type RepoRef,
} from "./githubTransport";

/*
 * GitHub sync engine (docs/sync-strategy.md Part B).
 * Flow: read local + remote state → plan every page/notebook/asset decision → guard → write.
 * All remote reads and collision checks happen before the first write, so a bad remote file
 * aborts the sync without partial pushes. Base state is persisted in `finally`, so a failure
 * mid-way keeps the progress already made.
 */

export interface SyncReport {
  pushed: string[];
  pulled: string[];
  deleted: string[];
  /** ConflictRecord ids (page conflicts, or the single notebook-metadata conflict with itemId "notebook"). */
  conflicts: string[];
  /** Remote-only assets downloaded and verified into db.assets during this sync. */
  assetsPulled: number;
  lossy: string[];
  needsPublicConfirmation: boolean;
  commitSha: string | null;
  commitMessage: string | null;
}

export interface SyncNotebookInput {
  db: PkmsDatabase;
  transport: GitHubTransport;
  token: string;
  notebookId: string;
  now?: () => number;
  /** Payloads larger than this (bytes) use transport.putLargeFile when it exists. Default 900 KiB. */
  largeFileThresholdBytes?: number;
}

export interface ResolveConflictInput {
  db: PkmsDatabase;
  transport: GitHubTransport;
  token: string;
  conflictId: string;
  resolution: ConflictResolution;
  now?: () => number;
  largeFileThresholdBytes?: number;
}

const NOTEBOOK_FILE = "notebook.json";
const README_FILE = "README.md";
const NOTEBOOK_ITEM_ID = "notebook";
const DEFAULT_LARGE_FILE_THRESHOLD = 900 * 1024;
const EMPTY_DOC: DocNode = { type: "doc", content: [] };

/* ------------------------------------------------------------------ */
/* Repository file schemas (boundary validation)                       */
/* ------------------------------------------------------------------ */

const repoItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["chapter", "page"]),
  parentId: z.string().nullable(),
  title: z.string(),
  order: z.number(),
  icon: z.string().nullable().optional(),
  tags: z.array(z.string()),
  favorite: z.boolean(),
  archived: z.boolean(),
  path: z.string(),
});

const notebookMetaSchema = z.object({
  schemaVersion: z.number(),
  id: z.string().min(1),
  title: z.string(),
  description: z.string(),
  category: z.string().nullable(),
  color: z.string(),
  logo: z.record(z.string(), z.unknown()),
  cover: z.string().optional(),
  tags: z.array(z.string()),
  items: z.array(repoItemSchema),
  assets: z.array(z.object({ assetId: z.string().min(1), path: z.string().min(1), hash: z.string().min(1) })).optional(),
});

const pageFileSchema = z.object({
  schemaVersion: z.number(),
  id: z.string().min(1),
  title: z.string(),
  tags: z.array(z.string()),
  hash: z.string().optional(),
  doc: z.unknown(),
});

/* ------------------------------------------------------------------ */
/* Hashing                                                             */
/* ------------------------------------------------------------------ */

/** Page identity for sync: title, tags and canonical document (see docs/sync-strategy.md §2). */
function pageHashOf(title: string, tags: string[], doc: DocNode): Promise<string> {
  return contentHashOf({ title, tags, doc });
}

/** Notebook structure hash: notebook fields + chapter/page placement. Page content is excluded. */
function notebookHashOf(meta: RepoNotebookMeta): Promise<string> {
  const items = [...meta.items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      parentId: i.parentId ?? null,
      order: i.order,
      favorite: i.favorite,
      archived: i.archived,
      // Page titles and tags live in the page JSON; only chapters carry them in notebook.json.
      ...(i.kind === "chapter" ? { title: i.title, tags: [...i.tags].sort() } : {}),
    }));
  // The asset manifest only contributes when non-empty, so notebooks without assets keep their hash.
  const assets = [...(meta.assets ?? [])]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((a) => ({ assetId: a.assetId, path: a.path, hash: a.hash }));
  return contentHashOf({
    title: meta.title,
    description: meta.description,
    category: meta.category,
    color: meta.color,
    tags: [...meta.tags].sort(),
    items,
    ...(assets.length > 0 ? { assets } : {}),
  });
}

/* ------------------------------------------------------------------ */
/* State snapshots                                                     */
/* ------------------------------------------------------------------ */

interface LocalState {
  notebook: Notebook;
  items: Map<string, Item>;
  build: NotebookFiles;
  /** Generated repo-relative text files (notebook-relative paths). */
  files: Map<string, string>;
  assets: Map<string, Asset>;
  docs: Map<string, PageDocRecord>;
  /** Live (not trashed) pages only. */
  pageHashes: Map<string, string>;
  notebookHash: string;
}

interface RemotePage {
  itemId: string;
  /** Notebook-relative path without extension, e.g. "chapters/01-intro/apuntes". */
  relPath: string;
  jsonSha: string;
  title: string;
  tags: string[];
  doc: DocNode;
  hash: string;
}

interface RemoteState {
  /** Notebook-relative path → blob sha, for every file under the link path. */
  blobs: Map<string, string>;
  pages: Map<string, RemotePage>;
  pagesByPath: Map<string, RemotePage>;
  notebookSha: string | null;
  notebookMeta: RepoNotebookMeta | null;
  notebookHash: string | null;
}

async function loadLocal(db: PkmsDatabase, notebook: Notebook): Promise<LocalState> {
  const rows = await db.items.where("notebookId").equals(notebook.id).toArray();
  const docs = new Map<string, PageDocRecord>();
  const pageIds = rows.filter((i) => i.kind === "page").map((i) => i.id);
  for (const row of await db.docs.bulkGet(pageIds)) {
    if (row) docs.set(row.itemId, row);
  }
  const assetRows = await db.assets.where("notebookId").equals(notebook.id).toArray();
  const assets = new Map(assetRows.map((a) => [a.id, a]));
  const build = buildNotebookFiles({
    notebook,
    items: rows,
    docs: (id) => docs.get(id),
    assets: (id) => assets.get(id),
  });
  const items = new Map(rows.map((i) => [i.id, i]));
  const pageHashes = new Map<string, string>();
  for (const itemId of Object.keys(build.pagePaths)) {
    const item = items.get(itemId);
    if (!item) continue;
    pageHashes.set(itemId, await pageHashOf(item.title, item.tags, docs.get(itemId)?.doc ?? EMPTY_DOC));
  }
  return {
    notebook,
    items,
    build,
    files: new Map(build.files.map((f) => [f.path, f.text])),
    assets,
    docs,
    pageHashes,
    notebookHash: await notebookHashOf(build.meta),
  };
}

function parseNotebookMeta(text: string): RepoNotebookMeta {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new PkmsError("VALIDATION", "Remote notebook.json is not valid JSON");
  }
  const parsed = notebookMetaSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PkmsError("VALIDATION", `Remote notebook.json is invalid: ${parsed.error.issues[0]?.message ?? "bad shape"}`);
  }
  if (parsed.data.schemaVersion !== 1 && parsed.data.schemaVersion !== NOTEBOOK_SCHEMA_VERSION) {
    throw new PkmsError("VALIDATION", `Unsupported notebook.json schemaVersion ${parsed.data.schemaVersion}`);
  }
  // Schema 1 predates the asset manifest, so it reads as an empty manifest.
  return { ...parsed.data, assets: parsed.data.assets ?? [] };
}

/** Returns null when the file is not page-shaped (so it is ignored), throws on unsupported versions. */
function parsePageFile(text: string): z.infer<typeof pageFileSchema> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = pageFileSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (parsed.data.schemaVersion !== REPO_SCHEMA_VERSION) {
    throw new PkmsError("VALIDATION", `Unsupported page schemaVersion ${parsed.data.schemaVersion}`);
  }
  return parsed.data;
}

async function fetchRemote(
  transport: GitHubTransport,
  token: string,
  ref: RepoRef,
  dir: string,
  knownPagePaths: Set<string>,
): Promise<RemoteState> {
  const { entries } = await transport.getTree(token, ref, dir);
  const blobs = blobsOf(entries, dir);

  let notebookSha: string | null = null;
  let notebookMeta: RepoNotebookMeta | null = null;
  let notebookHash: string | null = null;
  if (blobs.has(NOTEBOOK_FILE)) {
    const file = await transport.getFile(token, ref, repoPathOf(dir, NOTEBOOK_FILE));
    notebookSha = file.sha;
    notebookMeta = parseNotebookMeta(base64ToText(file.contentBase64));
    notebookHash = await notebookHashOf(notebookMeta);
  }

  const jsonRels = [...blobs.keys()].filter((rel) => rel.endsWith(".json") && rel !== NOTEBOOK_FILE);
  const loaded = await Promise.all(
    jsonRels.map(async (rel) => {
      const file = await transport.getFile(token, ref, repoPathOf(dir, rel));
      const relPath = rel.slice(0, -".json".length);
      const parsed = parsePageFile(base64ToText(file.contentBase64));
      if (!parsed) {
        // A file that a base page once occupied must not silently disappear from the remote side.
        if (knownPagePaths.has(relPath)) {
          throw new PkmsError("VALIDATION", `Remote page file ${rel} is not valid; sync stopped to avoid treating it as deleted`);
        }
        return null;
      }
      const doc = validateDoc(parsed.doc);
      const title = parsed.title.slice(0, MAX_TITLE_LENGTH);
      const page: RemotePage = {
        itemId: parsed.id,
        relPath,
        jsonSha: file.sha,
        title,
        tags: parsed.tags,
        doc,
        hash: await pageHashOf(title, parsed.tags, doc),
      };
      return page;
    }),
  );

  const pages = new Map<string, RemotePage>();
  const pagesByPath = new Map<string, RemotePage>();
  for (const page of loaded) {
    if (!page) continue;
    if (pages.has(page.itemId)) throw new PkmsError("VALIDATION", `Duplicate page id ${page.itemId} in repository`);
    pages.set(page.itemId, page);
    pagesByPath.set(page.relPath, page);
  }
  return { blobs, pages, pagesByPath, notebookSha, notebookMeta, notebookHash };
}

/* ------------------------------------------------------------------ */
/** Notebook-relative blob map (path → sha) for every file under `dir`. */
function blobsOf(entries: { path: string; sha: string; type: string }[], dir: string): Map<string, string> {
  const prefix = dir ? `${dir}/` : "";
  const blobs = new Map<string, string>();
  for (const entry of entries) {
    if (entry.type === "blob" && entry.path.startsWith(prefix)) blobs.set(entry.path.slice(prefix.length), entry.sha);
  }
  return blobs;
}

/**
 * Downloads and verifies every manifest asset not stored locally yet (schema 2+). Runs in the read
 * phase, so a corrupt remote asset throws VALIDATION before the first write.
 */
async function fetchMissingAssets(
  db: PkmsDatabase,
  transport: GitHubTransport,
  token: string,
  ref: RepoRef,
  dir: string,
  notebookId: string,
  meta: RepoNotebookMeta | null,
  now: number,
): Promise<Asset[]> {
  if (!meta || meta.schemaVersion < NOTEBOOK_SCHEMA_VERSION) return [];
  const pulled: Asset[] = [];
  for (const entry of meta.assets ?? []) {
    if (!entry.path.startsWith("assets/") || !isSafeRepoPath(entry.path)) {
      throw new PkmsError("VALIDATION", "Remote asset manifest contains an unsafe path");
    }
    if (await db.assets.get(entry.assetId)) continue;
    const file = await transport.getFile(token, ref, repoPathOf(dir, entry.path));
    const bytes = base64ToBytes(file.contentBase64);
    const name = entry.path.slice(entry.path.lastIndexOf("/") + 1);
    const validated = validateAsset({ name, declaredMime: "", bytes });
    if ((await sha256Hex(bytes)) !== entry.hash) {
      throw new PkmsError("VALIDATION", `Remote asset ${entry.path} does not match its manifest hash`);
    }
    pulled.push({
      id: entry.assetId,
      notebookId,
      name,
      mime: validated.mime,
      size: bytes.byteLength,
      hash: entry.hash,
      data: bytes.slice().buffer as ArrayBuffer,
      createdAt: now,
    });
  }
  return pulled;
}

/* ------------------------------------------------------------------ */
/* Planning (pure decisions, no writes)                                */
/* ------------------------------------------------------------------ */

type PageAction = PageSyncAction["type"] | "converge" | "forget";

interface PagePlan {
  itemId: string;
  action: PageAction;
  localHash: string | null;
  baseEntry: SyncBaseEntry | undefined;
  remote: RemotePage | null;
}

type NotebookAction = "none" | "converge" | "push" | "pull" | "conflict";

interface AssetPlan {
  assetId: string;
  path: string;
  asset: Asset;
}

interface SyncPlan {
  pages: PagePlan[];
  notebook: NotebookAction;
  assetsToPush: AssetPlan[];
  assetsPresent: AssetPlan[];
  hasPushWork: boolean;
  message: string | null;
}

function planPages(local: LocalState, remote: RemoteState, base: SyncBase): PagePlan[] {
  const ids = new Set<string>([...local.pageHashes.keys(), ...Object.keys(base.pages), ...remote.pages.keys()]);
  const plans: PagePlan[] = [];
  for (const itemId of ids) {
    const localHash = local.pageHashes.get(itemId) ?? null;
    const remotePage = remote.pages.get(itemId) ?? null;
    const baseEntry = base.pages[itemId];
    const baseHash = baseEntry?.contentHash ?? null;
    const decision = decidePageSync({ localHash, baseHash, remoteHash: remotePage?.hash ?? null }).type;

    let action: PageAction = decision;
    if (decision === "none") {
      if (localHash === null && remotePage === null && baseEntry) action = "forget";
      else if (localHash !== null && localHash === remotePage?.hash && baseHash !== localHash) action = "converge";
      else continue;
    }

    if (action === "push-page") {
      const rel = local.build.pagePaths[itemId];
      const owner = rel === undefined ? undefined : remote.pagesByPath.get(rel);
      if (owner && owner.itemId !== itemId) {
        throw new PkmsError("SYNC_CONFLICT", `Path ${rel} is already used by another remote page; rename the page and sync again`);
      }
    }
    plans.push({ itemId, action, localHash, baseEntry, remote: remotePage });
  }
  return plans;
}

function planNotebook(local: LocalState, remote: RemoteState, base: SyncBase): NotebookAction {
  const baseHash = base.notebookHash === "" ? null : base.notebookHash;
  // First sync of a notebook with no local structure: nothing local to protect, so the remote structure is pulled.
  if (baseHash === null && local.build.meta.items.length === 0 && remote.notebookHash !== null && remote.notebookHash !== local.notebookHash) {
    return "pull";
  }
  const decision = decidePageSync({
    localHash: local.notebookHash,
    baseHash,
    remoteHash: remote.notebookHash,
  }).type;
  switch (decision) {
    case "none":
      return remote.notebookHash === local.notebookHash && baseHash !== local.notebookHash ? "converge" : "none";
    case "push-page":
    case "push-delete":
    case "pull-delete":
      // A deleted remote notebook.json is recreated from local state; local is never deleted from here.
      return "push";
    case "pull-page":
      return "pull";
    case "conflict":
      return "conflict";
    default:
      return "none";
  }
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function commitMessageFor(pages: PagePlan[], notebookPush: boolean, assetCount: number): string | null {
  const updated = pages.filter((p) => p.action === "push-page" && p.baseEntry).length;
  const added = pages.filter((p) => p.action === "push-page" && !p.baseEntry).length;
  const deleted = pages.filter((p) => p.action === "push-delete").length;
  const parts: string[] = [];
  if (updated) parts.push(`update ${plural(updated, "page")}`);
  if (added) parts.push(`add ${plural(added, "page")}`);
  if (deleted) parts.push(`delete ${plural(deleted, "page")}`);
  if (assetCount) parts.push(`add ${plural(assetCount, "asset")}`);
  if (parts.length === 0 && notebookPush) parts.push("update notebook.json");
  return parts.length > 0 ? `sync: ${parts.join(", ")}` : null;
}

function planSync(local: LocalState, remote: RemoteState, base: SyncBase): SyncPlan {
  const pages = planPages(local, remote, base);
  const notebook = planNotebook(local, remote, base);
  const assetsToPush: AssetPlan[] = [];
  const assetsPresent: AssetPlan[] = [];
  for (const entry of local.build.assets) {
    const asset = local.assets.get(entry.assetId);
    if (!asset) continue;
    const plan: AssetPlan = { assetId: entry.assetId, path: entry.path, asset };
    // Assets are content-addressed (hash in the file name), so an existing path is already correct.
    if (remote.blobs.has(entry.path)) assetsPresent.push(plan);
    else assetsToPush.push(plan);
  }
  const hasPushWork =
    pages.some((p) => p.action === "push-page" || p.action === "push-delete") ||
    assetsToPush.length > 0 ||
    notebook === "push";
  return {
    pages,
    notebook,
    assetsToPush,
    assetsPresent,
    hasPushWork,
    message: commitMessageFor(pages, notebook === "push", assetsToPush.length),
  };
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

interface Writer {
  transport: GitHubTransport;
  token: string;
  ref: RepoRef;
  dir: string;
  message: string;
  lastCommitSha: string | null;
  largeFileThresholdBytes: number;
}

function repoPathOf(dir: string, rel: string): string {
  return dir ? `${dir}/${rel}` : rel;
}

/** Single write entry point: payloads above the threshold use the Git Data API when the transport has it. */
async function putContent(w: Writer, rel: string, bytes: Uint8Array, sha?: string): Promise<string> {
  const path = repoPathOf(w.dir, rel);
  const base64 = bytesToBase64(bytes);
  const useLarge = bytes.byteLength > w.largeFileThresholdBytes && w.transport.putLargeFile !== undefined;
  const result = useLarge
    ? await w.transport.putLargeFile!(w.token, w.ref, path, base64, w.message, sha)
    : await w.transport.putFile(w.token, w.ref, path, base64, w.message, sha);
  w.lastCommitSha = result.commitSha;
  return result.sha;
}

async function putText(w: Writer, rel: string, text: string, sha?: string): Promise<string> {
  return putContent(w, rel, new TextEncoder().encode(text), sha);
}

async function putBytes(w: Writer, rel: string, bytes: Uint8Array, sha?: string): Promise<string> {
  return putContent(w, rel, bytes, sha);
}

async function removeFile(w: Writer, rel: string, sha: string): Promise<void> {
  const result = await w.transport.deleteFile(w.token, w.ref, repoPathOf(w.dir, rel), w.message, sha);
  w.lastCommitSha = result.commitSha;
}

function must<T>(value: T | null | undefined, message: string): T {
  if (value === null || value === undefined) throw new PkmsError("IO", message);
  return value;
}

function textOf(local: LocalState, rel: string): string {
  return must(local.files.get(rel), `Generated file missing: ${rel}`);
}

/** Writes a page's JSON + Markdown; handles renames by removing the old remote path afterwards. */
async function pushPage(w: Writer, local: LocalState, remote: RemoteState, itemId: string): Promise<string> {
  const rel = must(local.build.pagePaths[itemId], "Page has no repository path");
  const current = remote.pages.get(itemId) ?? null;
  const jsonSha = current && current.relPath === rel ? current.jsonSha : undefined;
  const newJsonSha = await putText(w, `${rel}.json`, textOf(local, `${rel}.json`), jsonSha);
  await putText(w, `${rel}.md`, textOf(local, `${rel}.md`), remote.blobs.get(`${rel}.md`));
  if (current && current.relPath !== rel) {
    await removeFile(w, `${current.relPath}.json`, current.jsonSha);
    const oldMd = remote.blobs.get(`${current.relPath}.md`);
    if (oldMd !== undefined) await removeFile(w, `${current.relPath}.md`, oldMd);
  }
  return newJsonSha;
}

/* ------------------------------------------------------------------ */
/* Local application of remote changes                                 */
/* ------------------------------------------------------------------ */

interface Placement {
  parentId: string | null;
  order: number;
}

interface PageContent {
  itemId: string;
  title: string;
  tags: string[];
  doc: DocNode;
}

async function appendOrder(db: PkmsDatabase, notebookId: string, parentId: string | null): Promise<number> {
  const siblings = (await db.items.where("notebookId").equals(notebookId).toArray()).filter(
    (r) => (r.parentId ?? null) === parentId && r.trashedAt === null,
  );
  return orderForIndex(siblings, siblings.length);
}

/** Ensures a remote chapter exists locally (preserving its id), creating missing ancestors first. */
async function ensureChapter(
  db: PkmsDatabase,
  notebookId: string,
  id: string,
  meta: Map<string, RepoItemMeta>,
  now: number,
  seen: Set<string> = new Set(),
): Promise<string | null> {
  if (seen.has(id)) throw new PkmsError("VALIDATION", "Cyclic chapter hierarchy in notebook.json");
  seen.add(id);
  const local = await db.items.get(id);
  if (local) {
    if (local.notebookId !== notebookId || local.kind !== "chapter") {
      throw new PkmsError("VALIDATION", "Remote chapter id collides with a local item");
    }
    return id;
  }
  const m = meta.get(id);
  if (!m || m.kind !== "chapter") return null;
  const parentId = m.parentId ? await ensureChapter(db, notebookId, m.parentId, meta, now, seen) : null;
  const chapter: Item = {
    id,
    notebookId,
    parentId,
    kind: "chapter",
    title: m.title.slice(0, MAX_TITLE_LENGTH),
    icon: m.icon ?? null,
    tags: normalizeTags(m.tags),
    favorite: m.favorite,
    archivedAt: m.archived ? now : null,
    trashedAt: null,
    trashedFrom: null,
    createdAt: now,
    updatedAt: now,
    order: m.order,
  };
  await db.items.put(chapter);
  return id;
}

async function placementFor(
  db: PkmsDatabase,
  notebookId: string,
  itemId: string,
  meta: Map<string, RepoItemMeta>,
  now: number,
): Promise<Placement> {
  const m = meta.get(itemId);
  const parentId = m?.parentId ? await ensureChapter(db, notebookId, m.parentId, meta, now) : null;
  const order = m ? m.order : await appendOrder(db, notebookId, parentId);
  return { parentId, order };
}

/** Writes a page's document and title/tags locally, reindexing search. Hashes are computed before the tx. */
async function applyPageContent(
  db: PkmsDatabase,
  notebookId: string,
  content: PageContent,
  placement: Placement | null,
  now: number,
): Promise<void> {
  const plainText = plainTextFromDoc(content.doc);
  const wordCount = countWords(plainText);
  const contentHash = await contentHashOf(content.doc);
  await db.transaction("rw", [db.items, db.docs, db.search], async () => {
    const existing = await db.items.get(content.itemId);
    if (existing && (existing.notebookId !== notebookId || existing.kind !== "page")) {
      throw new PkmsError("VALIDATION", "Remote page id collides with a local item");
    }
    let item: Item;
    if (existing) {
      item = {
        ...existing,
        title: content.title,
        tags: normalizeTags(content.tags),
        trashedAt: null,
        trashedFrom: null,
        updatedAt: now,
      };
    } else {
      const target = must(placement, "Placement required for a new page");
      item = {
        id: content.itemId,
        notebookId,
        parentId: target.parentId,
        kind: "page",
        title: content.title,
        icon: null,
        tags: normalizeTags(content.tags),
        favorite: false,
        archivedAt: null,
        trashedAt: null,
        trashedFrom: null,
        createdAt: now,
        updatedAt: now,
        order: target.order,
      };
    }
    await db.items.put(item);
    const previous = await db.docs.get(content.itemId);
    await db.docs.put({
      itemId: content.itemId,
      doc: content.doc,
      plainText,
      wordCount,
      contentHash,
      revision: (previous?.revision ?? 0) + 1,
      updatedAt: now,
    });
    await replaceSearchRows(db, content.itemId, notebookId, item.title, item.tags, plainText);
  });
}

/** Applies remote notebook.json structure: notebook fields, chapter placement, page placement and flags. */
async function applyRemoteNotebook(db: PkmsDatabase, notebook: Notebook, meta: RepoNotebookMeta, now: number): Promise<void> {
  const metaById = new Map(meta.items.map((i) => [i.id, i]));
  await db.transaction("rw", [db.notebooks, db.items], async () => {
    const fresh = await db.notebooks.get(notebook.id);
    if (!fresh) throw new PkmsError("NOT_FOUND", "Notebook not found");
    await db.notebooks.put({
      ...fresh,
      title: meta.title.trim() ? meta.title.slice(0, MAX_TITLE_LENGTH) : fresh.title,
      description: meta.description,
      category: meta.category,
      color: /^#[0-9a-f]{6}$/i.test(meta.color) ? meta.color : fresh.color,
      tags: normalizeTags(meta.tags),
      updatedAt: now,
    });
    for (const m of meta.items) {
      if (m.kind === "chapter") await ensureChapter(db, notebook.id, m.id, metaById, now);
    }
    for (const m of meta.items) {
      const local = await db.items.get(m.id);
      if (!local || local.notebookId !== notebook.id || local.kind !== m.kind) continue;
      const parentId = m.parentId ? await ensureChapter(db, notebook.id, m.parentId, metaById, now) : null;
      const titlePatch = m.kind === "chapter" ? { title: m.title.slice(0, MAX_TITLE_LENGTH), tags: normalizeTags(m.tags) } : {};
      await db.items.put({
        ...local,
        ...titlePatch,
        parentId,
        order: m.order,
        favorite: m.favorite,
        archivedAt: m.archived ? (local.archivedAt ?? now) : null,
        updatedAt: now,
      });
    }
  });
}

/**
 * Trashes a page via PkmsRepository.trashItem, then removes the outbox row that trash appended:
 * a remote-driven change must not be replayed as a local operation.
 */
async function trashPageFromRemote(db: PkmsDatabase, repo: PkmsRepository, itemId: string): Promise<void> {
  const last = await db.outbox.orderBy("seq").last();
  const since = last?.seq ?? 0;
  await repo.trashItem(itemId);
  const created = await db.outbox.where("seq").above(since).toArray();
  const seqs = created
    .filter((e) => e.op === "item.trash" && e.itemId === itemId)
    .map((e) => e.seq)
    .filter((s): s is number => typeof s === "number");
  await repo.clearOutbox(seqs);
}

async function upsertConflict(
  db: PkmsDatabase,
  input: {
    notebookId: string;
    itemId: string;
    localHash: string;
    baseHash: string | null;
    remote: RemotePage | null;
    remoteMeta: RepoNotebookMeta | null;
  },
  now: number,
): Promise<string> {
  const remote = input.remote;
  const remoteDoc: PageDocRecord | null = remote
    ? {
        itemId: input.itemId,
        doc: remote.doc,
        plainText: plainTextFromDoc(remote.doc),
        wordCount: countWords(plainTextFromDoc(remote.doc)),
        contentHash: await contentHashOf(remote.doc),
        revision: 1,
        updatedAt: now,
      }
    : null;
  const metaItem = remote ? input.remoteMeta?.items.find((i) => i.id === input.itemId && i.kind === "page") : undefined;
  const remoteItem: Item | null =
    remote && metaItem
      ? {
          id: input.itemId,
          notebookId: input.notebookId,
          parentId: metaItem.parentId,
          kind: "page",
          title: remote.title,
          icon: metaItem.icon ?? null,
          tags: remote.tags,
          favorite: metaItem.favorite,
          archivedAt: metaItem.archived ? now : null,
          trashedAt: null,
          trashedFrom: null,
          createdAt: now,
          updatedAt: now,
          order: metaItem.order,
        }
      : null;
  const existing = (await db.conflicts.where("itemId").equals(input.itemId).toArray()).find(
    (c) => c.notebookId === input.notebookId,
  );
  const record: ConflictRecord = {
    id: existing?.id ?? newId(),
    notebookId: input.notebookId,
    itemId: input.itemId,
    localHash: input.localHash,
    remoteHash: remote?.hash ?? "",
    baseHash: input.baseHash,
    remoteDoc,
    remoteItem,
    createdAt: existing?.createdAt ?? now,
  };
  await db.conflicts.put(record);
  return record.id;
}

/* ------------------------------------------------------------------ */
/** Stores (or refreshes) the single notebook-metadata conflict for a notebook; same id on repeat syncs. */
async function upsertNotebookConflict(
  db: PkmsDatabase,
  input: {
    notebookId: string;
    localHash: string;
    baseHash: string | null;
    remoteHash: string | null;
    remoteMeta: RepoNotebookMeta | null;
  },
  now: number,
): Promise<string> {
  const existing = (await db.conflicts.where("itemId").equals(NOTEBOOK_ITEM_ID).toArray()).find(
    (c) => c.notebookId === input.notebookId,
  );
  const record: ConflictRecord = {
    id: existing?.id ?? newId(),
    notebookId: input.notebookId,
    itemId: NOTEBOOK_ITEM_ID,
    localHash: input.localHash,
    remoteHash: input.remoteHash ?? "",
    baseHash: input.baseHash,
    remoteDoc: null,
    remoteItem: null,
    remoteNotebook: input.remoteMeta,
    createdAt: existing?.createdAt ?? now,
  };
  await db.conflicts.put(record);
  return record.id;
}

/* ------------------------------------------------------------------ */
/* Sync base & link state                                              */
/* ------------------------------------------------------------------ */

function emptyBase(): SyncBase {
  return { notebookHash: "", remoteSha: "", pages: {}, assets: {} };
}

async function loadBase(db: PkmsDatabase, notebookId: string): Promise<SyncBase> {
  return (await db.syncState.get(notebookId))?.base ?? emptyBase();
}

async function saveBase(db: PkmsDatabase, notebookId: string, base: SyncBase, now: number): Promise<void> {
  await db.syncState.put({ notebookId, base, updatedAt: now });
}

function requireLink(notebook: Notebook): NotebookSyncLink {
  if (!notebook.sync) throw new PkmsError("VALIDATION", "notebook is not linked");
  return notebook.sync;
}

function normalizeDir(path: string): string {
  const dir = path.replace(/^\/+|\/+$/g, "");
  if (dir !== "" && !isSafeRepoPath(dir)) throw new PkmsError("VALIDATION", "Unsafe notebook path in sync link");
  return dir;
}

function refOf(link: NotebookSyncLink): RepoRef {
  return { owner: link.owner, repo: link.repo, branch: link.branch };
}

function knownPagePaths(base: SyncBase): Set<string> {
  return new Set(Object.values(base.pages).map((entry) => entry.path));
}

async function assertCanPublish(transport: GitHubTransport, token: string, link: NotebookSyncLink): Promise<void> {
  const info = await transport.getRepo(token, link.owner, link.repo);
  if (!info.private && link.publicPublishConfirmed !== true) {
    throw new PkmsError("FORBIDDEN_OPERATION", "Confirm publishing to this public repository before pushing");
  }
}

async function markLinkSynced(db: PkmsDatabase, notebookId: string, at: number, commitSha: string | null): Promise<void> {
  const fresh = await db.notebooks.get(notebookId);
  if (!fresh?.sync) return;
  await db.notebooks.put({ ...fresh, sync: { ...fresh.sync, lastSyncedAt: at, lastCommitSha: commitSha } });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export async function syncNotebook(input: SyncNotebookInput): Promise<SyncReport> {
  const { db, transport, token } = input;
  const now = input.now ?? Date.now;
  const repo = new PkmsRepository(db);
  const notebook = await repo.getNotebook(input.notebookId);
  const link = requireLink(notebook);
  const dir = normalizeDir(link.path);
  const ref = refOf(link);

  // Reads only: nothing is written until the plan is complete and the public guard has passed.
  const repoInfo = await transport.getRepo(token, link.owner, link.repo);
  const base = await loadBase(db, notebook.id);
  const local = await loadLocal(db, notebook);
  const remote = await fetchRemote(transport, token, ref, dir, knownPagePaths(base));
  const plan = planSync(local, remote, base);
  const assetsToPull = await fetchMissingAssets(db, transport, token, ref, dir, notebook.id, remote.notebookMeta, now());
  const outbox = planOutboxReplay(await repo.listOutbox(notebook.id));

  const report: SyncReport = {
    pushed: [],
    pulled: [],
    deleted: [],
    conflicts: [],
    assetsPulled: 0,
    lossy: local.build.lossy,
    needsPublicConfirmation: false,
    commitSha: null,
    commitMessage: null,
  };

  if (plan.hasPushWork && !repoInfo.private && link.publicPublishConfirmed !== true) {
    report.needsPublicConfirmation = true;
    return report;
  }

  const writer: Writer = {
    transport,
    token,
    ref,
    dir,
    message: plan.message ?? "sync: update notebook.json",
    lastCommitSha: null,
    largeFileThresholdBytes: input.largeFileThresholdBytes ?? DEFAULT_LARGE_FILE_THRESHOLD,
  };
  try {
    await executePlan({ db, repo, notebook, writer, local, remote, base, plan, report, now, assetsToPull });
  } finally {
    await saveBase(db, notebook.id, base, now());
  }

  report.commitSha = writer.lastCommitSha;
  report.commitMessage = writer.lastCommitSha ? writer.message : null;
  await repo.clearOutbox(outbox.coveredSeqs);
  await markLinkSynced(db, notebook.id, now(), writer.lastCommitSha ?? link.lastCommitSha);
  return report;
}

interface ExecContext {
  db: PkmsDatabase;
  repo: PkmsRepository;
  notebook: Notebook;
  writer: Writer;
  local: LocalState;
  remote: RemoteState;
  base: SyncBase;
  plan: SyncPlan;
  report: SyncReport;
  now: () => number;
  assetsToPull: Asset[];
}

async function executePlan(c: ExecContext): Promise<void> {
  const { db, repo, notebook, writer, local, remote, base, plan, report } = c;
  const now = c.now();

  // Assets first so pages never reference files that are not yet in the repository.
  for (const a of plan.assetsToPush) {
    await putBytes(writer, a.path, new Uint8Array(a.asset.data));
    base.assets[a.assetId] = { path: a.path, hash: a.asset.hash };
  }
  for (const a of plan.assetsPresent) {
    base.assets[a.assetId] = { path: a.path, hash: a.asset.hash };
  }

  for (const p of plan.pages.filter((x) => x.action === "push-page")) {
    const jsonSha = await pushPage(writer, local, remote, p.itemId);
    base.pages[p.itemId] = {
      path: must(local.build.pagePaths[p.itemId], "Page has no repository path"),
      contentHash: must(p.localHash, "Local page hash missing"),
      remoteSha: jsonSha,
    };
    report.pushed.push(p.itemId);
  }

  if (plan.notebook === "push") {
    const sha = await putText(writer, NOTEBOOK_FILE, textOf(local, NOTEBOOK_FILE), remote.notebookSha ?? undefined);
    await putText(writer, README_FILE, textOf(local, README_FILE), remote.blobs.get(README_FILE));
    base.notebookHash = local.notebookHash;
    base.remoteSha = sha;
  }

  for (const p of plan.pages.filter((x) => x.action === "push-delete")) {
    if (p.remote) {
      await removeFile(writer, `${p.remote.relPath}.json`, p.remote.jsonSha);
      const md = remote.blobs.get(`${p.remote.relPath}.md`);
      if (md !== undefined) await removeFile(writer, `${p.remote.relPath}.md`, md);
    }
    delete base.pages[p.itemId];
    report.deleted.push(p.itemId);
  }

  // Notebook structure before page pulls so pulled pages find their chapters.
  if (plan.notebook === "pull") {
    const meta = must(remote.notebookMeta, "Remote notebook.json missing during pull");
    await applyRemoteNotebook(db, notebook, meta, now);
    base.notebookHash = must(remote.notebookHash, "Remote notebook hash missing");
    base.remoteSha = remote.notebookSha ?? "";
  } else if (plan.notebook === "converge") {
    base.notebookHash = local.notebookHash;
    base.remoteSha = remote.notebookSha ?? "";
  }
  const metaById = new Map((remote.notebookMeta?.items ?? []).map((i) => [i.id, i]));

  for (const p of plan.pages.filter((x) => x.action === "pull-page")) {
    const r = must(p.remote, "Remote page missing during pull");
    const existing = await db.items.get(p.itemId);
    const placement = existing ? null : await placementFor(db, notebook.id, p.itemId, metaById, now);
    await applyPageContent(db, notebook.id, { itemId: r.itemId, title: r.title, tags: r.tags, doc: r.doc }, placement, now);
    base.pages[p.itemId] = { path: r.relPath, contentHash: r.hash, remoteSha: r.jsonSha };
    report.pulled.push(p.itemId);
  }

  for (const p of plan.pages.filter((x) => x.action === "pull-delete")) {
    await trashPageFromRemote(db, repo, p.itemId);
    delete base.pages[p.itemId];
    report.deleted.push(p.itemId);
  }

  for (const p of plan.pages.filter((x) => x.action === "forget")) {
    delete base.pages[p.itemId];
  }

  for (const p of plan.pages.filter((x) => x.action === "converge")) {
    const r = must(p.remote, "Remote page missing during convergence");
    base.pages[p.itemId] = { path: r.relPath, contentHash: must(p.localHash, "Local page hash missing"), remoteSha: r.jsonSha };
  }

  for (const p of plan.pages.filter((x) => x.action === "conflict")) {
    const id = await upsertConflict(
      db,
      {
        notebookId: notebook.id,
        itemId: p.itemId,
        localHash: p.localHash ?? "",
        baseHash: p.baseEntry?.contentHash ?? null,
        remote: p.remote,
        remoteMeta: remote.notebookMeta,
      },
      now,
    );
    report.conflicts.push(id);
  }
  if (plan.notebook === "conflict") {
    const id = await upsertNotebookConflict(
      db,
      {
        notebookId: notebook.id,
        localHash: local.notebookHash,
        baseHash: base.notebookHash || null,
        remoteHash: remote.notebookHash,
        remoteMeta: remote.notebookMeta,
      },
      now,
    );
    report.conflicts.push(id);
  }

  // Verified before the first write; stored last so a failure earlier never leaves orphan assets.
  for (const asset of c.assetsToPull) {
    await db.assets.put(asset);
    report.assetsPulled += 1;
  }
}

/**
 * Notebook-metadata conflict. keep-local pushes the local notebook.json (and any missing manifest assets);
 * use-remote applies the remote structure locally. Neither side is ever merged.
 */
async function resolveNotebookConflict(input: {
  db: PkmsDatabase;
  transport: GitHubTransport;
  token: string;
  conflict: ConflictRecord;
  notebook: Notebook;
  resolution: ConflictResolution;
  now: () => number;
  largeFileThresholdBytes?: number;
}): Promise<{ resolved: boolean }> {
  const { db, transport, token, conflict, notebook, resolution } = input;
  if (resolution === "keep-both") {
    throw new PkmsError("VALIDATION", "Notebook metadata conflicts support keep-local or use-remote");
  }
  const link = requireLink(notebook);
  const dir = normalizeDir(link.path);
  const ref = refOf(link);
  const t = input.now();
  const base = await loadBase(db, notebook.id);
  const blobs = blobsOf((await transport.getTree(token, ref, dir)).entries, dir);
  const writer: Writer = {
    transport,
    token,
    ref,
    dir,
    message: "sync: update notebook.json",
    lastCommitSha: null,
    largeFileThresholdBytes: input.largeFileThresholdBytes ?? DEFAULT_LARGE_FILE_THRESHOLD,
  };

  try {
    if (resolution === "keep-local") {
      await assertCanPublish(transport, token, link);
      const local = await loadLocal(db, notebook);
      // Manifest assets go first so the pushed notebook.json never references a missing file.
      for (const entry of local.build.assets) {
        const asset = local.assets.get(entry.assetId);
        if (asset && !blobs.has(entry.path)) await putBytes(writer, entry.path, new Uint8Array(asset.data));
      }
      const sha = await putText(writer, NOTEBOOK_FILE, textOf(local, NOTEBOOK_FILE), blobs.get(NOTEBOOK_FILE));
      await putText(writer, README_FILE, textOf(local, README_FILE), blobs.get(README_FILE));
      base.notebookHash = local.notebookHash;
      base.remoteSha = sha;
    } else {
      if (!blobs.has(NOTEBOOK_FILE)) {
        throw new PkmsError("VALIDATION", "The remote notebook.json was deleted; choose keep-local");
      }
      const file = await transport.getFile(token, ref, repoPathOf(dir, NOTEBOOK_FILE));
      const meta = parseNotebookMeta(base64ToText(file.contentBase64));
      const assets = await fetchMissingAssets(db, transport, token, ref, dir, notebook.id, meta, t);
      await applyRemoteNotebook(db, notebook, meta, t);
      for (const asset of assets) await db.assets.put(asset);
      base.notebookHash = await notebookHashOf(meta);
      base.remoteSha = file.sha;
    }
    await db.conflicts.delete(conflict.id);
  } finally {
    await saveBase(db, notebook.id, base, t);
  }
  return { resolved: true };
}

export async function resolveConflict(input: ResolveConflictInput): Promise<{ resolved: boolean }> {
  const { db, transport, token, resolution } = input;
  const now = input.now ?? Date.now;
  const repo = new PkmsRepository(db);

  const conflict = await db.conflicts.get(input.conflictId);
  if (!conflict) throw new PkmsError("NOT_FOUND", "Conflict not found");
  const notebook = await repo.getNotebook(conflict.notebookId);
  if (conflict.itemId === NOTEBOOK_ITEM_ID) {
    return resolveNotebookConflict({
      db,
      transport,
      token,
      conflict,
      notebook,
      resolution,
      now,
      largeFileThresholdBytes: input.largeFileThresholdBytes,
    });
  }
  const link = requireLink(notebook);
  const dir = normalizeDir(link.path);
  const ref = refOf(link);

  const local = await loadLocal(db, notebook);
  const localItem = local.items.get(conflict.itemId);
  if (!localItem || localItem.kind !== "page" || localItem.trashedAt !== null || !local.pageHashes.has(conflict.itemId)) {
    // The local page is gone or trashed: the user must restore or purge it first.
    return { resolved: false };
  }

  const base = await loadBase(db, notebook.id);
  const remote = await fetchRemote(transport, token, ref, dir, knownPagePaths(base));
  const current = remote.pages.get(conflict.itemId) ?? null;
  const t = now();
  const writer: Writer = {
    transport,
    token,
    ref,
    dir,
    message: "sync: update 1 page",
    lastCommitSha: null,
    largeFileThresholdBytes: input.largeFileThresholdBytes ?? DEFAULT_LARGE_FILE_THRESHOLD,
  };

  try {
    if (resolution === "keep-local") {
      await assertCanPublish(transport, token, link);
      const jsonSha = await pushPage(writer, local, remote, conflict.itemId);
      for (const assetId of collectAssetIds(local.docs.get(conflict.itemId)?.doc ?? EMPTY_DOC)) {
        const entry = local.build.assets.find((a) => a.assetId === assetId);
        const asset = local.assets.get(assetId);
        if (entry && asset && !remote.blobs.has(entry.path)) {
          await putBytes(writer, entry.path, new Uint8Array(asset.data));
        }
      }
      base.pages[conflict.itemId] = {
        path: must(local.build.pagePaths[conflict.itemId], "Page has no repository path"),
        contentHash: must(local.pageHashes.get(conflict.itemId), "Local page hash missing"),
        remoteSha: jsonSha,
      };
    } else if (resolution === "use-remote") {
      if (!current || !conflict.remoteDoc) {
        // Remote deleted the page: accepting the remote state means trashing the local page.
        await trashPageFromRemote(db, repo, conflict.itemId);
        delete base.pages[conflict.itemId];
      } else {
        await applyPageContent(
          db,
          notebook.id,
          {
            itemId: conflict.itemId,
            title: conflict.remoteItem?.title ?? localItem.title,
            tags: conflict.remoteItem?.tags ?? localItem.tags,
            doc: conflict.remoteDoc.doc,
          },
          null,
          t,
        );
        // Base records the snapshot the user chose, so a newer remote change is still detected later.
        base.pages[conflict.itemId] = { path: current.relPath, contentHash: conflict.remoteHash, remoteSha: current.jsonSha };
      }
    } else {
      if (!conflict.remoteDoc) {
        throw new PkmsError("VALIDATION", "The remote page was deleted; choose keep-local or use-remote");
      }
      const siblings = sortByOrder(
        (await db.items.where("notebookId").equals(notebook.id).toArray()).filter(
          (r) => (r.parentId ?? null) === (localItem.parentId ?? null) && r.trashedAt === null,
        ),
      );
      const index = siblings.findIndex((s) => s.id === conflict.itemId);
      const copyId = newId();
      await applyPageContent(
        db,
        notebook.id,
        {
          itemId: copyId,
          title: conflictCopyTitle(localItem.title, new Date(t)),
          tags: localItem.tags,
          doc: conflict.remoteDoc.doc,
        },
        { parentId: localItem.parentId, order: orderForIndex(siblings, index + 1) },
        t,
      );
      if (current) {
        base.pages[conflict.itemId] = { path: current.relPath, contentHash: conflict.remoteHash, remoteSha: current.jsonSha };
      } else {
        delete base.pages[conflict.itemId];
      }
    }
    await db.conflicts.delete(conflict.id);
  } finally {
    await saveBase(db, notebook.id, base, t);
  }
  return { resolved: true };
}

export interface RestorePageInput {
  db: PkmsDatabase;
  transport: GitHubTransport;
  token: string;
  notebookId: string;
  itemId: string;
  /** Commit sha (40 or 64 lowercase hex characters) whose page content should be restored. */
  sha: string;
  /** Accepted for parity with the other entry points; the revision timestamp is set by saveDoc. */
  now?: () => number;
}

const COMMIT_SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * Restores a page's document, title and tags from a past commit as a new local revision (outbox
 * doc.update). Nothing is pushed here: the caller runs syncNotebook, which publishes the restored content.
 */
export async function restorePageFromCommit(input: RestorePageInput): Promise<{ title: string; revision: number }> {
  const { db, transport, token, itemId } = input;
  if (!COMMIT_SHA_PATTERN.test(input.sha)) {
    throw new PkmsError("VALIDATION", "Commit sha must be 40 or 64 lowercase hex characters");
  }
  const repo = new PkmsRepository(db);
  const notebook = await repo.getNotebook(input.notebookId);
  const link = requireLink(notebook);
  const dir = normalizeDir(link.path);
  // The commit sha is used as the ref: GitHub's Contents API accepts a commit sha in ?ref=.
  const ref: RepoRef = { owner: link.owner, repo: link.repo, branch: input.sha };

  const current = await db.items.get(itemId);
  if (!current || current.notebookId !== notebook.id || current.kind !== "page") {
    throw new PkmsError("NOT_FOUND", "Page not found in this notebook");
  }
  const notebookFile = await transport.getFile(token, ref, repoPathOf(dir, NOTEBOOK_FILE));
  const meta = parseNotebookMeta(base64ToText(notebookFile.contentBase64));
  const entry = meta.items.find((i) => i.id === itemId && i.kind === "page");
  if (!entry) throw new PkmsError("NOT_FOUND", "Page not found at that commit");
  const pageFile = await transport.getFile(token, ref, repoPathOf(dir, `${entry.path}.json`));
  const parsed = parsePageFile(base64ToText(pageFile.contentBase64));
  if (!parsed || parsed.id !== itemId) throw new PkmsError("VALIDATION", "The page file at that commit is not valid");
  const doc = validateDoc(parsed.doc);
  const title = parsed.title.slice(0, MAX_TITLE_LENGTH);
  if (!title.trim()) throw new PkmsError("VALIDATION", "The page title at that commit is empty");
  const tags = normalizeTags(parsed.tags);

  const saved = await repo.saveDoc(itemId, doc);
  if (current.title !== title || JSON.stringify(current.tags) !== JSON.stringify(tags)) {
    await repo.updateItem(itemId, { title, tags });
  }
  return { title, revision: saved.revision };
}

export async function confirmPublicPublish(input: { db: PkmsDatabase; notebookId: string }): Promise<void> {
  const notebook = await input.db.notebooks.get(input.notebookId);
  if (!notebook) throw new PkmsError("NOT_FOUND", "Notebook not found");
  const link = requireLink(notebook);
  await input.db.notebooks.put({ ...notebook, sync: { ...link, publicPublishConfirmed: true } });
}
