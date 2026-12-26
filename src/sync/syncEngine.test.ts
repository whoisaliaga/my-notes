import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetRepository } from "@/data/assets";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { PkmsError } from "@/domain/errors";
import type { DocNode } from "@/domain/types";
import { conflictCopyTitle } from "@/domain/sync";
import { InMemoryGitHubTransport } from "./memoryTransport";
import { confirmPublicPublish, resolveConflict, restorePageFromCommit, syncNotebook } from "./syncEngine";

const TOKEN = "gh-test-token";
const OWNER = "octocat";
const REPO = "notes";
const PUBLIC_REPO = "public-notes";
const DIR = "linux";
const NOW = Date.UTC(2024, 4, 1, 12, 0);

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;
let dbName: string;

beforeEach(async () => {
  dbName = `pkms-sync-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  db = createDatabase(dbName);
  repo = new PkmsRepository(db);
  transport = new InMemoryGitHubTransport();
  transport.authorize(TOKEN);
  await transport.seedRepo({ owner: OWNER, repo: REPO, private: true });
  await transport.seedRepo({ owner: OWNER, repo: PUBLIC_REPO, private: false });
});

afterEach(async () => {
  db.close();
  await Dexie.delete(dbName);
});

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const docOf = (...texts: string[]): DocNode => ({ type: "doc", content: texts.map(para) });

async function linkedNotebook(opts: { repoName?: string; publicConfirmed?: boolean } = {}): Promise<string> {
  const nb = await repo.createNotebook({ title: "Linux Fundamentals", tags: ["linux"] });
  await db.notebooks.put({
    ...nb,
    sync: {
      owner: OWNER,
      repo: opts.repoName ?? REPO,
      branch: "main",
      path: DIR,
      publicPublishConfirmed: opts.publicConfirmed ?? false,
      lastSyncedAt: null,
      lastCommitSha: null,
    },
  });
  return nb.id;
}

async function addPage(notebookId: string, title: string, text = "hola", parentId: string | null = null): Promise<string> {
  const item = await repo.createItem({ notebookId, parentId, kind: "page", title });
  await repo.saveDoc(item.id, docOf(text));
  return item.id;
}

function sync(notebookId: string) {
  return syncNotebook({ db, transport, token: TOKEN, notebookId, now: () => NOW });
}

/** Finds the remote page JSON (and its file state) whose canonical id matches. */
function remotePage(itemId: string): { path: string; sha: string; file: { id: string; title: string; doc: DocNode } } | null {
  for (const path of transport.listAllFiles(OWNER, REPO, "main")) {
    if (!path.endsWith(".json") || path === `${DIR}/notebook.json`) continue;
    const text = transport.readText(OWNER, REPO, "main", path);
    if (!text) continue;
    const file = JSON.parse(text) as { id: string; title: string; doc: DocNode };
    if (file.id === itemId) {
      return { path, sha: transport.fileSha(OWNER, REPO, "main", path) ?? "", file };
    }
  }
  return null;
}

async function editRemote(itemId: string, text: string): Promise<void> {
  const found = remotePage(itemId);
  if (!found) throw new Error("remote page not found");
  const content = JSON.stringify({ ...found.file, doc: docOf(text) }, null, 2);
  await transport.remoteEdit({ owner: OWNER, repo: REPO, path: found.path, content, message: "edit from web" });
}

/** Creates a page, syncs it, and returns its id so tests start from a converged state. */
async function syncedPage(notebookId: string, title: string, text = "base"): Promise<string> {
  const id = await addPage(notebookId, title, text);
  await sync(notebookId);
  return id;
}

/** Local edit + remote edit to the same page, producing a recorded conflict. */
async function conflictingPage(): Promise<{ nbId: string; pageId: string; conflictId: string }> {
  const nbId = await linkedNotebook();
  const pageId = await syncedPage(nbId, "Alpha");
  await repo.saveDoc(pageId, docOf("LOCAL-EDIT"));
  await editRemote(pageId, "REMOTE-EDIT");
  const report = await sync(nbId);
  expect(report.conflicts).toHaveLength(1);
  return { nbId, pageId, conflictId: report.conflicts[0] as string };
}

function pngBlob(): Blob {
  const header = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  return new Blob([header], { type: "image/png" });
}

/* ------------------------------------------------------------------ */
/* first push & incremental push                                       */
/* ------------------------------------------------------------------ */

describe("syncNotebook — push", () => {
  it("first push creates notebook.json, chapter JSON + Markdown, README and assets with relative paths", async () => {
    const nbId = await linkedNotebook();
    const chapter = await repo.createItem({ notebookId: nbId, kind: "chapter", title: "Introducción" });
    const asset = await new AssetRepository(db).putAsset({ notebookId: nbId, file: pngBlob(), name: "filesystem.png" });
    const pageId = await repo.createItem({ notebookId: nbId, parentId: chapter.id, kind: "page", title: "Apuntes" }).then((i) => i.id);
    await repo.saveDoc(pageId, {
      type: "doc",
      content: [
        para("hola"),
        { type: "image", attrs: { assetId: asset.id, alt: "diagram" } },
      ],
    });

    const report = await sync(nbId);

    expect(report.needsPublicConfirmation).toBe(false);
    expect(report.pushed).toEqual([pageId]);
    const files = transport.listAllFiles(OWNER, REPO, "main");
    expect(files).toContain(`${DIR}/notebook.json`);
    expect(files).toContain(`${DIR}/README.md`);
    const jsonPath = files.find((f) => /^linux\/chapters\/01-[^/]+\/apuntes\.json$/.test(f));
    const mdPath = files.find((f) => /^linux\/chapters\/01-[^/]+\/apuntes\.md$/.test(f));
    expect(jsonPath).toBeDefined();
    expect(mdPath).toBeDefined();
    const assetPath = files.find((f) => /^linux\/assets\/filesystem-[0-9a-f]{8}\.png$/.test(f));
    expect(assetPath).toBeDefined();
    const md = transport.readText(OWNER, REPO, "main", mdPath as string) ?? "";
    expect(md).toContain("(assets/filesystem-");
    expect(report.commitMessage).toBe("sync: add 1 page, add 1 asset");
    expect(report.commitSha).not.toBeNull();
  });

  it("local edit after sync pushes only the changed page and the commit message mentions counts", async () => {
    const nbId = await linkedNotebook();
    const alpha = await syncedPage(nbId, "Alpha");
    const beta = await syncedPage(nbId, "Beta");
    const betaBefore = remotePage(beta)?.sha;

    await repo.saveDoc(alpha, docOf("cambio"));
    const report = await sync(nbId);

    expect(report.pushed).toEqual([alpha]);
    expect(report.pulled).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(report.commitMessage).toBe("sync: update 1 page");
    expect(remotePage(beta)?.sha).toBe(betaBefore);
    expect(remotePage(alpha)?.file.doc).toEqual(docOf("cambio"));
  });

  it("a second sync with no changes is a no-op", async () => {
    const nbId = await linkedNotebook();
    await syncedPage(nbId, "Alpha");
    const report = await sync(nbId);
    expect(report.pushed).toEqual([]);
    expect(report.pulled).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(report.commitSha).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* pull & conflicts                                                    */
/* ------------------------------------------------------------------ */

describe("syncNotebook — pull and conflicts", () => {
  it("remote edit pulls into the local doc on next sync without creating a conflict", async () => {
    const nbId = await linkedNotebook();
    const pageId = await syncedPage(nbId, "Alpha");

    await editRemote(pageId, "desde GitHub");
    const report = await sync(nbId);

    expect(report.pulled).toEqual([pageId]);
    expect(report.conflicts).toEqual([]);
    expect(report.pushed).toEqual([]);
    const local = await repo.getDoc(pageId);
    expect(local?.plainText).toContain("desde GitHub");

    const again = await sync(nbId);
    expect(again.pulled).toEqual([]);
    expect(again.pushed).toEqual([]);
  });

  it("both sides changed differently records a conflict and leaves local and remote untouched", async () => {
    const nbId = await linkedNotebook();
    const pageId = await syncedPage(nbId, "Alpha");
    await repo.saveDoc(pageId, docOf("LOCAL-EDIT"));
    await editRemote(pageId, "REMOTE-EDIT");
    const filesBefore = transport.listAllFiles(OWNER, REPO, "main");
    const remoteShaBefore = remotePage(pageId)?.sha;

    const report = await sync(nbId);

    expect(report.conflicts).toHaveLength(1);
    expect(report.pushed).toEqual([]);
    expect(report.pulled).toEqual([]);
    expect(transport.listAllFiles(OWNER, REPO, "main")).toEqual(filesBefore);
    expect(remotePage(pageId)?.sha).toBe(remoteShaBefore);
    expect((await repo.getDoc(pageId))?.plainText).toBe("LOCAL-EDIT");
    const records = await db.conflicts.toArray();
    expect(records).toHaveLength(1);
    expect(records[0]?.remoteDoc?.plainText).toBe("REMOTE-EDIT");
  });
});

/* ------------------------------------------------------------------ */
/* conflict resolution                                                 */
/* ------------------------------------------------------------------ */

describe("resolveConflict", () => {
  it("keep-local pushes the local doc over the remote version and removes the conflict row", async () => {
    const { nbId, pageId, conflictId } = await conflictingPage();

    const result = await resolveConflict({
      db,
      transport,
      token: TOKEN,
      conflictId,
      resolution: "keep-local",
      now: () => NOW,
    });

    expect(result).toEqual({ resolved: true });
    expect(await db.conflicts.get(conflictId)).toBeUndefined();
    expect(remotePage(pageId)?.file.doc).toEqual(docOf("LOCAL-EDIT"));
    const next = await sync(nbId);
    expect(next.conflicts).toEqual([]);
    expect(next.pushed).toEqual([]);
    expect(next.pulled).toEqual([]);
  });

  it("use-remote replaces the local doc, reindexes it, and leaves remote untouched", async () => {
    const { nbId, pageId, conflictId } = await conflictingPage();
    const remoteShaBefore = remotePage(pageId)?.sha;

    const result = await resolveConflict({
      db,
      transport,
      token: TOKEN,
      conflictId,
      resolution: "use-remote",
      now: () => NOW,
    });

    expect(result).toEqual({ resolved: true });
    expect(await db.conflicts.get(conflictId)).toBeUndefined();
    const local = await repo.getDoc(pageId);
    expect(local?.plainText).toBe("REMOTE-EDIT");
    const hits = await repo.search("REMOTE-EDIT", { notebookId: nbId });
    expect(hits.map((h) => h.itemId)).toContain(pageId);
    expect(remotePage(pageId)?.sha).toBe(remoteShaBefore);
    const next = await sync(nbId);
    expect(next.conflicts).toEqual([]);
    expect(next.pushed).toEqual([]);
    expect(next.pulled).toEqual([]);
  });

  it("keep-both keeps the local page and saves the remote content as a conflict copy", async () => {
    const { nbId, pageId, conflictId } = await conflictingPage();

    const result = await resolveConflict({
      db,
      transport,
      token: TOKEN,
      conflictId,
      resolution: "keep-both",
      now: () => NOW,
    });

    expect(result).toEqual({ resolved: true });
    expect(await db.conflicts.get(conflictId)).toBeUndefined();
    expect((await repo.getDoc(pageId))?.plainText).toBe("LOCAL-EDIT");
    const copyTitle = conflictCopyTitle("Alpha", new Date(NOW));
    const items = await repo.listItems(nbId);
    const copy = items.find((i) => i.title === copyTitle);
    expect(copy).toBeDefined();
    expect((await repo.getDoc(copy?.id ?? ""))?.plainText).toBe("REMOTE-EDIT");

    // Next sync publishes both versions: local original over remote, and the copy as a new page.
    const next = await sync(nbId);
    expect(next.conflicts).toEqual([]);
    expect(next.pushed).toEqual(expect.arrayContaining([pageId, copy?.id ?? "missing"]));
    expect(remotePage(pageId)?.file.doc).toEqual(docOf("LOCAL-EDIT"));
  });

  it("rejects an unknown conflict id with NOT_FOUND", async () => {
    await expect(
      resolveConflict({ db, transport, token: TOKEN, conflictId: "nope", resolution: "keep-local", now: () => NOW }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

/* ------------------------------------------------------------------ */
/* public repository guard                                             */
/* ------------------------------------------------------------------ */

describe("public repository guard", () => {
  it("does not push to a public repo without confirmation, keeps the outbox, and pushes after confirmPublicPublish", async () => {
    const nbId = await linkedNotebook({ repoName: PUBLIC_REPO });
    const pageId = await addPage(nbId, "Público", "contenido");

    const blocked = await syncNotebook({ db, transport, token: TOKEN, notebookId: nbId, now: () => NOW });

    expect(blocked.needsPublicConfirmation).toBe(true);
    expect(blocked.pushed).toEqual([]);
    expect(blocked.commitSha).toBeNull();
    expect(transport.listAllFiles(OWNER, PUBLIC_REPO, "main")).toEqual([]);
    expect((await repo.listOutbox(nbId)).length).toBeGreaterThan(0);

    await confirmPublicPublish({ db, notebookId: nbId });
    const pushed = await syncNotebook({ db, transport, token: TOKEN, notebookId: nbId, now: () => NOW });

    expect(pushed.needsPublicConfirmation).toBe(false);
    expect(pushed.pushed).toEqual([pageId]);
    expect(transport.listAllFiles(OWNER, PUBLIC_REPO, "main")).toContain(`${DIR}/notebook.json`);
  });

  it("confirmPublicPublish rejects an unlinked notebook", async () => {
    const nb = await repo.createNotebook({ title: "Sin enlace" });
    await expect(confirmPublicPublish({ db, notebookId: nb.id })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

/* ------------------------------------------------------------------ */
/* offline outbox replay                                               */
/* ------------------------------------------------------------------ */

describe("offline outbox replay", () => {
  it("collapses multiple doc updates into the latest content and clears the outbox after success", async () => {
    const nbId = await linkedNotebook();
    const pageId = await syncedPage(nbId, "Alpha");

    await repo.saveDoc(pageId, docOf("v1-draft"));
    await repo.saveDoc(pageId, docOf("v2-draft"));
    await repo.saveDoc(pageId, docOf("v3-final"));
    const queued = (await repo.listOutbox(nbId)).filter((e) => e.op === "doc.update");
    expect(queued).toHaveLength(3);

    const report = await sync(nbId);

    expect(report.pushed).toEqual([pageId]);
    const remoteText = remotePage(pageId)?.file;
    expect(JSON.stringify(remoteText?.doc)).toContain("v3-final");
    expect(JSON.stringify(remoteText?.doc)).not.toContain("v1-draft");
    expect(JSON.stringify(remoteText?.doc)).not.toContain("v2-draft");
    expect(await repo.listOutbox(nbId)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* lossy report & guards                                               */
/* ------------------------------------------------------------------ */

describe("lossy report and guards", () => {
  it("surfaces lossy Markdown notes for text color and highlight", async () => {
    const nbId = await linkedNotebook();
    const pageId = await addPage(nbId, "Colores");
    await repo.saveDoc(pageId, {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "rojo", marks: [{ type: "textStyle", attrs: { color: "#ff0000" } }] },
            { type: "text", text: " marcado", marks: [{ type: "highlight" }] },
          ],
        },
      ],
    });

    const report = await sync(nbId);

    expect(report.lossy.some((note) => /color/i.test(note))).toBe(true);
    expect(report.lossy.some((note) => /highlight/i.test(note))).toBe(true);
  });

  it("refuses to sync a notebook that is not linked", async () => {
    const nb = await repo.createNotebook({ title: "Sin enlace" });
    await expect(sync(nb.id)).rejects.toMatchObject({ code: "VALIDATION", message: "notebook is not linked" });
    await expect(sync(nb.id)).rejects.toBeInstanceOf(PkmsError);
  });
});

/* ------------------------------------------------------------------ */
/* asset manifest & remote asset pull (schemaVersion 2)                */
/* ------------------------------------------------------------------ */

/** Opens a second, empty device linked to the same repository directory. */
async function otherDevice(): Promise<{ db: PkmsDatabase; notebookId: string; name: string }> {
  const name = `pkms-sync-device-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const other = createDatabase(name);
  const nb = await new PkmsRepository(other).createNotebook({ title: "Linux (otro dispositivo)" });
  await other.notebooks.put({
    ...nb,
    sync: { owner: OWNER, repo: REPO, branch: "main", path: DIR, publicPublishConfirmed: false, lastSyncedAt: null, lastCommitSha: null },
  });
  return { db: other, notebookId: nb.id, name };
}

async function closeDevice(device: { db: PkmsDatabase; name: string }): Promise<void> {
  device.db.close();
  await Dexie.delete(device.name);
}

function remoteAssetPath(): string {
  const path = transport
    .listAllFiles(OWNER, REPO, "main")
    .find((f) => /^linux\/assets\/filesystem-[0-9a-f]{8}\.png$/.test(f));
  if (!path) throw new Error("remote asset not found");
  return path;
}

async function pushPageWithAsset(): Promise<{ nbId: string; pageId: string; assetId: string }> {
  const nbId = await linkedNotebook();
  const asset = await new AssetRepository(db).putAsset({ notebookId: nbId, file: pngBlob(), name: "filesystem.png" });
  const pageId = await addPage(nbId, "Apuntes", "hola");
  await repo.saveDoc(pageId, {
    type: "doc",
    content: [para("hola"), { type: "image", attrs: { assetId: asset.id, alt: "diagram" } }],
  });
  await sync(nbId);
  return { nbId, pageId, assetId: asset.id };
}

describe("asset manifest and remote asset pull", () => {
  it("first push writes notebook.json schemaVersion 2 with the asset manifest and the asset file", async () => {
    const { assetId } = await pushPageWithAsset();
    const meta = JSON.parse(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`) ?? "{}");
    const row = await db.assets.get(assetId);

    expect(meta.schemaVersion).toBe(2);
    expect(meta.assets).toEqual([
      { assetId, path: expect.stringMatching(/^assets\/filesystem-[0-9a-f]{8}\.png$/), hash: row?.hash },
    ]);
    expect(transport.listAllFiles(OWNER, REPO, "main")).toContain(`${DIR}/${meta.assets[0].path}`);
  });

  it("a fresh database pulls the page and the remote-only asset it references", async () => {
    const { pageId, assetId } = await pushPageWithAsset();
    const original = await db.assets.get(assetId);
    const device = await otherDevice();
    try {
      const report = await syncNotebook({ db: device.db, transport, token: TOKEN, notebookId: device.notebookId, now: () => NOW });

      expect(report.pulled).toEqual([pageId]);
      expect(report.assetsPulled).toBe(1);
      const pulled = await device.db.assets.get(assetId);
      expect(pulled?.hash).toBe(original?.hash);
      expect(pulled?.mime).toBe("image/png");
      expect(new Uint8Array(pulled?.data ?? new ArrayBuffer(0))).toEqual(new Uint8Array(original?.data ?? new ArrayBuffer(0)));
      expect((await new PkmsRepository(device.db).getDoc(pageId))?.plainText).toContain("hola");
    } finally {
      await closeDevice(device);
    }
  });

  it.each([
    ["hash mismatch with valid PNG magic", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9])],
    ["invalid magic bytes", new TextEncoder().encode("not an image at all")],
  ])("rejects a tampered remote asset (%s) with VALIDATION and stores nothing corrupt", async (_label, bytes) => {
    const { pageId, assetId } = await pushPageWithAsset();
    await transport.remoteEdit({ owner: OWNER, repo: REPO, path: remoteAssetPath(), content: bytes, message: "tamper" });
    const device = await otherDevice();
    try {
      await expect(
        syncNotebook({ db: device.db, transport, token: TOKEN, notebookId: device.notebookId, now: () => NOW }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      expect(await device.db.assets.get(assetId)).toBeUndefined();
      expect(await device.db.items.get(pageId)).toBeUndefined();
    } finally {
      await closeDevice(device);
    }
  });
});

/* ------------------------------------------------------------------ */
/* notebook metadata conflicts                                         */
/* ------------------------------------------------------------------ */

/** Local chapter rename and remote notebook description edit, so notebook.json diverged on both sides. */
async function notebookStructureConflict(): Promise<{ nbId: string; chapterId: string }> {
  const nbId = await linkedNotebook();
  const chapter = await repo.createItem({ notebookId: nbId, kind: "chapter", title: "Intro" });
  await sync(nbId);
  await repo.updateItem(chapter.id, { title: "Introducción local" });
  const meta = JSON.parse(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`) ?? "{}");
  meta.description = "cambio remoto";
  await transport.remoteEdit({
    owner: OWNER,
    repo: REPO,
    path: `${DIR}/notebook.json`,
    content: JSON.stringify(meta, null, 2),
    message: "edit notebook from web",
  });
  return { nbId, chapterId: chapter.id };
}

describe("notebook metadata conflicts", () => {
  it("stores a notebook ConflictRecord and leaves local and remote untouched", async () => {
    const { nbId, chapterId } = await notebookStructureConflict();
    const remoteBefore = transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`);

    const report = await sync(nbId);

    expect(report.conflicts).toHaveLength(1);
    const record = await db.conflicts.get(report.conflicts[0] as string);
    expect(record).toMatchObject({ itemId: "notebook", notebookId: nbId, remoteDoc: null, remoteItem: null });
    expect(record?.remoteNotebook?.description).toBe("cambio remoto");
    expect(record?.localHash).toBeTruthy();
    expect(record?.remoteHash).toBeTruthy();
    expect(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`)).toBe(remoteBefore);
    expect((await db.items.get(chapterId))?.title).toBe("Introducción local");

    const again = await sync(nbId);
    expect(again.conflicts).toEqual(report.conflicts);
    expect(await db.conflicts.count()).toBe(1);
  });

  it("keep-local pushes the local notebook.json over the remote and clears the conflict", async () => {
    const { nbId } = await notebookStructureConflict();
    const conflictId = (await sync(nbId)).conflicts[0] as string;

    await expect(
      resolveConflict({ db, transport, token: TOKEN, conflictId, resolution: "keep-local", now: () => NOW }),
    ).resolves.toEqual({ resolved: true });

    expect(await db.conflicts.get(conflictId)).toBeUndefined();
    const remoteMeta = JSON.parse(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`) ?? "{}");
    expect(remoteMeta.items.find((i: { kind: string }) => i.kind === "chapter")?.title).toBe("Introducción local");
    const next = await sync(nbId);
    expect(next.conflicts).toEqual([]);
    expect(next.pushed).toEqual([]);
    expect(next.pulled).toEqual([]);
  });

  it("use-remote applies the remote notebook metadata locally, leaves remote untouched and clears the conflict", async () => {
    const { nbId } = await notebookStructureConflict();
    const conflictId = (await sync(nbId)).conflicts[0] as string;
    const remoteBefore = transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`);

    await expect(
      resolveConflict({ db, transport, token: TOKEN, conflictId, resolution: "use-remote", now: () => NOW }),
    ).resolves.toEqual({ resolved: true });

    expect(await db.conflicts.get(conflictId)).toBeUndefined();
    expect((await repo.getNotebook(nbId)).description).toBe("cambio remoto");
    expect(transport.readText(OWNER, REPO, "main", `${DIR}/notebook.json`)).toBe(remoteBefore);
    const next = await sync(nbId);
    expect(next.conflicts).toEqual([]);
  });

  it("keep-both is rejected for notebook metadata and keeps the conflict row", async () => {
    const { nbId } = await notebookStructureConflict();
    const conflictId = (await sync(nbId)).conflicts[0] as string;

    await expect(
      resolveConflict({ db, transport, token: TOKEN, conflictId, resolution: "keep-both", now: () => NOW }),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Notebook metadata conflicts support keep-local or use-remote",
    });
    expect(await db.conflicts.get(conflictId)).toBeDefined();
  });
});

