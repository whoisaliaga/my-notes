import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetRepository } from "@/data/assets";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository, remapAssetIds } from "@/data/repository";
import { searchItems } from "@/data/searchIndex";
import { PkmsError } from "@/domain/errors";
import type { DocNode } from "@/domain/types";
import { InMemoryGitHubTransport } from "./memoryTransport";
import { importNotebookFromRepo, type ImportRepoInput } from "./importRepo";
import { syncNotebook } from "./syncEngine";

const TOKEN = "gh-test-token";
const OWNER = "octocat";
const REPO = "notes";
const DIR = "linux";
const NOW = Date.UTC(2024, 4, 1, 12, 0);

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;
let dbName: string;
const extraDbs: PkmsDatabase[] = [];

beforeEach(async () => {
  dbName = `pkms-import-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  db = createDatabase(dbName);
  repo = new PkmsRepository(db);
  transport = new InMemoryGitHubTransport();
  transport.authorize(TOKEN);
  await transport.seedRepo({ owner: OWNER, repo: REPO, private: true });
});

afterEach(async () => {
  for (const extra of extraDbs.splice(0)) {
    extra.close();
    await Dexie.delete(extra.name);
  }
  db.close();
  await Dexie.delete(dbName);
});

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function pngBlob(): Blob {
  const header = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  return new Blob([header], { type: "image/png" });
}

function freshDb(): PkmsDatabase {
  const created = createDatabase(`pkms-import-fresh-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  extraDbs.push(created);
  return created;
}

function importInput(target: PkmsDatabase, overrides: Partial<ImportRepoInput> = {}): ImportRepoInput {
  return { db: target, transport, token: TOKEN, owner: OWNER, repo: REPO, branch: "main", path: DIR, now: () => NOW, ...overrides };
}

/** Local tree as comparable values (ids are regenerated on import, so they are excluded). */
async function treeOf(target: PkmsDatabase, notebookId: string) {
  const items = await target.items.where("notebookId").equals(notebookId).toArray();
  const byId = new Map(items.map((i) => [i.id, i]));
  return items
    .map((i) => ({
      kind: i.kind,
      title: i.title,
      parent: i.parentId ? (byId.get(i.parentId)?.title ?? null) : null,
      order: i.order,
      tags: i.tags,
      favorite: i.favorite,
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
}

/** Page docs keyed by title. */
async function docsByTitle(target: PkmsDatabase, notebookId: string): Promise<Record<string, DocNode>> {
  const pages = (await target.items.where("notebookId").equals(notebookId).toArray()).filter((i) => i.kind === "page");
  const out: Record<string, DocNode> = {};
  for (const page of pages) {
    const record = await target.docs.get(page.id);
    if (!record) throw new Error(`missing doc for ${page.title}`);
    out[page.title] = record.doc;
  }
  return out;
}

async function countsOf(target: PkmsDatabase) {
  return {
    notebooks: await target.notebooks.count(),
    items: await target.items.count(),
    docs: await target.docs.count(),
    assets: await target.assets.count(),
    search: await target.search.count(),
  };
}

/* hand-written repository fixtures (schema 1 layout, no asset manifest) */

const CHAPTER_PATH = "chapters/01-intro";
const PAGE_PATH = `${CHAPTER_PATH}/welcome`;

function notebookJson(overrides: Record<string, unknown> = {}): string {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      id: "remote-nb",
      title: "Remote Book",
      description: "",
      category: null,
      color: "#2563eb",
      logo: { type: "icon", name: "book-open" },
      tags: [],
      items: [
        { id: "ch-1", kind: "chapter", parentId: null, title: "Intro", order: 1, icon: null, tags: [], favorite: false, archived: false, path: CHAPTER_PATH },
        { id: "pg-1", kind: "page", parentId: "ch-1", title: "Welcome", order: 1, icon: null, tags: [], favorite: false, archived: false, path: PAGE_PATH },
      ],
      ...overrides,
    },
    null,
    2,
  )}\n`;
}

function pageJson(text: string): string {
  return `${JSON.stringify({ schemaVersion: 1, id: "pg-1", title: "Welcome", tags: [], hash: "", doc: { type: "doc", content: [para(text)] } }, null, 2)}\n`;
}

async function seedV1Fixture(): Promise<void> {
  await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/notebook.json`, content: notebookJson(), message: "fixture" });
  await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/${PAGE_PATH}.json`, content: pageJson("hello fixture"), message: "fixture" });
}

/* ------------------------------------------------------------------ */
/* round trip                                                          */
/* ------------------------------------------------------------------ */

describe("importNotebookFromRepo — round trip of a notebook produced by the app", () => {
  it("re-creates the tree, page docs (asset ids remapped), assets and search index in a fresh database", async () => {
    // Source notebook: chapter > subchapter > page(with image), root page
    const nb = await repo.createNotebook({ title: "Linux Fundamentals", tags: ["linux"] });
    await db.notebooks.put({
      ...nb,
      sync: { owner: OWNER, repo: REPO, branch: "main", path: DIR, publicPublishConfirmed: false, lastSyncedAt: null, lastCommitSha: null },
    });
    const intro = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Intro" });
    const deep = await repo.createItem({ notebookId: nb.id, parentId: intro.id, kind: "chapter", title: "Deep" });
    const asset = await new AssetRepository(db).putAsset({ notebookId: nb.id, file: pngBlob(), name: "filesystem.png" });
    const basics = await repo.createItem({ notebookId: nb.id, parentId: intro.id, kind: "page", title: "Basics" });
    await repo.saveDoc(basics.id, { type: "doc", content: [para("hola"), { type: "pkmsImage", attrs: { assetId: asset.id, alt: "diagram" } }] });
    const advanced = await repo.createItem({ notebookId: nb.id, parentId: deep.id, kind: "page", title: "Advanced" });
    await repo.saveDoc(advanced.id, { type: "doc", content: [para("zebra fact")] });
    const loose = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Loose" });
    await repo.saveDoc(loose.id, { type: "doc", content: [para("root page")] });

    await syncNotebook({ db, transport, token: TOKEN, notebookId: nb.id, now: () => NOW });
    const remoteManifest = JSON.parse(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`) ?? "{}");
    expect(remoteManifest.schemaVersion).toBe(2);
    expect(remoteManifest.assets).toHaveLength(1);

    const target = freshDb();
    const result = await importNotebookFromRepo(importInput(target));
    expect(result).toEqual({ notebookId: expect.any(String), pages: 3, chapters: 2, assets: 1 });
    expect(result.notebookId).not.toBe(nb.id);

    const imported = await target.notebooks.get(result.notebookId);
    expect(imported).toMatchObject({ title: "Linux Fundamentals", tags: ["linux"], sync: null, favorite: false, archivedAt: null, trashedAt: null });
    expect(await treeOf(target, result.notebookId)).toEqual(await treeOf(db, nb.id));

    const sourceAssets = await db.assets.where("notebookId").equals(nb.id).toArray();
    const importedAssets = await target.assets.where("notebookId").equals(result.notebookId).toArray();
    expect(sourceAssets).toHaveLength(1);
    expect(importedAssets).toHaveLength(1);
    const sourceAsset = sourceAssets[0]!;
    const importedAsset = importedAssets[0]!;
    expect(importedAsset.id).not.toBe(sourceAsset.id);
    // The repo layout names files <slug>-<hash8>.<ext>; the original file name is not in the manifest.
    expect(importedAsset.name).toMatch(/^filesystem-[0-9a-f]{8}\.png$/);
    expect(importedAsset).toMatchObject({ mime: "image/png", size: sourceAsset.size, hash: sourceAsset.hash });
    expect(new Uint8Array(importedAsset.data)).toEqual(new Uint8Array(sourceAsset.data));

    const sourceDocs = await docsByTitle(db, nb.id);
    const expectedDocs = Object.fromEntries(
      Object.entries(sourceDocs).map(([title, doc]) => [title, remapAssetIds(doc, new Map([[sourceAsset.id, importedAsset.id]]))]),
    );
    expect(await docsByTitle(target, result.notebookId)).toEqual(expectedDocs);

    const hits = await searchItems(target, "zebra");
    expect(hits.map((h) => h.title)).toEqual(["Advanced"]);

    expect(await target.outbox.count()).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* failures: nothing is created locally                                */
