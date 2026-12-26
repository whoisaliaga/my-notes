import { z } from "zod";
import type { PkmsDatabase } from "@/data/db";
import { DEFAULT_COLOR, remapAssetIds } from "@/data/repository";
import { replaceSearchRows } from "@/data/searchIndex";
import { PkmsError, isPkmsError } from "@/domain/errors";
import { contentHashOf, sha256Hex } from "@/domain/hash";
import { newId } from "@/domain/id";
import { NOTEBOOK_SCHEMA_VERSION, REPO_SCHEMA_VERSION, type RepoItemMeta, type RepoNotebookMeta } from "@/domain/layout";
import { MAX_TITLE_LENGTH, countWords, normalizeTags, plainTextFromDoc } from "@/domain/text";
import type { Asset, DocNode, Item, Logo, Notebook, PageDocRecord } from "@/domain/types";
import { isSafeRepoPath, logoSchema, validateAsset, validateDoc } from "@/domain/validation";
import { base64ToBytes, base64ToText, type GitHubTransport, type RepoRef } from "./githubTransport";
import { markdownToDoc } from "@/domain/markdownImport";

/*
 * Imports a notebook from a GitHub repository written by the app (docs/plan-options-1-4.md §1.7).
 * Every remote read and every verification happens before the first local write, and all local
 * rows are written in one transaction. Ids are regenerated, so imported content never collides
 * with local items; no outbox entries are created because the content already exists remotely.
 * A repository without notebook.json is imported from its Markdown files and images instead (§1.8).
 */

export interface ImportRepoInput {
  db: PkmsDatabase;
  transport: GitHubTransport;
  token: string;
  owner: string;
  repo: string;
  branch: string;
  /** Repository folder holding the notebook; "" means the repository root. */
  path: string;
  now?: () => number;
}

export interface ImportRepoResult {
  notebookId: string;
  pages: number;
  chapters: number;
  assets: number;
  /** Markdown-only imports: notes about content that was not imported with full fidelity. */
  lossy?: string[];
}

const NOTEBOOK_FILE = "notebook.json";
const UNTITLED = "Imported notebook";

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
  hash: z.string().optional(),
});

