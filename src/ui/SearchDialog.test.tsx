import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AssetRepository } from "@/data/assets";
import { setAssetRepositoryForTests, setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { SearchDialog } from "./SearchDialog";

let db: PkmsDatabase;
let repo: PkmsRepository;

beforeEach(() => {
  db = createDatabase(`pkms-search-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  setAssetRepositoryForTests(new AssetRepository(db));
  useWorkspace.setState({
    ready: true,
    settings: DEFAULT_SETTINGS,
    notebooks: [],
    selectedNotebookId: null,
    items: [],
    selectedItemId: null,
    doc: null,
    saveStatus: "idle",
    saveError: null,
    toasts: [],
    searchOpen: true,
    dialog: null,
    templates: [],
    compactPanel: null,
    rightPanelForcedOpen: false,
  });
});

afterEach(async () => {
  setRepositoryForTests(null);
  setAssetRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("SearchDialog (command palette)", () => {
  it("lists quick actions when the query is empty and runs them", async () => {
    render(<SearchDialog />);
    expect(screen.getByRole("button", { name: /New notebook/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Create a sample notebook/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Theme: dark/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Theme: dark/ }));
    expect(useWorkspace.getState().searchOpen).toBe(false);
    await waitFor(async () => {
      expect(useWorkspace.getState().settings.theme).toBe("dark");
      expect((await repo.getSettings()).theme).toBe("dark");
    });
  });

  it("opens the New notebook dialog from the palette", async () => {
    render(<SearchDialog />);
    fireEvent.click(screen.getByRole("button", { name: /^New notebook/ }));
    expect(useWorkspace.getState().searchOpen).toBe(false);
    expect(useWorkspace.getState().dialog).toEqual({ kind: "notebook" });
  });

  it("filters commands as the user types and shows an empty state", async () => {
    render(<SearchDialog />);
    const input = screen.getByLabelText("Search notes or run a command");
    fireEvent.change(input, { target: { value: "theme" } });
    expect(screen.getByRole("button", { name: /Theme: light/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^New notebook/ })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "zzzzz-no-match" } });
    await waitFor(() => expect(screen.getByText(/No results for/)).toBeInTheDocument(), { timeout: 2000 });
  });

  it("finds notes by content and opens them", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Apuntes" });
    await repo.saveDoc(page.id, {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "El kernel gestiona procesos" }] }],
    });
    useWorkspace.setState({ notebooks: [nb] });
    await useWorkspace.getState().selectNotebook(nb.id);
    // Deselect without touching the DB so clicking the hit is what re-selects the page.
    useWorkspace.setState({ selectedItemId: null, doc: null });

    render(<SearchDialog />);
    const input = screen.getByLabelText("Search notes or run a command");
    fireEvent.change(input, { target: { value: "kernel" } });
    const hitButton = await screen.findByRole("button", { name: /Apuntes/ });
    fireEvent.click(hitButton);
    await waitFor(() => expect(useWorkspace.getState().selectedItemId).toBe(page.id));
    expect(useWorkspace.getState().searchOpen).toBe(false);
  });

  it("pre-fills the query from searchSeed once and shows its results", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Kernel notes", tags: ["linux"] });
    useWorkspace.setState({ searchSeed: "tag:linux" });

    render(<SearchDialog />);
    const input = screen.getByLabelText("Search notes or run a command") as HTMLInputElement;
    expect(input.value).toBe("tag:linux");
    expect(useWorkspace.getState().searchSeed).toBeNull();
    expect(await screen.findByRole("button", { name: /Kernel notes/ })).toBeInTheDocument();
  });

  it("shows tag chips and filtered results for tag: tokens, and hides actions meanwhile", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Kernel notes", tags: ["linux"] });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Cooking notes", tags: ["food"] });

    render(<SearchDialog />);
    fireEvent.change(screen.getByLabelText("Search notes or run a command"), { target: { value: "tag:linux" } });

    expect(within(screen.getByLabelText("Active search filters")).getByText("tag: linux")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Kernel notes/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cooking notes/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New notebook/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Actions")).not.toBeInTheDocument();
  });
});
