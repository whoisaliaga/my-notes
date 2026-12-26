"use client";

import { create } from "zustand";
import { getRepository } from "@/data/clientRepos";
import { isPkmsError } from "@/domain/errors";
import { newId } from "@/domain/id";
import { buildSampleNotebook, type SampleNode } from "@/domain/sample";
import type {
  CreateItemInput,
  DocNode,
  Item,
  ItemInput,
  Notebook,
  NotebookInput,
  Settings,
  Template,
} from "@/domain/types";
import { DEFAULT_SETTINGS } from "@/domain/types";

export type SaveStatus = "idle" | "unsaved" | "saving" | "saved" | "error";

export interface Toast {
  id: string;
  kind: "info" | "success" | "error";
  message: string;
}

export type InspectorTab = "index" | "props" | "refs";

export type DialogState =
  | { kind: "notebook"; notebookId?: string }
  | {
      kind: "confirm";
      title: string;
      message: string;
      confirmLabel: string;
      destructive?: boolean;
      action: () => Promise<void> | void;
    }
  | { kind: "move"; itemId: string }
  | { kind: "templates" }
  | { kind: "backup" }
  | { kind: "github" }
  | { kind: "public-confirm"; notebookId: string }
  | { kind: "conflicts"; notebookId: string }
  | { kind: "history"; notebookId: string }
  | { kind: "export"; notebookId: string; itemId: string | null }
  | { kind: "import" }
  | { kind: "graph" }
  | null;

export interface MoveTarget {
  notebookId: string;
  parentId: string | null;
  index: number;
}

interface WorkspaceState {
  ready: boolean;
  settings: Settings;
  notebooks: Notebook[];
  selectedNotebookId: string | null;
  items: Item[];
  selectedItemId: string | null;
  doc: DocNode | null;
  saveStatus: SaveStatus;
  saveError: string | null;
  toasts: Toast[];
  searchOpen: boolean;
  /** Optional initial query for the search palette (e.g. "tag:linux" from the Tags section). */
  searchSeed: string | null;
  dialog: DialogState;
  templates: Template[];
  compactPanel: "left" | "right" | null;
  /** Session-only override: user opened the right panel while no item is selected. */
  rightPanelForcedOpen: boolean;
  inspectorTab: InspectorTab;

  init: () => Promise<void>;
  selectNotebook: (id: string | null) => Promise<void>;
  selectItem: (id: string | null) => Promise<void>;
  refreshNotebooks: () => Promise<void>;
  refreshItems: () => Promise<void>;
  refreshTemplates: () => Promise<void>;
  /** Re-reads the open page from storage (after a sync resolution or restore changed it). */
  reloadCurrentDoc: () => Promise<void>;

  notify: (kind: Toast["kind"], message: string) => void;
  dismissToast: (id: string) => void;
  setDialog: (dialog: DialogState) => void;
  setSearchOpen: (open: boolean) => void;
  setSearchSeed: (seed: string | null) => void;
  setCompactPanel: (panel: "left" | "right" | null) => void;
  setRightPanelForcedOpen: (open: boolean) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  createSampleNotebook: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;

  createNotebook: (input: NotebookInput) => Promise<Notebook>;
  updateNotebook: (id: string, patch: Partial<NotebookInput>) => Promise<void>;
  duplicateNotebook: (id: string) => Promise<void>;
  trashNotebook: (id: string) => Promise<void>;
  restoreNotebook: (id: string) => Promise<void>;
  purgeNotebook: (id: string) => Promise<void>;
  setNotebookArchived: (id: string, archived: boolean) => Promise<void>;
  reorderNotebooks: (ids: string[]) => Promise<void>;

  createItem: (input: CreateItemInput) => Promise<Item>;
  updateItem: (id: string, patch: ItemInput) => Promise<void>;
  duplicateItem: (id: string) => Promise<void>;
  trashItem: (id: string) => Promise<void>;
  restoreItem: (id: string) => Promise<void>;
  purgeItem: (id: string) => Promise<void>;
  archiveItem: (id: string, archived: boolean) => Promise<void>;
  toggleFavorite: (id: string, favorite: boolean) => Promise<void>;
  moveItem: (id: string, target: MoveTarget) => Promise<void>;

