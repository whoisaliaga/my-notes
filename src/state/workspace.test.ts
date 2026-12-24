import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetRepository } from "@/data/assets";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { setAssetRepositoryForTests, setRepositoryForTests } from "@/data/clientRepos";
import { DEFAULT_SETTINGS, type DocNode } from "@/domain/types";
import { AUTOSAVE_DELAY_MS, cancelPendingAutosave, useWorkspace } from "./workspace";

let db: PkmsDatabase;
let repo: PkmsRepository;

function resetStore(): void {
  cancelPendingAutosave();
  useWorkspace.setState({
    ready: false,
    settings: DEFAULT_SETTINGS,
    notebooks: [],
    selectedNotebookId: null,
    items: [],
    selectedItemId: null,
    doc: null,
    saveStatus: "idle",
    saveError: null,
    toasts: [],
    searchOpen: false,
    dialog: null,
    templates: [],
  });
}

function textDoc(text: string): DocNode {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  db = createDatabase(`pkms-ws-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  setAssetRepositoryForTests(new AssetRepository(db));
  resetStore();
});

afterEach(async () => {
  resetStore();
  setRepositoryForTests(null);
  setAssetRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("workspace store", () => {
  it("initializes, loads the first notebook and its first page document", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Intro" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Apuntes" });
    await repo.saveDoc(page.id, textDoc("hola mundo"));

    await useWorkspace.getState().init();

    const state = useWorkspace.getState();
    expect(state.ready).toBe(true);
    expect(state.selectedNotebookId).toBe(nb.id);
    expect(state.selectedItemId).toBe(page.id);
    expect(state.doc).toEqual(textDoc("hola mundo"));
    expect(state.items).toHaveLength(2);
  });

  it("autosaves a document after the debounce delay and reports status transitions", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P" });
    await useWorkspace.getState().init();

    useWorkspace.getState().updateDoc(textDoc("autosaved text"));
    expect(useWorkspace.getState().saveStatus).toBe("unsaved");

    await sleep(AUTOSAVE_DELAY_MS + 250);

    expect(useWorkspace.getState().saveStatus).toBe("saved");
    const record = await repo.getDoc(page.id);
    expect(record?.plainText).toBe("autosaved text");
    expect(record?.revision).toBe(2);
  });

  it("flushes pending changes before switching pages so nothing is lost", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const p1 = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P1" });
    const p2 = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P2" });
    await useWorkspace.getState().init();
    await useWorkspace.getState().selectItem(p1.id);

    useWorkspace.getState().updateDoc(textDoc("pending for p1"));
    await useWorkspace.getState().selectItem(p2.id);

    expect((await repo.getDoc(p1.id))?.plainText).toBe("pending for p1");
    expect(useWorkspace.getState().selectedItemId).toBe(p2.id);
  });

  it("surfaces save errors and keeps the doc unsaved for retry", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P" });
    await useWorkspace.getState().init();
    await useWorkspace.getState().selectItem(page.id);

    // invalid doc triggers VALIDATION on save
    useWorkspace.getState().updateDoc({ type: "doc", content: [{ type: "script" }] });
    await useWorkspace.getState().saveNow();

    const state = useWorkspace.getState();
    expect(state.saveStatus).toBe("error");
    expect(state.saveError).toMatch(/Unsupported/);
    expect(state.toasts.some((t) => t.kind === "error")).toBe(true);
  });

  it("creates notebooks, items and templates through actions", async () => {
    await useWorkspace.getState().init();
    const nb = await useWorkspace.getState().createNotebook({ title: "Course" });
    expect(useWorkspace.getState().selectedNotebookId).toBe(nb.id);

    const chapter = await useWorkspace.getState().createItem({ notebookId: nb.id, kind: "chapter", title: "Week 1" });
    const page = await useWorkspace.getState().createItem({
      notebookId: nb.id,
      parentId: chapter.id,
      kind: "page",
      title: "Lecture",
    });
    expect(useWorkspace.getState().selectedItemId).toBe(page.id);

    useWorkspace.getState().updateDoc(textDoc("borrador"));
    await useWorkspace.getState().flushSave();
    await useWorkspace.getState().saveAsTemplate("Lecture template");
    expect(useWorkspace.getState().templates.map((t) => t.name)).toEqual(["Lecture template"]);

    const tpl = useWorkspace.getState().templates[0] as { id: string };
    await useWorkspace.getState().createPageFromTemplate(tpl.id, chapter.id);
    expect(useWorkspace.getState().doc).toEqual(textDoc("borrador"));
  });

  it("persists settings and trashes/restores items with confirmation-driven actions", async () => {
    const nb = await repo.createNotebook({ title: "N" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P" });
    await useWorkspace.getState().init();
    await useWorkspace.getState().selectItem(page.id);

    await useWorkspace.getState().updateSettings({ theme: "dark", leftPanelWidth: 320 });
    expect((await repo.getSettings()).theme).toBe("dark");

    await useWorkspace.getState().trashItem(page.id);
    expect(useWorkspace.getState().items.find((i) => i.id === page.id)?.trashedAt).not.toBeNull();
    await useWorkspace.getState().restoreItem(page.id);
    expect(useWorkspace.getState().items.find((i) => i.id === page.id)?.trashedAt).toBeNull();
  });
});

describe("onboarding: sample notebook", () => {
  it("creates a real notebook with chapters, a subchapter and pages with content, then selects it", async () => {
    await useWorkspace.getState().init();
    await useWorkspace.getState().createSampleNotebook();

    const state = useWorkspace.getState();
    expect(state.notebooks).toHaveLength(1);
    expect(state.notebooks[0]?.title).toMatch(/Sample/);
    expect(state.selectedNotebookId).toBe(state.notebooks[0]?.id);

    const chapters = state.items.filter((i) => i.kind === "chapter");
    const pages = state.items.filter((i) => i.kind === "page");
    expect(chapters.length).toBeGreaterThanOrEqual(3);
    expect(pages.length).toBeGreaterThanOrEqual(4);
    // at least one chapter is nested inside another chapter (subchapter)
    const chapterIds = new Set(chapters.map((c) => c.id));
    expect(chapters.some((c) => c.parentId !== null && chapterIds.has(c.parentId))).toBe(true);

    // a page is selected and has non-empty rich content persisted
    expect(state.selectedItemId).not.toBeNull();
    expect(state.doc).not.toBeNull();
    const selectedPage = state.items.find((i) => i.id === state.selectedItemId);
    expect(selectedPage?.kind).toBe("page");
    const record = await repo.getDoc(state.selectedItemId as string);
    expect(record?.plainText.length).toBeGreaterThan(20);
    // search index picks the sample content up
    const hits = await repo.search("filesystem");
    expect(hits.length).toBeGreaterThan(0);
  });
});
