import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DocNode } from "@/domain/types";
import { createDatabase, type PkmsDatabase } from "./db";
import { extractLinksFromDoc, linkRowId } from "./links";
import { PkmsRepository } from "./repository";

const text = (value: string): DocNode => ({ type: "text", text: value });
const wiki = (targetItemId: string | null, label: string): DocNode => ({ type: "wikiLink", attrs: { targetItemId, label } });
const docOf = (...content: DocNode[]): DocNode => ({ type: "doc", content: [{ type: "paragraph", content }] });

let db: PkmsDatabase;
let repo: PkmsRepository;

beforeEach(() => {
  const dbName = `pkms-links-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  db = createDatabase(dbName);
  repo = new PkmsRepository(db);
});

afterEach(async () => {
  await db.delete();
  db.close();
});

async function twoPages() {
  const nb = await repo.createNotebook({ title: "Notes" });
  const a = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Alpha" });
  const b = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Beta" });
  return { nb, a, b };
}

describe("extractLinksFromDoc / linkRowId", () => {
  it("returns wiki targets in document order, deduplicated by target keeping the first label", () => {
    const doc: DocNode = {
      type: "doc",
      content: [
        { type: "paragraph", content: [text("x"), wiki("pg-b", "Beta"), wiki(null, "Nope"), wiki("", "Empty")] },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [wiki("pg-c", "Gamma"), wiki("pg-b", "Other")] }] }],
        },
      ],
    };
    expect(extractLinksFromDoc(doc)).toEqual([
      { toItemId: "pg-b", label: "Beta" },
      { toItemId: "pg-c", label: "Gamma" },
    ]);
  });

  it("builds deterministic row ids from the endpoints and kind", () => {
    expect(linkRowId("a", "b")).toBe("a|b|wiki");
    expect(linkRowId("a", "b", "wiki")).toBe(linkRowId("a", "b"));
  });
});

describe("wiki link index", () => {
  it("indexes wiki links on save as outbound rows and backlinks", async () => {
    const { nb, a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(text("See "), wiki(b.id, "Beta")));

    const outbound = await repo.listOutbound(a.id);
    expect(outbound).toHaveLength(1);
    expect(outbound[0]).toMatchObject({ fromItemId: a.id, toItemId: b.id, kind: "wiki", label: "Beta", notebookId: nb.id });
    expect((await repo.listBacklinks(b.id)).map((r) => r.fromItemId)).toEqual([a.id]);
    expect(await repo.listBacklinks(a.id)).toEqual([]);
  });

  it("rewriting a page removes stale link rows", async () => {
    const { a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.saveDoc(a.id, docOf(text("no links now")));
    expect(await repo.listOutbound(a.id)).toEqual([]);
    expect(await repo.listBacklinks(b.id)).toEqual([]);
  });

  it("hides backlinks coming from trashed pages", async () => {
    const { a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.trashItem(a.id);
    expect(await repo.listBacklinks(b.id)).toEqual([]);
  });

  it("purging a target removes the incoming rows", async () => {
    const { a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.purgeItem(b.id);
    expect(await repo.listOutbound(a.id)).toEqual([]);
  });

  it("purging a page removes its outgoing rows", async () => {
    const { a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.purgeItem(a.id);
    expect(await repo.listBacklinks(b.id)).toEqual([]);
  });

  it("purging a notebook clears its links, including links from other notebooks into it", async () => {
    const { nb, a, b } = await twoPages();
    const other = await repo.createNotebook({ title: "Other" });
    const c = await repo.createItem({ notebookId: other.id, kind: "page", title: "Gamma" });
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.saveDoc(c.id, docOf(wiki(a.id, "Alpha")));
    await repo.purgeNotebook(nb.id);
    // c still exists, but its link into the purged notebook is gone
    expect(await repo.listOutbound(c.id)).toEqual([]);
    expect(await repo.getItem(c.id)).toBeTruthy();
    expect(await repo.listBacklinks(a.id)).toEqual([]);
    expect(await repo.listOutbound(a.id)).toEqual([]);
  });

  it("moving a page to another notebook moves its outgoing rows with it", async () => {
    const { a, b } = await twoPages();
    const target = await repo.createNotebook({ title: "Elsewhere" });
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    await repo.moveItem(a.id, { notebookId: target.id, parentId: null, index: 0 });
    const outbound = await repo.listOutbound(a.id);
    expect(outbound).toHaveLength(1);
    expect(outbound[0]?.notebookId).toBe(target.id);
  });

  it("duplicating a notebook points copied links at the copied pages", async () => {
    const { nb, a, b } = await twoPages();
    await repo.saveDoc(a.id, docOf(wiki(b.id, "Beta")));
    const copy = await repo.duplicateNotebook(nb.id);
    const copied = await repo.listItems(copy.id);
    const alpha = copied.find((i) => i.title === "Alpha");
    const beta = copied.find((i) => i.title === "Beta");
    expect(alpha && beta).toBeTruthy();
    const outbound = await repo.listOutbound(alpha!.id);
    expect(outbound.map((r) => r.toItemId)).toEqual([beta!.id]);
    // the original notebook keeps pointing at its own pages
    expect((await repo.listOutbound(a.id)).map((r) => r.toItemId)).toEqual([b.id]);
  });
});

describe("wiki target lookup", () => {
  it("lists live pages across notebooks sorted by title, optionally filtered by notebook", async () => {
    const { nb, b } = await twoPages();
    const other = await repo.createNotebook({ title: "Other" });
    await repo.createItem({ notebookId: other.id, kind: "page", title: "Aardvark" });
    await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Not a page" });
    await repo.trashItem(b.id);

    const all = await repo.listWikiTargets();
    expect(all.map((t) => t.title)).toEqual(["Aardvark", "Alpha"]);
    const scoped = await repo.listWikiTargets({ notebookId: other.id });
    expect(scoped.map((t) => t.title)).toEqual(["Aardvark"]);
  });

  it("resolves titles ignoring case and diacritics, preferring the same notebook", async () => {
    const nb1 = await repo.createNotebook({ title: "One" });
    const nb2 = await repo.createNotebook({ title: "Two" });
    const intro1 = await repo.createItem({ notebookId: nb1.id, kind: "page", title: "Introducción" });
    const docker2 = await repo.createItem({ notebookId: nb2.id, kind: "page", title: "Docker" });
    const docker1 = await repo.createItem({ notebookId: nb1.id, kind: "page", title: "docker" });

    expect(await repo.resolveWikiTargetByTitle("introduccion")).toEqual({
      itemId: intro1.id,
      title: "Introducción",
      notebookId: nb1.id,
    });
    expect((await repo.resolveWikiTargetByTitle("INTRODUCCIÓN", nb2.id))?.itemId).toBe(intro1.id);
    expect((await repo.resolveWikiTargetByTitle("Docker", nb2.id))?.itemId).toBe(docker2.id);
    expect((await repo.resolveWikiTargetByTitle("Docker", nb1.id))?.itemId).toBe(docker1.id);
  });

  it("returns null for unknown, partial, trashed or empty titles", async () => {
    const { a } = await twoPages();
    expect(await repo.resolveWikiTargetByTitle("Gamma")).toBeNull();
    expect(await repo.resolveWikiTargetByTitle("Alp")).toBeNull();
    expect(await repo.resolveWikiTargetByTitle("   ")).toBeNull();
    await repo.trashItem(a.id);
    expect(await repo.resolveWikiTargetByTitle("Alpha")).toBeNull();
  });
});
