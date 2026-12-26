import { renderMarkdown } from "./markdown";
import { sortByOrder } from "./order";
import { chapterPrefix, slugify } from "./text";
import type { Asset, DocNode, Item, Notebook, PageDocRecord } from "./types";

/** Page and README files stay at schema 1; notebook.json moved to 2 (asset manifest). */
export const REPO_SCHEMA_VERSION = 1;
export const NOTEBOOK_SCHEMA_VERSION = 2;

/** One asset referenced by a page, the logo or the cover; `path` is notebook-relative. */
export interface RepoAssetEntry {
  assetId: string;
  path: string;
  hash: string;
}

export interface RepoNotebookMeta {
  schemaVersion: number;
  id: string;
  title: string;
  description: string;
  category: string | null;
  color: string;
  logo: Record<string, unknown>;
  cover?: string;
  tags: string[];
  items: RepoItemMeta[];
  /** Schema 2+: every asset the notebook references, sorted by path. Absent in schema 1. */
  assets?: RepoAssetEntry[];
}

export interface RepoItemMeta {
  id: string;
  kind: "chapter" | "page";
  parentId: string | null;
  title: string;
  order: number;
  icon?: string | null;
  tags: string[];
  favorite: boolean;
  archived: boolean;
  path: string;
  hash?: string;
}

export interface RepoPageFile {
  schemaVersion: number;
  id: string;
  title: string;
  tags: string[];
  hash: string;
  doc: DocNode;
}

export interface AssetLike {
  id: string;
  name: string;
  hash: string;
  mime: string;
}

export interface NotebookFiles {
  /** Text files (JSON, Markdown, README) keyed by repo-relative path. */
  files: { path: string; text: string }[];
  /** Binary assets with repo-relative path. */
  assets: { assetId: string; path: string }[];
  lossy: string[];
  /** itemId → page json path (without .json) for pages included. */
  pagePaths: Record<string, string>;
  meta: RepoNotebookMeta;
}

export interface BuildNotebookFilesInput {
  notebook: Notebook;
  items: Item[];
  docs: (itemId: string) => PageDocRecord | undefined;
  assets: (assetId: string) => AssetLike | undefined;
}

export function assetRepoPath(asset: AssetLike): string {
  const slash = asset.name.lastIndexOf(".");
  const base = slash > 0 ? asset.name.slice(0, slash) : asset.name;
  const ext = slash > 0 ? asset.name.slice(slash + 1).toLowerCase() : "bin";
  return `assets/${slugify(base, "asset")}-${asset.hash.slice(0, 8)}.${ext.replace(/[^a-z0-9]/g, "") || "bin"}`;
}

/**
 * Deterministic repository layout for a notebook (see docs/data-model.md §2):
 *   notebook.json, README.md, chapters/NN-slug/<page>.json|md, pages/<page>.json, assets/<name>-<hash>.<ext>
 */