  updateDoc: (doc: DocNode) => void;
  saveNow: () => Promise<void>;
  flushSave: () => Promise<void>;

  saveAsTemplate: (name: string) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
  createPageFromTemplate: (templateId: string, parentId: string | null) => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
export const AUTOSAVE_DELAY_MS = 800;

/**
 * Lets the sync store debounce an auto-sync after a save. Imported lazily to avoid a static
 * workspace <-> sync cycle; the sync store decides whether the notebook is linked and the mode is on.
 */
function scheduleSyncAfterSave(notebookId: string | null): void {
  if (!notebookId) return;
  void import("./sync")
    .then(({ useSync }) => useSync.getState().scheduleAfterSave(notebookId))
    .catch(() => undefined);
}

function errorMessage(error: unknown): string {
  if (isPkmsError(error)) return `${error.message} [${error.code}]`;
  if (error instanceof Error) return error.message;
  return "Unexpected error";
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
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
  searchSeed: null,
  dialog: null,
  templates: [],
  compactPanel: null,
  rightPanelForcedOpen: false,
  inspectorTab: "index",

  async init() {
    const repo = getRepository();
    const settings = await repo.getSettings();
    const notebooks = await repo.listNotebooks({ includeArchived: true, includeTrashed: true });
    set({ settings, notebooks, ready: true });
    const active = notebooks.filter((n) => n.trashedAt === null && n.archivedAt === null);
    if (active.length > 0 && active[0]) {
      await get().selectNotebook(active[0].id);
    }
    await get().refreshTemplates();
  },

  async selectNotebook(id) {
    await get().flushSave();
    set({ selectedNotebookId: id, selectedItemId: null, doc: null, items: [], saveStatus: "idle" });
    if (id === null) return;
    const repo = getRepository();
    const items = await repo.listItems(id, { includeArchived: true, includeTrashed: true });
    set({ items });
    const firstPage = items.find((i) => i.kind === "page" && i.trashedAt === null && i.archivedAt === null);
    if (firstPage) await get().selectItem(firstPage.id);
  },

  async selectItem(id) {
    if (get().selectedItemId === id) return;
    await get().flushSave();
    if (id === null) {
      set({ selectedItemId: null, doc: null, saveStatus: "idle" });
      return;
    }
    const repo = getRepository();
    const item = await repo.getItem(id);
    if (item.kind !== "page") {
      set({ selectedItemId: id, doc: null, saveStatus: "idle" });
      return;
    }
    const record = await repo.getDoc(id);
    set({
      selectedItemId: id,
      doc: record?.doc ?? { type: "doc", content: [{ type: "paragraph" }] },
      saveStatus: "saved",
      saveError: null,
    });
  },

  async refreshNotebooks() {
    const notebooks = await getRepository().listNotebooks({ includeArchived: true, includeTrashed: true });
    set({ notebooks });
  },

  async refreshItems() {
    const { selectedNotebookId } = get();
    if (!selectedNotebookId) return;
    const items = await getRepository().listItems(selectedNotebookId, {
      includeArchived: true,
      includeTrashed: true,
    });
    set({ items });
  },

  async reloadCurrentDoc() {
    const id = get().selectedItemId;
    if (!id) return;
    set({ selectedItemId: null, doc: null, saveStatus: "idle" });
    await get().selectItem(id);
  },

  async refreshTemplates() {
    const templates = await getRepository().listTemplates();
    set({ templates });
  },

  notify(kind, message) {
    const id = newId();
    set((state) => ({ toasts: [...state.toasts, { id, kind, message }] }));
    setTimeout(() => get().dismissToast(id), kind === "error" ? 7000 : 3500);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setDialog(dialog) {
    set({ dialog });
  },

  setSearchOpen(open) {
    set({ searchOpen: open });
  },

  setSearchSeed(seed) {
    set({ searchSeed: seed });
  },

  setCompactPanel(panel) {
    set({ compactPanel: panel });
  },

  setRightPanelForcedOpen(open) {
    set({ rightPanelForcedOpen: open });
  },

  setInspectorTab(tab) {
    set({ inspectorTab: tab });
  },

  /** Onboarding: create a real notebook that showcases chapters, subchapters and pages. */
  async createSampleNotebook() {
    const repo = getRepository();
    const sample = buildSampleNotebook();
    const notebook = await repo.createNotebook({
      title: sample.title,
      description: sample.description,
      category: sample.category,
      color: sample.color,
      tags: sample.tags,
    });
    const createNodes = async (parentId: string | null, nodes: SampleNode[]): Promise<void> => {
      for (const node of nodes) {
        if (node.kind === "chapter") {
          const chapter = await repo.createItem({
            notebookId: notebook.id,
            parentId,
            kind: "chapter",
            title: node.title,
          });
          await createNodes(chapter.id, node.children);
        } else {
          const page = await repo.createItem({
            notebookId: notebook.id,
            parentId,
            kind: "page",
            title: node.title,
          });
          await repo.saveDoc(page.id, node.doc);
        }
      }
    };
    await createNodes(null, sample.chapters);
    await get().refreshNotebooks();
    await get().selectNotebook(notebook.id);
    get().notify("success", "Sample notebook created — explore chapters, subchapters and pages");
  },

  async updateSettings(patch) {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    const repo = getRepository();
    for (const key of Object.keys(patch) as (keyof Settings)[]) {
      await repo.setSetting(key, next[key]);
    }
  },

  /* ---------------------------- notebooks ---------------------------- */

  async createNotebook(input) {
    const notebook = await getRepository().createNotebook(input);
    await get().refreshNotebooks();
    await get().selectNotebook(notebook.id);
    get().notify("success", `Notebook "${notebook.title}" created`);
    return notebook;
  },

  async updateNotebook(id, patch) {
    await getRepository().updateNotebook(id, patch);
    await get().refreshNotebooks();
  },

  async duplicateNotebook(id) {
    const copy = await getRepository().duplicateNotebook(id);
    await get().refreshNotebooks();
    await get().selectNotebook(copy.id);
    get().notify("success", `Notebook duplicated as "${copy.title}"`);
  },

  async trashNotebook(id) {
    await get().flushSave();
    await getRepository().trashNotebook(id);
    await get().refreshNotebooks();
    const active = get().notebooks.filter((n) => n.trashedAt === null && n.archivedAt === null);
    await get().selectNotebook(active[0]?.id ?? null);
    get().notify("info", "Notebook moved to trash");
  },

  async restoreNotebook(id) {
    await getRepository().restoreNotebook(id);
    await get().refreshNotebooks();
    await get().selectNotebook(id);
    get().notify("success", "Notebook restored");
  },

  async purgeNotebook(id) {
    if (get().selectedNotebookId === id) {
      set({ selectedNotebookId: null, selectedItemId: null, doc: null, items: [] });
    }
    await getRepository().purgeNotebook(id);
    await get().refreshNotebooks();
    get().notify("info", "Notebook permanently deleted");
  },

  async setNotebookArchived(id, archived) {
    await get().flushSave();
    await getRepository().setNotebookArchived(id, archived);
    await get().refreshNotebooks();
    if (archived && get().selectedNotebookId === id) {
      const active = get().notebooks.filter((n) => n.trashedAt === null && n.archivedAt === null);
      await get().selectNotebook(active[0]?.id ?? null);
    }
    get().notify("info", archived ? "Notebook archived" : "Notebook unarchived");
  },

  async reorderNotebooks(ids) {
    await getRepository().reorderNotebooks(ids);
    await get().refreshNotebooks();
  },

  /* ------------------------------ items ------------------------------ */

  async createItem(input) {
    const item = await getRepository().createItem(input);
    await get().refreshItems();
    if (item.kind === "page") await get().selectItem(item.id);
    else set({ selectedItemId: item.id, doc: null });
    return item;
  },

  async updateItem(id, patch) {
    await getRepository().updateItem(id, patch);
    await get().refreshItems();
  },

  async duplicateItem(id) {
    const copy = await getRepository().duplicateItem(id);
    await get().refreshItems();
    if (copy.kind === "page") await get().selectItem(copy.id);
    get().notify("success", `Duplicated as "${copy.title}"`);
  },

  async trashItem(id) {
    if (get().selectedItemId === id) await get().flushSave();
    await getRepository().trashItem(id);
    await get().refreshItems();
    if (get().selectedItemId === id) {
      const first = get().items.find((i) => i.kind === "page" && i.trashedAt === null && i.archivedAt === null);
      await get().selectItem(first?.id ?? null);
    }
    get().notify("info", "Moved to trash");
  },

  async restoreItem(id) {
    await getRepository().restoreItem(id);
    await get().refreshItems();
    get().notify("success", "Restored");
  },

  async purgeItem(id) {
    await getRepository().purgeItem(id);
    await get().refreshItems();
    get().notify("info", "Permanently deleted");
  },

  async archiveItem(id, archived) {
    await getRepository().archiveItem(id, archived);
    await get().refreshItems();
    if (archived && get().selectedItemId === id) {
      const first = get().items.find((i) => i.kind === "page" && i.trashedAt === null && i.archivedAt === null);
      await get().selectItem(first?.id ?? null);
    }
    get().notify("info", archived ? "Archived" : "Unarchived");
  },

  async toggleFavorite(id, favorite) {
    await getRepository().setFavorite(id, favorite);
    await get().refreshItems();
  },

  async moveItem(id, target) {
    await getRepository().moveItem(id, target);
    await get().refreshItems();
    const selected = get().selectedNotebookId;
    const item = get().items.find((i) => i.id === id);
    if (item && item.notebookId !== selected) {
      await get().selectNotebook(item.notebookId);
    }
  },

  /* --------------------------- documents ----------------------------- */

  updateDoc(doc) {
    const { selectedItemId, selectedNotebookId } = get();
    if (!selectedItemId || !selectedNotebookId) return;
    set({ doc, saveStatus: "unsaved" });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void get().saveNow();
    }, AUTOSAVE_DELAY_MS);
  },