const notebookSchema = z.object({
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

const pageSchema = z.object({
  schemaVersion: z.number(),
  id: z.string().min(1),
  title: z.string(),
  tags: z.array(z.string()),
  hash: z.string().optional(),
  doc: z.unknown(),
});

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

function repoPathOf(dir: string, rel: string): string {
  return dir ? `${dir}/${rel}` : rel;
}

function normalizeDir(path: string): string {
  const dir = path.replace(/^\/+|\/+$/g, "");
  if (dir !== "" && !isSafeRepoPath(dir)) throw new PkmsError("VALIDATION", "Folder path must be relative and use letters, digits, '.', '_', '-' or '/'");
  return dir;
}

function parseJsonText(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new PkmsError("VALIDATION", `${what} is not valid JSON`);
  }
}

function parseNotebookMeta(text: string): RepoNotebookMeta {
  const parsed = notebookSchema.safeParse(parseJsonText(text, "Repository notebook.json"));
  if (!parsed.success) {
    throw new PkmsError("VALIDATION", `Repository notebook.json is invalid: ${parsed.error.issues[0]?.message ?? "bad shape"}`);
  }
  const version = parsed.data.schemaVersion;
  if (version !== 1 && version !== NOTEBOOK_SCHEMA_VERSION) {
    throw new PkmsError("VALIDATION", `Unsupported notebook.json schemaVersion ${version}`);
  }
  // Schema 1 predates the asset manifest, so it reads as an empty manifest.
  return { ...parsed.data, assets: parsed.data.assets ?? [] };
}

/**
 * Validates the item tree (unique ids, chapter-only parents, no cycles, safe page paths) and returns
 * the items in a deterministic order: per parent, chapters first, then by `order`, then by id.
 * Stored `order` values are kept when every sibling has a positive value; otherwise siblings are
 * renumbered 1..n by their sorted index.
 */
function orderedItems(items: RepoItemMeta[]): RepoItemMeta[] {
  const byId = new Map<string, RepoItemMeta>();
  for (const item of items) {
    if (byId.has(item.id)) throw new PkmsError("VALIDATION", `Duplicate item id ${item.id} in notebook.json`);
    byId.set(item.id, item);
  }
  for (const item of items) {
    if (item.kind === "page" && !isSafeRepoPath(item.path)) {
      throw new PkmsError("VALIDATION", `Unsafe page path for "${item.title}" in notebook.json`);
    }
    if (item.parentId === null) continue;
    const parent = byId.get(item.parentId);
    if (!parent || parent.kind !== "chapter") {
      throw new PkmsError("VALIDATION", `Item "${item.title}" has a parent that is not a chapter in notebook.json`);
    }
    const seen = new Set<string>([item.id]);
    let cursor: RepoItemMeta | undefined = parent;
    while (cursor && cursor.parentId !== null) {
      if (seen.has(cursor.id)) throw new PkmsError("VALIDATION", "Cyclic chapter hierarchy in notebook.json");
      seen.add(cursor.id);
      cursor = byId.get(cursor.parentId);
    }
  }

  const groups = new Map<string | null, RepoItemMeta[]>();
  for (const item of items) {
    const key = item.parentId;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const out: RepoItemMeta[] = [];
  for (const siblings of groups.values()) {
    const sorted = [...siblings].sort(
      (a, b) =>
        (a.kind === b.kind ? 0 : a.kind === "chapter" ? -1 : 1) || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const keepOrders = sorted.every((s) => s.order > 0);
    sorted.forEach((s, index) => out.push(keepOrders ? s : { ...s, order: index + 1 }));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Remote reads                                                        */
/* ------------------------------------------------------------------ */

/** Reads a repository file; a missing file becomes a VALIDATION error with the given message. */
async function readRepoFile(
  transport: GitHubTransport,
  token: string,
  ref: RepoRef,
  path: string,
  missing: string,
): Promise<{ sha: string; contentBase64: string }> {
  try {
    return await transport.getFile(token, ref, path);
  } catch (err) {
    if (isPkmsError(err) && err.code === "NOT_FOUND") throw new PkmsError("VALIDATION", missing);
    throw err;
  }
}

interface StagedAsset {
  oldId: string;
  newId: string;
  path: string;
  name: string;
  mime: string;
  hash: string;
  bytes: Uint8Array;
}

/** Downloads and verifies every manifest asset before anything is written locally. */
async function stageAssets(
  transport: GitHubTransport,
  token: string,
  ref: RepoRef,
  dir: string,
  meta: RepoNotebookMeta,
): Promise<StagedAsset[]> {
  const staged: StagedAsset[] = [];
  for (const entry of meta.assets ?? []) {
    if (!entry.path.startsWith("assets/") || !isSafeRepoPath(entry.path)) {
      throw new PkmsError("VALIDATION", "Remote asset manifest contains an unsafe path");
    }
    const file = await readRepoFile(transport, token, ref, repoPathOf(dir, entry.path), `Remote asset ${entry.path} is missing`);
    const bytes = base64ToBytes(file.contentBase64);
    const name = entry.path.slice(entry.path.lastIndexOf("/") + 1);
    const validated = validateAsset({ name, declaredMime: "", bytes });
    if ((await sha256Hex(bytes)) !== entry.hash) {
      throw new PkmsError("VALIDATION", `Remote asset ${entry.path} does not match its manifest hash`);
    }
    staged.push({ oldId: entry.assetId, newId: newId(), path: entry.path, name, mime: validated.mime, hash: entry.hash, bytes });
  }
  return staged;
}

interface StagedPage {
  meta: RepoItemMeta;
  title: string;
  tags: string[];
  doc: DocNode;
  plainText: string;
  wordCount: number;
  contentHash: string;
}

/** Reads and validates a page JSON file, remapping asset ids to the new local ids. */
/**
 * A document may reference an asset that the manifest does not list (schema 1 repositories have
 * no manifest). Clear those ids so they render as unresolved placeholders instead of silently
 * pointing at an unrelated local asset with the same id.
 */
function clearUnknownAssetRefs(doc: DocNode, known: Set<string>): DocNode {
  const walk = (node: DocNode): DocNode => {
    const attrs = node.attrs ? { ...node.attrs } : undefined;
    if (attrs && typeof attrs.assetId === "string" && attrs.assetId.length > 0 && !known.has(attrs.assetId)) {
      attrs.assetId = "";
    }
    return {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(node.content ? { content: node.content.map(walk) } : {}),
    };
  };
  return walk(doc);
}

async function stagePage(
  transport: GitHubTransport,
  token: string,
  ref: RepoRef,
  dir: string,
  meta: RepoItemMeta,
  assetIds: Map<string, string>,
): Promise<StagedPage> {
  const rel = `${meta.path}.json`;
  const file = await readRepoFile(transport, token, ref, repoPathOf(dir, rel), `Repository page file ${rel} is missing`);
  const parsed = pageSchema.safeParse(parseJsonText(base64ToText(file.contentBase64), `Repository page file ${rel}`));
  if (!parsed.success) throw new PkmsError("VALIDATION", `Repository page file ${rel} is invalid`);
  if (parsed.data.schemaVersion !== REPO_SCHEMA_VERSION) {
    throw new PkmsError("VALIDATION", `Unsupported page schemaVersion ${parsed.data.schemaVersion}`);
  }
  if (parsed.data.id !== meta.id) throw new PkmsError("VALIDATION", `Repository page file ${rel} does not match notebook.json`);
  const doc = clearUnknownAssetRefs(remapAssetIds(validateDoc(parsed.data.doc), assetIds), new Set(assetIds.values()));
  const plainText = plainTextFromDoc(doc);
  return {
    meta,
    title: (parsed.data.title.trim() ? parsed.data.title : meta.title).slice(0, MAX_TITLE_LENGTH),
    tags: normalizeTags(parsed.data.tags),
    doc,
    plainText,
    wordCount: countWords(plainText),
    contentHash: await contentHashOf(doc),
  };
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

export async function importNotebookFromRepo(input: ImportRepoInput): Promise<ImportRepoResult> {
  const { db, transport, token } = input;
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  const branch = input.branch.trim();
  if (!owner || !repo || !branch) throw new PkmsError("VALIDATION", "Repository owner, name and branch are required");
  const dir = normalizeDir(input.path);
  const ref: RepoRef = { owner, repo, branch };
  const now = (input.now ?? Date.now)();

  // Read + verify phase: nothing is written until every remote file is valid.
  let notebookFile: { sha: string; contentBase64: string } | null;
  try {
    notebookFile = await transport.getFile(token, ref, repoPathOf(dir, NOTEBOOK_FILE));
  } catch (err) {
    if (!isPkmsError(err) || err.code !== "NOT_FOUND") throw err;
    notebookFile = null;
  }
  if (!notebookFile) return importMarkdownOnly(input, ref, dir, now);
  const meta = parseNotebookMeta(base64ToText(notebookFile.contentBase64));
  const items = orderedItems(meta.items);

  const assets = await stageAssets(transport, token, ref, dir, meta);
  const assetIds = new Map(assets.map((a) => [a.oldId, a.newId]));
  const assetByPath = new Map(assets.map((a) => [a.path, a.newId]));

  const itemIds = new Map(items.map((m) => [m.id, newId()]));
  const pages: StagedPage[] = [];
  for (const m of items) {
    if (m.kind === "page") pages.push(await stagePage(transport, token, ref, dir, m, assetIds));
  }
  const pageByMetaId = new Map(pages.map((p) => [p.meta.id, p]));

  const logo: Logo = importedLogo(meta.logo, assetByPath);
  const coverAssetId = meta.cover ? (assetByPath.get(meta.cover) ?? null) : null;
  const notebookId = newId();

  // Write phase: one transaction for notebook, assets, items, docs and search rows.
  await db.transaction(
    "rw",
    [db.notebooks, db.items, db.docs, db.assets, db.search, db.outbox, db.conflicts, db.syncState, db.templates, db.settings],
    async () => {
      const all = await db.notebooks.toArray();
      const notebook: Notebook = {
        id: notebookId,
        title: meta.title.trim() ? meta.title.slice(0, MAX_TITLE_LENGTH) : UNTITLED,
        description: meta.description,
        category: meta.category,
        color: /^#[0-9a-fA-F]{6}$/.test(meta.color) ? meta.color : DEFAULT_COLOR,
        coverAssetId,
        logo,
        tags: normalizeTags(meta.tags),
        favorite: false,
        archivedAt: null,
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
        order: all.reduce((max, n) => Math.max(max, n.order), 0) + 1,
        sync: null,
      };
      await db.notebooks.put(notebook);

      for (const asset of assets) {
        const row: Asset = {
          id: asset.newId,
          notebookId,
          name: asset.name,
          mime: asset.mime,
          size: asset.bytes.byteLength,
          hash: asset.hash,
          data: asset.bytes.slice().buffer as ArrayBuffer,
          createdAt: now,
        };
        await db.assets.put(row);
      }

      for (const m of items) {
        const item: Item = {
          id: itemIds.get(m.id) as string,
          notebookId,
          parentId: m.parentId ? (itemIds.get(m.parentId) ?? null) : null,
          kind: m.kind,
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
        if (m.kind === "chapter") {
          await db.items.put(item);
          continue;
        }
        const staged = pageByMetaId.get(m.id) as StagedPage;
        const page: Item = { ...item, title: staged.title, tags: staged.tags };
        await db.items.put(page);
        const record: PageDocRecord = {
          itemId: page.id,
          doc: staged.doc,
          plainText: staged.plainText,
          wordCount: staged.wordCount,
          contentHash: staged.contentHash,
          revision: 1,
          updatedAt: now,
        };
        await db.docs.put(record);
        await replaceSearchRows(db, page.id, notebookId, page.title, page.tags, staged.plainText);
      }
    },
  );

  return {
    notebookId,
    pages: pages.length,
    chapters: items.filter((m) => m.kind === "chapter").length,
    assets: assets.length,
  };
}

/* ------------------------------------------------------------------ */
/* Markdown-only repositories (no notebook.json)                       */
/* ------------------------------------------------------------------ */

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const MARKDOWN_NAME = /\.(md|markdown)$/i;
const IMAGE_NAME = /\.(png|jpe?g|webp|gif)$/i;

export function isMarkdownFileName(name: string): boolean {
  return MARKDOWN_NAME.test(name);
}

export function isImageFileName(name: string): boolean {
  return IMAGE_NAME.test(name);
}

/** Final path segment of a relative path. */
export function baseNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Folder of a relative path, or null for a top-level entry. */
export function parentDirOf(path: string): string | null {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? null : path.slice(0, slash);
}

/** Lexically resolves a relative path; null when it escapes the root. */
function normalizeRel(path: string): string | null {
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(segment);
    }
  }
  return out.join("/");
}

/**
 * Resolves a Markdown image reference to an imported asset id. Relative references are resolved from
 * the Markdown file's folder; a bare file name falls back to the first image with that name.
 * `byRel` maps root-relative image paths to asset ids, `byName` maps file names to asset ids.
 */
export function resolveImageReference(
  mdRel: string,
  src: string,
  byRel: ReadonlyMap<string, string>,
  byName: ReadonlyMap<string, string>,
): string | undefined {
  let target = src.trim();
  try {
    target = decodeURIComponent(target);
  } catch {
    // Keep the raw reference when it is not valid percent-encoding.
  }
  if (!target || target.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const folder = parentDirOf(mdRel);
  const resolved = normalizeRel(folder ? `${folder}/${target}` : target);
  if (resolved !== null) {
    const hit = byRel.get(resolved);
    if (hit) return hit;
  }
  return target.includes("/") ? undefined : byName.get(target);
}

interface StagedImage {
  rel: string;
  id: string;
  name: string;
  mime: string;
  hash: string;
  bytes: Uint8Array;
}

interface StagedMarkdownPage {
  rel: string;
  title: string;
  doc: DocNode;
  plainText: string;
  contentHash: string;
  lossy: string[];
}

/**
 * Imports a repository that has no notebook.json: every folder under `dir` becomes a chapter, every
 * Markdown file a page titled from its file name, and images are stored as assets. Everything is read
 * and converted before the single write transaction; no outbox rows are created.
 */
async function importMarkdownOnly(
  input: ImportRepoInput,
  ref: RepoRef,
  dir: string,
  now: number,
): Promise<ImportRepoResult> {
  const { db, transport, token } = input;
  const tree = await transport.getTree(token, ref, dir);
  const visible = tree.entries
    .map((entry) => ({ path: entry.path, rel: dir ? entry.path.slice(dir.length + 1) : entry.path }))
    .filter((entry) => entry.rel.split("/").every((segment) => !segment.startsWith(".")))
    .sort((a, b) => collator.compare(a.rel, b.rel));
  const markdownFiles = visible.filter((entry) => isMarkdownFileName(entry.rel));
  if (markdownFiles.length === 0) {
    throw new PkmsError("VALIDATION", "Repository has no notebook.json or Markdown files");
  }

  const lossy: string[] = [];
  const images: StagedImage[] = [];
  for (const entry of visible.filter((e) => isImageFileName(e.rel))) {
    const file = await transport.getFile(token, ref, entry.path);
    const bytes = base64ToBytes(file.contentBase64);
    const name = baseNameOf(entry.rel);
    try {
      const validated = validateAsset({ name, declaredMime: "", bytes });
      images.push({ rel: entry.rel, id: newId(), name, mime: validated.mime, hash: await sha256Hex(bytes), bytes });
    } catch (err) {
      lossy.push(`${entry.rel}: image was not imported (${err instanceof Error ? err.message : "invalid file"})`);
    }
  }
  const byRel = new Map(images.map((img) => [img.rel, img.id] as const));
  const byName = new Map<string, string>();
  for (const img of images) if (!byName.has(img.name)) byName.set(img.name, img.id);

  const pages: StagedMarkdownPage[] = [];
  for (const entry of markdownFiles) {
    const file = await transport.getFile(token, ref, entry.path);
    const { doc, lossy: notes } = markdownToDoc(base64ToText(file.contentBase64), {
      resolveImage: (src) => resolveImageReference(entry.rel, src, byRel, byName),
    });
    const plainText = plainTextFromDoc(doc);
    pages.push({
      rel: entry.rel,
      title: baseNameOf(entry.rel).replace(MARKDOWN_NAME, "").trim().slice(0, MAX_TITLE_LENGTH) || "Untitled",
      doc,
      plainText,
      contentHash: await contentHashOf(doc),
      lossy: notes.map((note) => `${entry.rel}: ${note}`),
    });
  }
  for (const page of pages) lossy.push(...page.lossy);

  // Folder chapters for every directory that holds (or leads to) a page, created parents first.
  const folders = new Set<string>();
  for (const page of pages) {
    const parts = page.rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  const sortedFolders = [...folders].sort((a, b) => a.split("/").length - b.split("/").length || collator.compare(a, b));
  const folderIds = new Map([...folders].map((folder) => [folder, newId()] as const));

  // Chapters first, then pages, numbered 1..n per parent (the same convention as the JSON import).
  const nextOrder = new Map<string | null, number>();
  const orderFor = (parent: string | null): number => {
    const value = (nextOrder.get(parent) ?? 0) + 1;
    nextOrder.set(parent, value);
    return value;
  };
  const notebookId = newId();
  const chapterRows = sortedFolders.map((folder) => {
    const parent = parentDirOf(folder);
    return {
      id: folderIds.get(folder) as string,
      parentId: parent === null ? null : (folderIds.get(parent) as string),
      title: baseNameOf(folder).slice(0, MAX_TITLE_LENGTH),
      order: orderFor(parent),
    };
  });
  const pageRows = [...pages]
    .sort((a, b) => collator.compare(a.rel, b.rel))
    .map((page) => {
      const parent = parentDirOf(page.rel);
      return {
        id: newId(),
        parentId: parent === null ? null : (folderIds.get(parent) as string),
        page,
        order: orderFor(parent),
      };
    });

  await db.transaction(
    "rw",
    [db.notebooks, db.items, db.docs, db.assets, db.search, db.outbox, db.conflicts, db.syncState, db.templates, db.settings],
    async () => {
      const all = await db.notebooks.toArray();
      await db.notebooks.put({
        id: notebookId,
        title: (dir ? baseNameOf(dir) : input.repo).slice(0, MAX_TITLE_LENGTH) || UNTITLED,
        description: "",
        category: null,
        color: DEFAULT_COLOR,
        coverAssetId: null,
        logo: { type: "icon", name: "book-open" },
        tags: [],
        favorite: false,
        archivedAt: null,
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
        order: all.reduce((max, n) => Math.max(max, n.order), 0) + 1,
        sync: null,
      });

      for (const img of images) {
        await db.assets.put({
          id: img.id,
          notebookId,
          name: img.name,
          mime: img.mime,
          size: img.bytes.byteLength,
          hash: img.hash,
          data: img.bytes.slice().buffer as ArrayBuffer,
          createdAt: now,
        });
      }

      const base = { notebookId, icon: null, tags: [], favorite: false, archivedAt: null, trashedAt: null, trashedFrom: null, createdAt: now, updatedAt: now };
      for (const row of chapterRows) {
        await db.items.put({ ...base, id: row.id, parentId: row.parentId, kind: "chapter", title: row.title, order: row.order });
      }
      for (const row of pageRows) {
        const title = row.page.title;
        await db.items.put({ ...base, id: row.id, parentId: row.parentId, kind: "page", title, order: row.order });
        await db.docs.put({
          itemId: row.id,
          doc: row.page.doc,
          plainText: row.page.plainText,
          wordCount: countWords(row.page.plainText),
          contentHash: row.page.contentHash,
          revision: 1,
          updatedAt: now,
        });
        await replaceSearchRows(db, row.id, notebookId, title, [], row.page.plainText);
      }
    },
  );

  return { notebookId, pages: pages.length, chapters: folders.size, assets: images.length, lossy };
}

function importedLogo(raw: Record<string, unknown>, assetByPath: Map<string, string>): Logo {
  if (raw.type === "image" && typeof raw.path === "string") {
    const assetId = assetByPath.get(raw.path);
    if (assetId) return { type: "image", assetId };
  } else {
    const parsed = logoSchema.safeParse(raw);
    if (parsed.success && parsed.data.type !== "image") return parsed.data;
  }
  return { type: "icon", name: "book-open" };
}