export function buildNotebookFiles(input: BuildNotebookFilesInput): NotebookFiles {
  const { notebook, items, docs, assets } = input;
  const files: { path: string; text: string }[] = [];
  const assetPaths = new Map<string, string>();
  const assetHashes = new Map<string, string>();
  const lossy = new Set<string>();
  const pagePaths: Record<string, string> = {};
  const metaItems: RepoItemMeta[] = [];

  const live = items.filter((it) => it.notebookId === notebook.id && it.trashedAt === null);
  const childrenOf = (parentId: string | null): Item[] =>
    sortByOrder(live.filter((it) => (it.parentId ?? null) === parentId));

  // Pass 1: assign every live page its deterministic path (same traversal order as pass 2),
  // so wiki links can resolve to pages that come later in the export.
  const usedPagePaths = new Set<string>();
  const assignPagePath = (page: Item, dir: string): void => {
    const base = `${dir}/${slugify(page.title, "page")}`;
    let path = base;
    let n = 2;
    while (usedPagePaths.has(path)) {
      path = `${base}-${n}`;
      n += 1;
    }
    usedPagePaths.add(path);
    pagePaths[page.id] = path;
  };
  const planChapter = (chapter: Item, dir: string): void => {
    const kids = childrenOf(chapter.id);
    const subChapters = kids.filter((k) => k.kind === "chapter");
    const pages = kids.filter((k) => k.kind === "page");
    subChapters.forEach((sub, i) => planChapter(sub, `${dir}/${chapterPrefix(i)}-${slugify(sub.title, "chapter")}`));
    for (const page of pages) assignPagePath(page, dir);
  };
  const rootChapterItems = childrenOf(null).filter((it) => it.kind === "chapter");
  rootChapterItems.forEach((chapter, i) => planChapter(chapter, `chapters/${chapterPrefix(i)}-${slugify(chapter.title, "chapter")}`));
  for (const page of childrenOf(null).filter((it) => it.kind === "page")) assignPagePath(page, "pages");

  const resolveWikiLink = (targetItemId: string | null, _label: string): string | undefined => {
    const path = targetItemId ? pagePaths[targetItemId] : undefined;
    return path ? `${path}.md` : undefined;
  };

  const assetResolver = (assetId: string): string | undefined => {
    const existing = assetPaths.get(assetId);
    if (existing) return existing;
    const asset = assets(assetId);
    if (!asset) return undefined;
    const path = assetRepoPath(asset);
    assetPaths.set(assetId, path);
    assetHashes.set(assetId, asset.hash);
    return path;
  };

  // Pass 2: build files; paths were fixed in pass 1.
  const processPage = (page: Item, dir: string): void => {
    const path = pagePaths[page.id] as string;

    const record = docs(page.id);
    const doc: DocNode = record?.doc ?? { type: "doc", content: [] };
    const hash = record?.contentHash ?? "";
    const pageFile: RepoPageFile = {
      schemaVersion: REPO_SCHEMA_VERSION,
      id: page.id,
      title: page.title,
      tags: page.tags,
      hash,
      doc,
    };
    files.push({ path: `${path}.json`, text: `${JSON.stringify(pageFile, null, 2)}\n` });

    // Deterministic asset order: walk the doc and sort discovered ids.
    const discovered: string[] = [];
    const walk = (node: DocNode): void => {
      const aid = node.attrs?.assetId;
      if (typeof aid === "string" && !discovered.includes(aid)) discovered.push(aid);
      for (const child of node.content ?? []) walk(child);
    };
    walk(doc);
    discovered.sort();
    for (const aid of discovered) assetResolver(aid);

    const md = renderMarkdown(doc, { resolveAsset: assetResolver, resolveWikiLink });
    for (const note of md.lossy) lossy.add(note);
    files.push({ path: `${path}.md`, text: md.markdown });

    metaItems.push({
      id: page.id,
      kind: "page",
      parentId: page.parentId,
      title: page.title,
      order: page.order,
      icon: page.icon,
      tags: page.tags,
      favorite: page.favorite,
      archived: page.archivedAt !== null,
      path,
      hash,
    });
  };

  const processChapter = (chapter: Item, dir: string): void => {
    metaItems.push({
      id: chapter.id,
      kind: "chapter",
      parentId: chapter.parentId,
      title: chapter.title,
      order: chapter.order,
      icon: chapter.icon,
      tags: chapter.tags,
      favorite: chapter.favorite,
      archived: chapter.archivedAt !== null,
      path: dir,
    });
    const kids = childrenOf(chapter.id);
    const subChapters = kids.filter((k) => k.kind === "chapter");
    const pages = kids.filter((k) => k.kind === "page");
    subChapters.forEach((sub, i) => {
      processChapter(sub, `${dir}/${chapterPrefix(i)}-${slugify(sub.title, "chapter")}`);
    });
    for (const page of pages) processPage(page, dir);
  };

  const rootChapters = childrenOf(null).filter((it) => it.kind === "chapter");
  const rootPages = childrenOf(null).filter((it) => it.kind === "page");
  rootChapters.forEach((chapter, i) => {
    processChapter(chapter, `chapters/${chapterPrefix(i)}-${slugify(chapter.title, "chapter")}`);
  });
  for (const page of rootPages) processPage(page, "pages");

  // Notebook metadata + logo / cover assets
  let logoMeta: Record<string, unknown> = notebook.logo as unknown as Record<string, unknown>;
  if (notebook.logo.type === "image") {
    const path = assetResolver(notebook.logo.assetId) ?? `assets/logo-${notebook.logo.assetId}`;
    logoMeta = { type: "image", path };
  }
  let coverPath: string | undefined;
  if (notebook.coverAssetId) coverPath = assetResolver(notebook.coverAssetId);

  const assetManifest: RepoAssetEntry[] = [...assetPaths.entries()]
    .map(([assetId, path]) => ({ assetId, path, hash: assetHashes.get(assetId) ?? "" }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const meta: RepoNotebookMeta = {
    schemaVersion: NOTEBOOK_SCHEMA_VERSION,
    id: notebook.id,
    title: notebook.title,
    description: notebook.description,
    category: notebook.category,
    color: notebook.color,
    logo: logoMeta,
    ...(coverPath ? { cover: coverPath } : {}),
    tags: notebook.tags,
    items: metaItems,
    assets: assetManifest,
  };
  files.push({ path: "notebook.json", text: `${JSON.stringify(meta, null, 2)}\n` });
  files.push({ path: "README.md", text: renderReadme(notebook, metaItems) });

  return {
    files,
    assets: [...assetPaths.entries()].map(([assetId, path]) => ({ assetId, path })),
    lossy: [...lossy],
    pagePaths,
    meta,
  };
}

export function renderReadme(notebook: Notebook, metaItems: RepoItemMeta[]): string {
  const lines: string[] = [];
  lines.push(`# ${notebook.title}`);
  lines.push("");
  if (notebook.description) {
    lines.push(notebook.description);
    lines.push("");
  }
  const meta = [
    notebook.category ? `**Category:** ${notebook.category}` : null,
    notebook.tags.length > 0 ? `**Tags:** ${notebook.tags.map((t) => `#${t}`).join(" ")}` : null,
  ].filter(Boolean);
  if (meta.length > 0) {
    lines.push(meta.join(" · "));
    lines.push("");
  }
  lines.push("## Contents");
  lines.push("");
  const byParent = new Map<string | null, RepoItemMeta[]>();
  for (const it of metaItems) {
    const key = it.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(it);
    byParent.set(key, arr);
  }
  const walk = (parentId: string | null, depth: number): void => {
    const children = (byParent.get(parentId) ?? []).sort((a, b) => a.order - b.order);
    for (const child of children) {
      const indent = "  ".repeat(depth);
      const link = child.kind === "page" ? `[${child.title}](${child.path}.md)` : `**${child.title}**`;
      lines.push(`${indent}- ${link}`);
      walk(child.id, depth + 1);
    }
  };
  walk(null, 0);
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("_Canonical content lives in the JSON files next to each Markdown file._");
  lines.push("");
  return lines.join("\n");
}

export type { Asset };