  async saveNow() {
    const { selectedItemId, selectedNotebookId, doc, saveStatus } = get();
    if (!selectedItemId || !doc) return;
    if (saveStatus === "saved" || saveStatus === "saving") return;
    set({ saveStatus: "saving", saveError: null });
    try {
      await getRepository().saveDoc(selectedItemId, doc);
      scheduleSyncAfterSave(selectedNotebookId);
      // The page may have changed while saving; only mark saved if it is still the same one.
      if (get().selectedItemId === selectedItemId) set({ saveStatus: "saved" });
    } catch (error) {
      const message = errorMessage(error);
      set({ saveStatus: "error", saveError: message });
      get().notify("error", `Save failed: ${message}`);
    }
  },

  async flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (get().saveStatus === "unsaved" || get().saveStatus === "error") {
      await get().saveNow();
    }
  },

  /* --------------------------- templates ----------------------------- */

  async saveAsTemplate(name) {
    const doc = get().doc;
    if (!doc) return;
    await getRepository().saveTemplate(name, doc);
    await get().refreshTemplates();
    get().notify("success", `Template "${name}" saved`);
  },

  async deleteTemplate(id) {
    await getRepository().deleteTemplate(id);
    await get().refreshTemplates();
  },

  async createPageFromTemplate(templateId, parentId) {
    const { selectedNotebookId, templates } = get();
    if (!selectedNotebookId) return;
    const template = templates.find((t) => t.id === templateId);
    if (!template) return;
    const repo = getRepository();
    // Write the template content before selecting the new page so the editor mounts with it.
    const page = await repo.createItem({
      notebookId: selectedNotebookId,
      parentId,
      kind: "page",
      title: template.name,
    });
    await repo.saveDoc(page.id, template.doc);
    await get().refreshItems();
    await get().selectItem(page.id);
    get().notify("success", `Page created from "${template.name}"`);
  },
}));

/** Exposed for tests: cancel pending autosave timer. */
export function cancelPendingAutosave(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}
