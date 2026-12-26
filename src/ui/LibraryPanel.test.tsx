import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setAssetRepositoryForTests, setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { AssetRepository } from "@/data/assets";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { cancelPendingAutosave, useWorkspace } from "@/state/workspace";
import { DialogHost } from "./Dialogs";
import { LibraryPanel } from "./LibraryPanel";

let db: PkmsDatabase;
let repo: PkmsRepository;

beforeEach(() => {
  db = createDatabase(`pkms-lib-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  setAssetRepositoryForTests(new AssetRepository(db));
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
});

afterEach(async () => {
  cancelPendingAutosave();
  setRepositoryForTests(null);
  setAssetRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("LibraryPanel", () => {
  it("shows a minimal empty library: header CTA only, no card, no orphan labels or filter", async () => {
    render(<LibraryPanel />);
    // The single focal CTA lives in the center pane; the library just offers its header action.
    expect(screen.getByRole("button", { name: /New notebook/i })).toBeInTheDocument();
    expect(screen.queryByText("Create your first notebook")).not.toBeInTheDocument();
    expect(screen.queryByText("Notebooks")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filter items in library")).not.toBeInTheDocument();
  });

  it("renders notebook → chapter → page and creates a page inside a chapter", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const chapter = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Ch1" });
    await repo.createItem({ notebookId: nb.id, parentId: chapter.id, kind: "page", title: "P1" });
    await useWorkspace.getState().init();

    render(<LibraryPanel />);

    expect(await screen.findByText("Linux")).toBeInTheDocument();
    expect(screen.getByText("Ch1")).toBeInTheDocument();
    expect(screen.getByText("P1")).toBeInTheDocument();
    // a notebook with items enables the filter and the section label
    expect(screen.getByLabelText("Filter items in library")).toBeInTheDocument();
    expect(screen.getByText("Notebooks")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("New page in Ch1"));
    await waitFor(() => {
      const kids = useWorkspace.getState().items.filter((i) => i.parentId === chapter.id);
      expect(kids).toHaveLength(2);
    });
    // the new page is selected and loaded in the store
    await waitFor(() => expect(useWorkspace.getState().selectedItemId).not.toBeNull());
  });

  it("asks for confirmation before moving an item to trash, then trashes it", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "P1" });
    await useWorkspace.getState().init();

    render(
      <>
        <LibraryPanel />
        <DialogHost />
      </>,
    );

    fireEvent.click(await screen.findByLabelText("Actions for P1"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to trash" }));

    // confirmation dialog, nothing deleted yet
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/Move "P1" to trash/);
    expect(useWorkspace.getState().items.find((i) => i.id === page.id)?.trashedAt).toBeNull();

    // cancel keeps the item
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(useWorkspace.getState().items.find((i) => i.id === page.id)?.trashedAt).toBeNull();

    // confirm trashes it
    fireEvent.click(screen.getByLabelText("Actions for P1"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to trash" }));
    const confirmButtons = await screen.findAllByRole("button", { name: "Move to trash" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1] as HTMLElement);
    await waitFor(() => {
      expect(useWorkspace.getState().items.find((i) => i.id === page.id)?.trashedAt).not.toBeNull();
    });
  });

  it("renames a page inline", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Old title" });
    await useWorkspace.getState().init();

    render(<LibraryPanel />);
    fireEvent.click(await screen.findByLabelText("Actions for Old title"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByLabelText("Item title");
    fireEvent.change(input, { target: { value: "New title" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(async () => {
      expect((await repo.getItem(page.id)).title).toBe("New title");
    });
  });

  it("auto-expands the active notebook path and marks the current page with aria-current", async () => {
    const nb = await repo.createNotebook({ title: "Docker" });
    const ch = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "UNIDAD 01" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: ch.id, kind: "page", title: "Introducción" });
    await useWorkspace.getState().init();

    render(<LibraryPanel />);
    expect(await screen.findByText("Introducción")).toBeInTheDocument();

    // A page selected from elsewhere (e.g. Ctrl+K) is marked as current.
    const row = screen.getByText("Introducción").closest('[role="row"]');
    expect(row).toHaveAttribute("aria-current", "page");

    // Collapsing the chapter hides the page; navigating away and back to the page re-expands it.
    fireEvent.click(screen.getByLabelText("Collapse chapter"));
    expect(screen.queryByText("Introducción")).not.toBeInTheDocument();

    await act(async () => {
      await useWorkspace.getState().selectItem(null);
    });
    await act(async () => {
      await useWorkspace.getState().selectItem(page.id);
    });
    expect(await screen.findByText("Introducción")).toBeInTheDocument();
    expect(screen.getByText("Introducción").closest('[role="row"]')).toHaveAttribute("aria-current", "page");
  });

  it("lists tags with counts in a collapsible Tags section; clicking one opens tag search", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Kernel", tags: ["linux"] });
    await useWorkspace.getState().init();

    render(<LibraryPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /^Tags \(1\)/ }));
    fireEvent.click(await screen.findByRole("button", { name: "#linux (1)" }));

    expect(useWorkspace.getState().searchSeed).toBe("tag:linux");
    expect(useWorkspace.getState().searchOpen).toBe(true);
  });

  it("hides the Tags section when no live item or notebook has tags", async () => {
    await repo.createNotebook({ title: "Plain" });
    await useWorkspace.getState().init();

    render(<LibraryPanel />);
    await screen.findByText("Notebooks");
    expect(screen.queryByRole("button", { name: /^Tags \(/ })).not.toBeInTheDocument();
  });
});
