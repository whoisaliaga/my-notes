import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetRepository } from "./assets";
import { exportBackup, importBackup, validateBackup } from "./backup";
import { createDatabase, type PkmsDatabase } from "./db";
import { PkmsRepository } from "./repository";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

let dbA: PkmsDatabase;
let dbB: PkmsDatabase;
let nameA: string;
let nameB: string;

beforeEach(() => {
  nameA = `pkms-a-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  nameB = `pkms-b-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  dbA = createDatabase(nameA);
  dbB = createDatabase(nameB);
});

afterEach(async () => {
  await dbA.delete();
  await dbB.delete();
  dbA.close();
  dbB.close();
});

async function seed(db: PkmsDatabase): Promise<{ notebookId: string; pageId: string; assetId: string }> {
  const repo = new PkmsRepository(db);
  const assets = new AssetRepository(db);
  const nb = await repo.createNotebook({ title: "Linux", description: "notes", tags: ["os"] });
  const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Intro" });
  const page = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Apuntes" });
  await repo.updateItem(page.id, { tags: ["kernel"] });
  const asset = await assets.putAsset({
    notebookId: nb.id,
    file: new Blob([PNG], { type: "image/png" }),
    name: "diagram.png",
  });
  await repo.saveDoc(page.id, {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Memoria virtual" }] },
      { type: "pkmsImage", attrs: { assetId: asset.id, alt: "diagram" } },
    ],
  });
  await repo.saveTemplate("Tpl", { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] });
  await repo.setSetting("theme", "dark");
  return { notebookId: nb.id, pageId: page.id, assetId: asset.id };
}

describe("backup export/import", () => {
  it("round-trips the whole library (tree, docs, assets, templates, search) into an empty database", async () => {
    const seedA = await seed(dbA);
    const archive = await exportBackup(dbA);
    expect(archive.notebooks).toHaveLength(1);
    expect(archive.assets[0]?.dataBase64).toBeTruthy();

    const serialized = JSON.stringify(archive);
    const parsed = JSON.parse(serialized) as unknown;
    const report = await importBackup(dbB, parsed, { mode: "replace" });
    expect(report).toMatchObject({ notebooks: 1, items: 2, docs: 1, assets: 1, templates: 1 });

    const repoB = new PkmsRepository(dbB);
    const notebooks = await repoB.listNotebooks();
    expect(notebooks.map((n) => n.title)).toEqual(["Linux"]);
    const items = await repoB.listItems(seedA.notebookId);
    expect(items.map((i) => i.title).sort()).toEqual(["Apuntes", "Intro"]);
    const doc = await repoB.getDoc(seedA.pageId);
    expect(doc?.plainText).toContain("Memoria virtual");

    const assetB = await dbB.assets.get(seedA.assetId);
    expect(assetB).toBeDefined();
    expect(Array.from(new Uint8Array(assetB!.data))).toEqual(Array.from(PNG));
    expect(assetB!.mime).toBe("image/png");

    // search index rebuilt for imported docs
    expect((await repoB.search("virtual")).map((h) => h.itemId)).toEqual([seedA.pageId]);
    expect((await repoB.getSettings()).theme).toBe("dark");
    expect((await repoB.listTemplates()).map((t) => t.name)).toEqual(["Tpl"]);
  });

  it("merge mode keeps unrelated data and overwrites matching ids", async () => {
    await seed(dbA);
    const repoB = new PkmsRepository(dbB);
    const other = await repoB.createNotebook({ title: "Keep me" });

    const archive = JSON.parse(JSON.stringify(await exportBackup(dbA))) as unknown;
    await importBackup(dbB, archive, { mode: "merge" });

    const titles = (await repoB.listNotebooks()).map((n) => n.title).sort();
    expect(titles).toEqual(["Keep me", "Linux"]);
    expect(await dbB.notebooks.get(other.id)).toBeDefined();
  });

  it("rejects malformed archives and unsupported versions without touching stored data", async () => {
    const repoB = new PkmsRepository(dbB);
    await repoB.createNotebook({ title: "Existing" });

    await expect(importBackup(dbB, { schemaVersion: 1, notebooks: "nope" }, { mode: "replace" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
    const good = JSON.parse(JSON.stringify(await exportBackup(dbA))) as Record<string, unknown>;
    good.schemaVersion = 99;
    await expect(importBackup(dbB, good, { mode: "replace" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await repoB.listNotebooks()).map((n) => n.title)).toEqual(["Existing"]);

    expect(() => validateBackup({ schemaVersion: 1 })).toThrow();
  });
});
