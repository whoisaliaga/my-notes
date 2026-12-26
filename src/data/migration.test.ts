import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { Item, Notebook, PageDocRecord } from "@/domain/types";
import { createDatabase, type PkmsDatabase } from "./db";
import { PkmsRepository } from "./repository";

/** The exact Dexie v1 schema shipped before the links index (docs/data-model.md §1.6). */
const V1_STORES = {
  notebooks: "id, updatedAt, order, favorite, archivedAt, trashedAt, *tags",
  items: "id, notebookId, parentId, kind, updatedAt, order, *tags, [notebookId+parentId+order], [notebookId+kind]",
  docs: "itemId, updatedAt, contentHash",
  assets: "id, notebookId, hash, [notebookId+hash]",
  search: "id, token, itemId, notebookId, [token+notebookId]",
  outbox: "++seq, notebookId, itemId, createdAt",
  conflicts: "id, notebookId, itemId, createdAt",
  settings: "key",
  templates: "id, updatedAt",
  syncState: "notebookId",
};

let dbName = "";
let opened: PkmsDatabase | null = null;

afterEach(async () => {
  opened?.close();
  opened = null;
  if (dbName) await Dexie.delete(dbName);
  dbName = "";
});

function legacyNotebook(): Notebook {
  return {
    id: "nb-1",
    title: "Legacy",
    description: "",
    category: null,
    color: "#2563eb",
    coverAssetId: null,
    logo: { type: "icon", name: "book-open" },
    tags: [],
    favorite: false,
    archivedAt: null,
    trashedAt: null,
    createdAt: 1,
    updatedAt: 1,
    order: 1,
    sync: null,
  };
}

function legacyPage(id: string, title: string, order: number): Item {
  return {
    id,
    notebookId: "nb-1",
    parentId: null,
    kind: "page",
    title,
    icon: null,
    tags: [],
    favorite: false,
    archivedAt: null,
    trashedAt: null,
    trashedFrom: null,
    createdAt: 1,
    updatedAt: 1,
    order,
  };
}

function legacyDoc(itemId: string, content: Record<string, unknown>[]): PageDocRecord {
  return {
    itemId,
    doc: { type: "doc", content },
    plainText: "",
    wordCount: 0,
    contentHash: `hash-${itemId}`,
    revision: 3,
    updatedAt: 1,
  };
}

describe("Dexie v1 → v2 migration", () => {
  it("keeps v1 data readable and indexes existing wiki links on upgrade", async () => {
    dbName = `pkms-migration-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Create a database exactly as v1 did, with one page linking to another.
    const legacy = new Dexie(dbName);
    legacy.version(1).stores(V1_STORES);
    await legacy.open();
    await legacy.table("notebooks").put(legacyNotebook());
    await legacy.table("items").bulkPut([legacyPage("pg-alpha", "Alpha", 1), legacyPage("pg-beta", "Beta", 2)]);
    await legacy.table("docs").bulkPut([
      legacyDoc("pg-alpha", [
        { type: "paragraph", content: [{ type: "text", text: "See " }, { type: "wikiLink", attrs: { targetItemId: "pg-beta", label: "Beta" } }] },
      ]),
      legacyDoc("pg-beta", [{ type: "paragraph", content: [{ type: "text", text: "No links here" }] }]),
    ]);
    legacy.close();

    // Reopen with the current schema (v2): the upgrade runs on open.
    const db = createDatabase(dbName);
    opened = db;
    await db.open();
    const repo = new PkmsRepository(db);

    // Existing data is intact and readable through the repository.
    expect((await repo.getNotebook("nb-1")).title).toBe("Legacy");
    expect((await repo.getItem("pg-alpha")).title).toBe("Alpha");
    expect((await repo.listItems("nb-1")).map((i) => i.id)).toEqual(["pg-alpha", "pg-beta"]);
    const alphaDoc = await repo.getDoc("pg-alpha");
    expect(alphaDoc?.revision).toBe(3);
    expect(alphaDoc?.doc.content?.[0]?.content?.[1]).toEqual({
      type: "wikiLink",
      attrs: { targetItemId: "pg-beta", label: "Beta" },
    });

    // The wiki link from the v1 document is indexed by the upgrade.
    const outbound = await repo.listOutbound("pg-alpha");
    expect(outbound).toHaveLength(1);
    expect(outbound[0]).toMatchObject({ fromItemId: "pg-alpha", toItemId: "pg-beta", kind: "wiki", label: "Beta", notebookId: "nb-1" });
    expect((await repo.listBacklinks("pg-beta")).map((r) => r.fromItemId)).toEqual(["pg-alpha"]);
    expect(await repo.listOutbound("pg-beta")).toEqual([]);
  });
});