/* ------------------------------------------------------------------ */

describe("importNotebookFromRepo — failures", () => {
  it("rejects a repository with neither notebook.json nor Markdown files with a VALIDATION error", async () => {
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/diagram.png`, content: PNG_BYTES, message: "img" });
    const target = freshDb();

    const err = await importNotebookFromRepo(importInput(target)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PkmsError);
    expect(err).toMatchObject({ code: "VALIDATION", message: "Repository has no notebook.json or Markdown files" });
    expect(await countsOf(target)).toEqual({ notebooks: 0, items: 0, docs: 0, assets: 0, search: 0 });
  });

  it("rejects an empty folder with the same VALIDATION error", async () => {
    const target = freshDb();
    await expect(importNotebookFromRepo(importInput(target))).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Repository has no notebook.json or Markdown files",
    });
    expect(await countsOf(target)).toEqual({ notebooks: 0, items: 0, docs: 0, assets: 0, search: 0 });
  });

  it("rejects a remote asset whose bytes do not match the manifest hash and creates nothing locally", async () => {
    const nb = await repo.createNotebook({ title: "Linux Fundamentals" });
    await db.notebooks.put({
      ...nb,
      sync: { owner: OWNER, repo: REPO, branch: "main", path: DIR, publicPublishConfirmed: false, lastSyncedAt: null, lastCommitSha: null },
    });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "With image" });
    const asset = await new AssetRepository(db).putAsset({ notebookId: nb.id, file: pngBlob(), name: "filesystem.png" });
    await repo.saveDoc(page.id, { type: "doc", content: [{ type: "pkmsImage", attrs: { assetId: asset.id } }] });
    await syncNotebook({ db, transport, token: TOKEN, notebookId: nb.id, now: () => NOW });

    // Same file name (so the path stays in the manifest) but different bytes: hash mismatch.
    const assetPath = transport.listAllFiles(OWNER, REPO, "main").find((p) => p.startsWith(`${DIR}/assets/`));
    if (!assetPath) throw new Error("asset not pushed");
    await transport.seedFile({
      owner: OWNER,
      repo: REPO,
      path: assetPath,
      content: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]),
      message: "tamper",
    });

    const target = freshDb();
    const err = await importNotebookFromRepo(importInput(target)).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "VALIDATION" });
    expect((err as PkmsError).message).toContain("hash");
    expect(await countsOf(target)).toEqual({ notebooks: 0, items: 0, docs: 0, assets: 0, search: 0 });
  });

  it("rejects an unsupported notebook.json schemaVersion", async () => {
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/notebook.json`, content: notebookJson({ schemaVersion: 99 }), message: "fixture" });
    const target = freshDb();
    await expect(importNotebookFromRepo(importInput(target))).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Unsupported notebook.json schemaVersion 99",
    });
    expect(await countsOf(target)).toEqual({ notebooks: 0, items: 0, docs: 0, assets: 0, search: 0 });
  });

  it("rejects an unsafe folder path before reading the repository", async () => {
    const target = freshDb();
    await expect(importNotebookFromRepo(importInput(target, { path: "../escape" }))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(importNotebookFromRepo(importInput(target, { owner: " " }))).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

/* ------------------------------------------------------------------ */
/* schema 1 repositories                                               */
/* ------------------------------------------------------------------ */

describe("importNotebookFromRepo — schema 1 repositories", () => {
  it("imports a schemaVersion 1 notebook.json without an asset manifest (zero assets)", async () => {
    await seedV1Fixture();
    const target = freshDb();

    const result = await importNotebookFromRepo(importInput(target));

    expect(result).toEqual({ notebookId: expect.any(String), pages: 1, chapters: 1, assets: 0 });
    const imported = await target.notebooks.get(result.notebookId);
    expect(imported).toMatchObject({ title: "Remote Book", sync: null, logo: { type: "icon", name: "book-open" } });
    expect(await treeOf(target, result.notebookId)).toEqual([
      { kind: "chapter", title: "Intro", parent: null, order: 1, tags: [], favorite: false },
      { kind: "page", title: "Welcome", parent: "Intro", order: 1, tags: [], favorite: false },
    ]);
    expect(await docsByTitle(target, result.notebookId)).toEqual({
      Welcome: { type: "doc", content: [para("hello fixture")] },
    });
    expect(await target.outbox.count()).toBe(0);
  });

  it("clears asset references that the manifest does not provide instead of leaving dangling ids", async () => {
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/notebook.json`, content: notebookJson(), message: "fixture" });
    const docWithGhost = {
      schemaVersion: 1,
      id: "pg-1",
      title: "Welcome",
      tags: [],
      hash: "",
      doc: {
        type: "doc",
        content: [para("hello"), { type: "pkmsImage", attrs: { assetId: "ghost-asset", alt: "ghost" } }],
      },
    };
    await transport.seedFile({
      owner: OWNER,
      repo: REPO,
      path: `${DIR}/${PAGE_PATH}.json`,
      content: `${JSON.stringify(docWithGhost, null, 2)}\n`,
      message: "fixture",
    });
    const target = freshDb();

    const result = await importNotebookFromRepo(importInput(target));

    const docs = await docsByTitle(target, result.notebookId);
    const content = (docs.Welcome as { content?: { type?: string; attrs?: { assetId?: string } }[] })?.content ?? [];
    const image = content.find((n) => n.type === "pkmsImage");
    expect(image?.attrs?.assetId).toBe("");
  });
});

/* ------------------------------------------------------------------ */
/* Markdown-only repositories (no notebook.json)                       */
/* ------------------------------------------------------------------ */

describe("importNotebookFromRepo — Markdown-only repositories", () => {
  it("maps folders to chapters, Markdown files to pages and images to assets, without outbox rows", async () => {
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/root-note.md`, content: "# Root note\n\nAt the root.\n", message: "md" });
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/README.md`, content: "# Linux\n\nIntro\n", message: "md" });
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/raw.md`, content: "<div>x</div>\n", message: "md" });
    await transport.seedFile({
      owner: OWNER,
      repo: REPO,
      path: `${DIR}/01 Basics/commands.md`,
      content: "# Commands\n\nRun ls.\n\n![shot](diagram.png)\n",
      message: "md",
    });
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/01 Basics/diagram.png`, content: PNG_BYTES, message: "img" });
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/02 Advanced/deep/zebra.md`, content: "# Zebra\n\nzebra fact\n", message: "md" });
    await transport.seedFile({ owner: OWNER, repo: REPO, path: `${DIR}/.git/config`, content: "[core]\n", message: "git" });
    const target = freshDb();

    const result = await importNotebookFromRepo(importInput(target));

    expect(result).toEqual({
      notebookId: expect.any(String),
      pages: 5,
      chapters: 3,
      assets: 1,
      lossy: ["raw.md: Raw HTML is not imported"],
    });
    const imported = await target.notebooks.get(result.notebookId);
    expect(imported).toMatchObject({ title: DIR, sync: null, archivedAt: null, trashedAt: null });
    expect(await treeOf(target, result.notebookId)).toEqual([
      { kind: "chapter", title: "01 Basics", parent: null, order: 1, tags: [], favorite: false },
      { kind: "chapter", title: "02 Advanced", parent: null, order: 2, tags: [], favorite: false },
      { kind: "chapter", title: "deep", parent: "02 Advanced", order: 1, tags: [], favorite: false },
      { kind: "page", title: "commands", parent: "01 Basics", order: 1, tags: [], favorite: false },
      { kind: "page", title: "raw", parent: null, order: 3, tags: [], favorite: false },
      { kind: "page", title: "README", parent: null, order: 4, tags: [], favorite: false },
      { kind: "page", title: "root-note", parent: null, order: 5, tags: [], favorite: false },
      { kind: "page", title: "zebra", parent: "deep", order: 1, tags: [], favorite: false },
    ]);

    const importedAssets = await target.assets.where("notebookId").equals(result.notebookId).toArray();
    expect(importedAssets).toHaveLength(1);
    const asset = importedAssets[0]!;
    expect(asset).toMatchObject({ name: "diagram.png", mime: "image/png", size: PNG_BYTES.byteLength });
    expect(asset.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(new Uint8Array(asset.data)).toEqual(PNG_BYTES);

    const docs = await docsByTitle(target, result.notebookId);
    expect(docs.commands).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Commands" }] },
        para("Run ls."),
        expect.objectContaining({ type: "pkmsImage", attrs: expect.objectContaining({ assetId: asset.id }) }),
      ],
    });

    const hits = await searchItems(target, "zebra");
    expect(hits.map((h) => h.title)).toEqual(["zebra"]);

    expect(await target.outbox.count()).toBe(0);
  });
});