/* ------------------------------------------------------------------ */
/* restore a page from a commit                                        */
/* ------------------------------------------------------------------ */

describe("restorePageFromCommit", () => {
  it("restores the page content from an older commit as a new local revision queued for sync", async () => {
    const nbId = await linkedNotebook();
    const pageId = await addPage(nbId, "Alpha", "version uno");
    const first = await sync(nbId);
    const oldSha = first.commitSha as string;
    await repo.saveDoc(pageId, docOf("version dos"));
    await sync(nbId);
    const before = await repo.getDoc(pageId);

    const result = await restorePageFromCommit({
      db,
      transport,
      token: TOKEN,
      notebookId: nbId,
      itemId: pageId,
      sha: oldSha,
      now: () => NOW,
    });

    expect(result.revision).toBe((before?.revision ?? 0) + 1);
    expect((await repo.getDoc(pageId))?.plainText).toBe("version uno");
    expect((await repo.listOutbox(nbId)).some((e) => e.op === "doc.update" && e.itemId === pageId)).toBe(true);
  });

  it.each(["main", "a".repeat(39), "A".repeat(40), "g".repeat(40), "a".repeat(41)])(
    "rejects the malformed sha %s with VALIDATION",
    async (sha) => {
      const nbId = await linkedNotebook();
      const pageId = await addPage(nbId, "Alpha", "hola");
      await expect(
        restorePageFromCommit({ db, transport, token: TOKEN, notebookId: nbId, itemId: pageId, sha, now: () => NOW }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
    },
  );
});

/* ------------------------------------------------------------------ */
/* large files (Git Blobs API)                                         */
/* ------------------------------------------------------------------ */

describe("large file path", () => {
  it("uses putLargeFile above the threshold, round-trips content and creates a commit", async () => {
    const nbId = await linkedNotebook();
    const pageId = await addPage(nbId, "Grande", "x".repeat(200));
    const spy = vi.spyOn(transport, "putLargeFile");
    const commitsBefore = transport.commitCount(OWNER, REPO);

    const report = await syncNotebook({
      db,
      transport,
      token: TOKEN,
      notebookId: nbId,
      now: () => NOW,
      largeFileThresholdBytes: 64,
    });

    expect(spy).toHaveBeenCalled();
    expect(report.pushed).toEqual([pageId]);
    expect(report.commitSha).not.toBeNull();
    expect(transport.commitCount(OWNER, REPO)).toBeGreaterThan(commitsBefore);
    expect(remotePage(pageId)?.file.doc).toEqual(docOf("x".repeat(200)));
  });
});
