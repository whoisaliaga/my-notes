import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PkmsError } from "@/domain/errors";
import { childrenOf } from "@/domain/tree";
import { AssetRepository } from "./assets";
import { createDatabase, type PkmsDatabase } from "./db";
import { PkmsRepository, EMPTY_DOC } from "./repository";

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngBlob(extra: number[] = [1, 2, 3]): Blob {
  return new Blob([PNG_HEADER, new Uint8Array(extra)], { type: "image/png" });
}

function pdfBlob(): Blob {
  return new Blob([new TextEncoder().encode("%PDF-1.7\nbody")], { type: "application/pdf" });
}

let db: PkmsDatabase;
let repo: PkmsRepository;
let assets: AssetRepository;
let dbName: string;

beforeEach(() => {
  dbName = `pkms-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  db = createDatabase(dbName);
  repo = new PkmsRepository(db);
  assets = new AssetRepository(db);
});

afterEach(async () => {
  await db.delete();
  db.close();
});

describe("notebooks", () => {
  it("creates a notebook with defaults and persists across reopening", async () => {
    const nb = await repo.createNotebook({ title: "Linux Fundamentals", tags: ["Linux", "linux", "Bash"], category: "OS" });
    expect(nb.id).toBeTruthy();
    expect(nb.color).toBe("#2563eb");
    expect(nb.logo).toEqual({ type: "icon", name: "book-open" });
    expect(nb.tags).toEqual(["Linux", "Bash"]);
    expect(nb.sync).toBeNull();

    db.close();
    const reopened = createDatabase(dbName);
    const repo2 = new PkmsRepository(reopened);
    const list = await repo2.listNotebooks();
    expect(list.map((n) => n.title)).toEqual(["Linux Fundamentals"]);
    reopened.close();
  });

  it("validates input: empty title and bad color are rejected", async () => {
    await expect(repo.createNotebook({ title: "   " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(repo.createNotebook({ title: "x", color: "red" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await repo.listNotebooks()).toHaveLength(0);
  });

  it("updates, archives, trashes, restores and purges with full cleanup", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const updated = await repo.updateNotebook(nb.id, { description: "desc", logo: { type: "emoji", value: "📘" } });
    expect(updated.description).toBe("desc");
    expect(updated.logo).toEqual({ type: "emoji", value: "📘" });

    const chapter = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "C" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: chapter.id, kind: "page", title: "P" });
    await assets.putAsset({ notebookId: nb.id, file: pngBlob(), name: "img.png" });

    await repo.trashNotebook(nb.id);
    expect(await repo.listNotebooks()).toHaveLength(0);
    expect(await repo.listNotebooks({ includeTrashed: true })).toHaveLength(1);
    await repo.restoreNotebook(nb.id);
    expect(await repo.listNotebooks()).toHaveLength(1);

    await repo.purgeNotebook(nb.id);
    expect(await db.notebooks.count()).toBe(0);
    expect(await db.items.count()).toBe(0);
    expect(await db.docs.count()).toBe(0);
    expect(await db.assets.count()).toBe(0);
    expect(await db.search.count()).toBe(0);
    expect(await db.items.get(page.id)).toBeUndefined();
  });

  it("duplicates a notebook deeply, remapping asset ids and dropping sync linkage", async () => {
    const nb = await repo.createNotebook({ title: "Orig" });
    await repo.setNotebookSync(nb.id, {
      owner: "o", repo: "r", branch: "main", path: "orig", publicPublishConfirmed: false, lastSyncedAt: null, lastCommitSha: null,
    });
    const chapter = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "C" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: chapter.id, kind: "page", title: "P" });
    const asset = await assets.putAsset({ notebookId: nb.id, file: pngBlob(), name: "img.png" });
    await repo.saveDoc(page.id, {
      type: "doc",
      content: [{ type: "image", attrs: { assetId: asset.id, alt: "a" } }],
    });

    const copy = await repo.duplicateNotebook(nb.id);
    expect(copy.title).toBe("Orig (copy)");
    expect(copy.sync).toBeNull();
    const copyItems = await repo.listItems(copy.id);
    expect(copyItems).toHaveLength(2);
    const copyPage = copyItems.find((i) => i.kind === "page");
    expect(copyPage).toBeDefined();
    expect(copyPage?.id).not.toBe(page.id);
    const copyDoc = await repo.getDoc(copyPage!.id);
    const copyAssetId = copyDoc?.doc.content?.[0]?.attrs?.assetId;
    expect(copyAssetId).toBeTruthy();
    expect(copyAssetId).not.toBe(asset.id);
    const copyAsset = await assets.getAsset(copyAssetId as string);
    expect(copyAsset?.notebookId).toBe(copy.id);
    // original untouched
    expect(await repo.listItems(nb.id)).toHaveLength(2);
  });
});

describe("items (chapters, subchapters, pages)", () => {
  it("creates chapters, nested chapters and pages with ascending order", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const c1 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch1" });
    const c2 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch2" });
    const sub = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "chapter", title: "Sub" });
    const p1 = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "P1" });
    expect(sub.order).toBeGreaterThan(0);
    expect(p1.order).toBeGreaterThan(sub.order);
    const kids = await repo.listItems(nb.id);
    expect(childrenOf(kids, nb.id, null).map((k) => k.id)).toEqual([c1.id, c2.id]);
    expect(childrenOf(kids, nb.id, c1.id).map((k) => k.id)).toEqual([sub.id, p1.id]);
    // a page gets an empty document
    const doc = await repo.getDoc(p1.id);
    expect(doc?.doc).toEqual(EMPTY_DOC);
    expect(doc?.revision).toBe(1);
  });

  it("rejects creating items under a page or under another notebook's item", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const nb2 = await repo.createNotebook({ title: "N2" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "C" });
    await expect(
      repo.createItem({ notebookId: nb.id, parentId: page.id, kind: "page", title: "X" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN_OPERATION" });
    await expect(
      repo.createItem({ notebookId: nb2.id, parentId: ch.id, kind: "page", title: "X" }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("reparents and reorders with fractional order, rejecting illegal moves", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const c1 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch1" });
    const c2 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch2" });
    const p1 = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "P1" });
    const p2 = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "P2" });

    // move p2 at index 0 of c1 → before p1
    await repo.moveItem(p2.id, { parentId: c1.id, index: 0 });
    let kids = (await repo.listItems(nb.id)).filter((i) => i.parentId === c1.id);
    expect(kids.map((k) => k.id)).toEqual([p2.id, p1.id]);
    expect(kids[0]!.order).toBeLessThan(kids[1]!.order);

    // move p2 into c2
    await repo.moveItem(p2.id, { parentId: c2.id, index: 0 });
    kids = await repo.listItems(nb.id);
    expect(kids.find((k) => k.id === p2.id)?.parentId).toBe(c2.id);

    // move to root (index 0)
    await repo.moveItem(p2.id, { parentId: null, index: 0 });
    const afterRootMove = await repo.listItems(nb.id);
    const roots = childrenOf(afterRootMove, nb.id, null);
    expect(roots[0]?.id).toBe(p2.id);

    // illegal: chapter into its own descendant / page as parent
    const pUnderC1 = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "P3" });
    await expect(repo.moveItem(c1.id, { parentId: pUnderC1.id, index: 0 })).rejects.toMatchObject({
      code: "FORBIDDEN_OPERATION",
    });
    await expect(repo.moveItem(c1.id, { parentId: c1.id, index: 0 })).rejects.toMatchObject({
      code: "FORBIDDEN_OPERATION",
    });
  });

  it("moves an item across notebooks with all descendants", async () => {
    const nb1 = await repo.createNotebook({ title: "A" });
    const nb2 = await repo.createNotebook({ title: "B" });
    const ch = await repo.createItem({ notebookId: nb1.id, kind: "chapter", title: "Ch" });
    const sub = await repo.createItem({ notebookId: nb1.id, parentId: ch.id, kind: "chapter", title: "Sub" });
    const page = await repo.createItem({ notebookId: nb1.id, parentId: sub.id, kind: "page", title: "Pg" });
    await repo.saveDoc(page.id, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "needle" }] }] });

    await repo.moveItem(ch.id, { notebookId: nb2.id, parentId: null, index: 0 });
    const moved = await repo.listItems(nb2.id);
    expect(moved.map((m) => m.id).sort()).toEqual([ch.id, sub.id, page.id].sort());
    // search index follows the notebook
    const hits = await repo.search("needle", { notebookId: nb2.id });
    expect(hits.map((h) => h.itemId)).toEqual([page.id]);
  });

  it("trash → restore returns the item to its original parent and order; purge removes subtree docs", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const c1 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch1" });
    const c2 = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch2" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "P" });
    const after = await repo.createItem({ notebookId: nb.id, parentId: c1.id, kind: "page", title: "After" });
    void after;

    const originalOrder = (await repo.getItem(page.id)).order;

    await repo.trashItem(page.id);
    expect(await repo.listItems(nb.id)).toHaveLength(3);
    expect(await repo.getItem(page.id)).toMatchObject({ trashedAt: expect.any(Number) });
    await expect(repo.saveDoc(page.id, EMPTY_DOC)).rejects.toMatchObject({ code: "FORBIDDEN_OPERATION" });

    await repo.restoreItem(page.id);
    const restored = await repo.getItem(page.id);
    expect(restored.trashedAt).toBeNull();
    expect(restored.parentId).toBe(c1.id);
    expect(restored.order).toBe(originalOrder);

    // trash a chapter trashes the subtree; purge deletes docs + search rows
    await repo.trashItem(c1.id);
    const c1Kids = (await repo.listItems(nb.id, { includeTrashed: true })).filter((i) => i.parentId === c1.id);
    expect(c1Kids.every((i) => i.trashedAt !== null)).toBe(true);
    await repo.purgeItem(c1.id);
    expect(await db.docs.get(page.id)).toBeUndefined();
    expect(await db.items.get(c1.id)).toBeUndefined();
    expect(await db.search.where("itemId").equals(page.id).count()).toBe(0);
    expect(await repo.listItems(nb.id)).toHaveLength(1); // only c2 remains
    void c2;
  });

  it("duplicates a chapter subtree with fresh ids and copied docs", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "P" });
    await repo.saveDoc(page.id, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hola" }] }] });

    const copy = await repo.duplicateItem(ch.id);
    expect(copy.title).toBe("Ch (copy)");
    const copyKids = (await repo.listItems(nb.id)).filter((i) => i.parentId === copy.id);
    expect(copyKids).toHaveLength(1);
    expect(copyKids[0]!.id).not.toBe(page.id);
    const copyDoc = await repo.getDoc(copyKids[0]!.id);
    expect(copyDoc?.plainText).toBe("hola");
  });

  it("sets favorites, archives and tags", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch" });
    const fav = await repo.setFavorite(ch.id, true);
    expect(fav.favorite).toBe(true);
    const archived = await repo.archiveItem(ch.id, true);
    expect(archived.archivedAt).not.toBeNull();
    expect(await repo.listItems(nb.id)).toHaveLength(0);
    expect(await repo.listItems(nb.id, { includeArchived: true })).toHaveLength(1);
    const tagged = await repo.updateItem(ch.id, { tags: ["Linux", "linux", "Kernel"] });
    expect(tagged.tags).toEqual(["Linux", "Kernel"]);
  });
});

describe("documents, autosave semantics and search", () => {
  it("saveDoc validates, bumps revision, reindexes and queues an outbox entry", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Apuntes" });
    const doc = {
      type: "doc" as const,
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Memoria virtual" }] },
        { type: "paragraph", content: [{ type: "text", text: "El algoritmo de reemplazo de páginas decide." }] },
      ],
    };
    const saved = await repo.saveDoc(page.id, doc);
    expect(saved.revision).toBe(2);
    expect(saved.wordCount).toBeGreaterThan(3);
    expect(saved.contentHash).toHaveLength(64);
    const again = await repo.saveDoc(page.id, doc);
    expect(again.revision).toBe(3);
    expect(again.contentHash).toBe(saved.contentHash);

    const outbox = await repo.listOutbox(nb.id);
    expect(outbox.filter((o) => o.op === "doc.update")).toHaveLength(2);

    await expect(repo.saveDoc(page.id, { type: "doc" as const, content: [{ type: "script" }] })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    // revision unchanged after rejected save
    expect((await repo.getDoc(page.id))?.revision).toBe(3);
  });

  it("searches by title, tag and content with ranking and filtering, offline", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const nb2 = await repo.createNotebook({ title: "Other" });
    const pTitle = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Kernel Linux" });
    await repo.updateItem(pTitle.id, { tags: ["sistemas"] });
    const pContent = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Apuntes" });
    await repo.saveDoc(pContent.id, {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "El kernel de Linux gestiona procesos." }] }],
    });
    const pOther = await repo.createItem({ notebookId: nb2.id, kind: "page", title: "Kernel Linux" });

    const hits = await repo.search("kernel");
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0]!.matchedIn).toContain("title"); // title match ranks above content
    expect(hits.findIndex((h) => h.itemId === pTitle.id)).toBeLessThan(
      hits.findIndex((h) => h.itemId === pContent.id),
    );
    const contentHit = hits.find((h) => h.itemId === pContent.id);
    expect(contentHit?.matchedIn).toContain("content");
    expect(contentHit?.snippet).toContain("kernel");

    expect((await repo.search("kernel", { notebookId: nb2.id })).map((h) => h.itemId)).toEqual([pOther.id]);
    expect((await repo.search("sistemas")).map((h) => h.itemId)).toEqual([pTitle.id]);
    expect(await repo.search("inexistente-xyz")).toEqual([]);
    // prefix search
    expect((await repo.search("kern")).some((h) => h.itemId === pTitle.id)).toBe(true);
    // trashed pages are excluded
    await repo.trashItem(pContent.id);
    expect((await repo.search("kernel")).some((h) => h.itemId === pContent.id)).toBe(false);
    // title rename reindexes
    await repo.updateItem(pTitle.id, { title: "Scheduler" });
    expect((await repo.search("kernel")).some((h) => h.itemId === pTitle.id)).toBe(false);
    expect((await repo.search("scheduler")).some((h) => h.itemId === pTitle.id)).toBe(true);
  });

  it("filters search by tag: (AND with text), notebook: and lists tags with counts", async () => {
    const nb = await repo.createNotebook({ title: "Linux", tags: ["Sistemas"] });
    const other = await repo.createNotebook({ title: "Other" });
    const kernelLinux = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Kernel notes", tags: ["Linux"] });
    const bashLinux = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Bash basics", tags: ["linux", "shell"] });
    const kernelOther = await repo.createItem({ notebookId: other.id, kind: "page", title: "Kernel review", tags: ["linux"] });
    await repo.createItem({ notebookId: other.id, kind: "page", title: "Recipes", tags: ["food"] });
    await repo.saveDoc(bashLinux.id, {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "kernel modules are not bash" }] }],
    });

    // tag-only: items tagged linux, case-insensitive, across notebooks
    expect((await repo.search("tag:linux")).map((h) => h.itemId).sort()).toEqual(
      [kernelLinux.id, bashLinux.id, kernelOther.id].sort(),
    );
    // tag AND text
    expect((await repo.search("tag:linux kernel")).map((h) => h.itemId).sort()).toEqual(
      [kernelLinux.id, bashLinux.id, kernelOther.id].sort(),
    );
    expect((await repo.search("tag:linux bash")).map((h) => h.itemId)).toEqual([bashLinux.id]);
    expect((await repo.search("tag:linux tag:shell")).map((h) => h.itemId)).toEqual([bashLinux.id]);
    // notebook: by title fragment, and by exact id
    expect((await repo.search('notebook:"Other" kernel')).map((h) => h.itemId)).toEqual([kernelOther.id]);
    expect((await repo.search(`notebook:${nb.id} kernel`)).map((h) => h.itemId).sort()).toEqual(
      [kernelLinux.id, bashLinux.id].sort(),
    );
    expect(await repo.search("notebook:Nope")).toEqual([]);
    // raw queries keep their old behaviour
    expect((await repo.search("kernel", { notebookId: other.id })).map((h) => h.itemId)).toEqual([kernelOther.id]);

    // Notebook-level tags are not listed: `tag:` search only returns items.
    expect(await repo.listAllTags()).toEqual([
      { tag: "linux", count: 3 },
      { tag: "food", count: 1 },
      { tag: "shell", count: 1 },
    ]);

    // trashed items and trashed notebooks drop out of the tag list and tag search
    await repo.trashItem(kernelOther.id);
    expect((await repo.listAllTags()).find((t) => t.tag === "linux")?.count).toBe(2);
    await repo.trashNotebook(nb.id);
    expect(await repo.search("tag:linux")).toEqual([]);
    expect((await repo.listAllTags()).map((t) => t.tag)).toEqual(["food"]);
  });

  it("diacritic-insensitive search", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const p = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Ecuaciones" });
    await repo.saveDoc(p.id, {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Método de integración numérica" }] }],
    });
    expect((await repo.search("metodo")).map((h) => h.itemId)).toEqual([p.id]);
    expect((await repo.search("integracion")).map((h) => h.itemId)).toEqual([p.id]);
  });
});

describe("assets", () => {
  it("stores validated images/PDFs content-addressed and deduplicates", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const a1 = await assets.putAsset({ notebookId: nb.id, file: pngBlob(), name: "filesystem.png" });
    expect(a1.mime).toBe("image/png");
    expect(a1.hash).toHaveLength(64);
    const duplicate = await assets.putAsset({ notebookId: nb.id, file: pngBlob(), name: "other-name.png" });
    expect(duplicate.id).toBe(a1.id);
    expect(await assets.listAssets(nb.id)).toHaveLength(1);

    const pdf = await assets.putAsset({ notebookId: nb.id, file: pdfBlob(), name: "paper.pdf" });
    expect(pdf.mime).toBe("application/pdf");
    const blob = await assets.getAssetBlob(pdf.id);
    expect(blob?.size).toBeGreaterThan(0);
  });

  it("rejects invalid files and stores nothing", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const before = await db.assets.count();
    await expect(
      assets.putAsset({
        notebookId: nb.id,
        file: new Blob(["not an image"], { type: "image/png" }),
        name: "fake.png",
      }),
    ).rejects.toBeInstanceOf(PkmsError);
    await expect(
      assets.putAsset({
        notebookId: nb.id,
        file: new Blob(["MZ binary"], { type: "application/octet-stream" }),
        name: "evil.exe",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await db.assets.count()).toBe(before);
  });

  it("refuses deleting a referenced asset unless forced, and finds orphans", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P" });
    const used = await assets.putAsset({ notebookId: nb.id, file: pngBlob([9, 9]), name: "used.png" });
    const orphan = await assets.putAsset({ notebookId: nb.id, file: pngBlob([8, 8]), name: "orphan.png" });
    await repo.saveDoc(page.id, { type: "doc", content: [{ type: "image", attrs: { assetId: used.id } }] });

    await expect(assets.deleteAsset(used.id)).rejects.toMatchObject({ code: "FORBIDDEN_OPERATION" });
    const orphans = await assets.orphanAssets(nb.id);
    expect(orphans.map((o) => o.id)).toEqual([orphan.id]);
    await assets.deleteAsset(orphan.id);
    await assets.deleteAsset(used.id, { force: true });
    expect(await assets.listAssets(nb.id)).toHaveLength(0);
  });
});

describe("settings & templates", () => {
  it("returns defaults and persists overrides", async () => {
    const settings = await repo.getSettings();
    expect(settings.theme).toBe("system");
    await repo.setSetting("theme", "dark");
    await repo.setSetting("leftPanelWidth", 320);
    const updated = await repo.getSettings();
    expect(updated.theme).toBe("dark");
    expect(updated.leftPanelWidth).toBe(320);
    expect(updated.rightPanelWidth).toBe(settings.rightPanelWidth);
  });

  it("saves, lists and deletes templates", async () => {
    const tpl = await repo.saveTemplate("Lab report", {
      type: "doc",
      content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Title" }] }],
    });
    expect((await repo.listTemplates()).map((t) => t.name)).toEqual(["Lab report"]);
    await expect(repo.saveTemplate("  ", EMPTY_DOC)).rejects.toMatchObject({ code: "VALIDATION" });
    await repo.deleteTemplate(tpl.id);
    expect(await repo.listTemplates()).toEqual([]);
  });
});

describe("export helpers", () => {
  it("renders page Markdown with relative asset paths and a lossy report", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Filesystem" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Apuntes" });
    const asset = await assets.putAsset({ notebookId: nb.id, file: pngBlob(), name: "filesystem.png" });
    await repo.saveDoc(page.id, {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Inodos" }] },
        {
          type: "paragraph",
          content: [{ type: "text", text: "colored", marks: [{ type: "textStyle", attrs: { color: "#ff0000" } }] }],
        },
        { type: "pkmsImage", attrs: { assetId: asset.id, alt: "diagrama", caption: "Figura" } },
      ],
    });
    const { markdown, lossy } = await repo.renderPageMarkdown(page.id);
    expect(markdown).toContain("# Inodos");
    expect(markdown).toContain(`assets/filesystem-${asset.hash.slice(0, 8)}.png`);
    expect(lossy.join(" ")).toMatch(/color #ff0000/);

    const bundle = await repo.buildNotebookBundle(nb.id);
    const paths = bundle.files.map((f) => f.path);
    expect(paths).toContain("notebook.json");
    expect(paths).toContain("README.md");
    expect(paths.some((p) => p.startsWith("chapters/01-filesystem/apuntes"))).toBe(true);
    expect(bundle.assets[0]?.path).toBe(`assets/filesystem-${asset.hash.slice(0, 8)}.png`);

    await expect(repo.renderPageMarkdown(ch.id)).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("sync link changes", () => {
  const link = {
    owner: "octocat",
    repo: "notes",
    branch: "main",
    path: "linux",
    publicPublishConfirmed: false,
    lastSyncedAt: null,
    lastCommitSha: null,
  };

  const confirm = async (id: string): Promise<void> => {
    const nb = await db.notebooks.get(id);
    if (!nb?.sync) throw new Error("expected a link");
    await db.notebooks.put({ ...nb, sync: { ...nb.sync, publicPublishConfirmed: true } });
  };

  it("resets publicPublishConfirmed whenever owner, repo, branch or path changes or the link is removed", async () => {
    const nb = await repo.createNotebook({ title: "Relink" });

    const first = await repo.setNotebookSync(nb.id, { ...link, publicPublishConfirmed: true });
    expect(first.sync?.publicPublishConfirmed).toBe(false);

    await confirm(nb.id);
    const same = await repo.setNotebookSync(nb.id, { ...(await repo.getNotebook(nb.id)).sync!, lastSyncedAt: 5 });
    expect(same.sync?.publicPublishConfirmed).toBe(true);

    await confirm(nb.id);
    expect((await repo.setNotebookSync(nb.id, { ...link, branch: "dev", publicPublishConfirmed: true })).sync?.publicPublishConfirmed).toBe(false);
    await confirm(nb.id);
    expect((await repo.setNotebookSync(nb.id, { ...link, branch: "dev", path: "other", publicPublishConfirmed: true })).sync?.publicPublishConfirmed).toBe(false);
    await confirm(nb.id);
    expect((await repo.setNotebookSync(nb.id, { ...link, owner: "someone", publicPublishConfirmed: true })).sync?.publicPublishConfirmed).toBe(false);
    await confirm(nb.id);
    expect((await repo.setNotebookSync(nb.id, null)).sync).toBeNull();
    expect((await repo.setNotebookSync(nb.id, { ...link, publicPublishConfirmed: true })).sync?.publicPublishConfirmed).toBe(false);
  });
});

describe("markdown export resolves wiki links to page paths", () => {
  it("renders a wikiLink as a relative markdown link when the target page is in the notebook", async () => {
    const nb = await repo.createNotebook({ title: "Net" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Cap" });
    const pageA = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Origen" });
    const pageB = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Docker" });
    await repo.saveDoc(pageA.id, {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "wikiLink", attrs: { targetItemId: pageB.id, label: "Docker" } }],
        },
      ],
    });
    const { markdown } = await repo.renderPageMarkdown(pageA.id);
    expect(markdown).toContain("[Docker](chapters/01-cap/docker.md)");
  });

  it("keeps [[label]] when the wiki target is unresolved", async () => {
    const nb = await repo.createNotebook({ title: "Net" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Suelta" });
    await repo.saveDoc(page.id, {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "wikiLink", attrs: { targetItemId: null, label: "Fantasma" } }] },
      ],
    });
    const { markdown } = await repo.renderPageMarkdown(page.id);
    expect(markdown).toContain("[[Fantasma]]");
  });
});
