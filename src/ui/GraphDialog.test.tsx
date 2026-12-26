import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import type { DocNode } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { GraphDialog } from "./GraphDialog";

let db: PkmsDatabase;
let repo: PkmsRepository;

function linkDoc(targetItemId: string, label: string): DocNode {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "wikiLink", attrs: { targetItemId, label } }] }],
  };
}

function pageNodes(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('g[role="button"]'));
}

async function openGraph(notebookId: string | null): Promise<HTMLElement> {
  const notebooks = await repo.listNotebooks({ includeArchived: true, includeTrashed: true });
  useWorkspace.setState({
    notebooks,
    selectedNotebookId: notebookId,
    selectedItemId: null,
    items: [],
    doc: null,
    dialog: { kind: "graph" },
  });
  const { container } = render(<GraphDialog />);
  await waitFor(() => expect(screen.queryByText("Building graph…")).toBeNull());
  return container;
}

beforeEach(() => {
  db = createDatabase(`pkms-graph-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  useWorkspace.setState({ ready: true, toasts: [], dialog: null, doc: null, selectedItemId: null, selectedNotebookId: null });
});

afterEach(async () => {
  setRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("GraphDialog", () => {
  it("renders the svg with two page nodes and one link, with counters", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const a = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Alpha" });
    const b = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Beta" });
    await repo.saveDoc(a.id, linkDoc(b.id, "Beta"));
    expect(await db.links.count()).toBe(1);

    const container = await openGraph(nb.id);

    expect(screen.getByRole("img", { name: "Knowledge graph" })).toBeInTheDocument();
    expect(pageNodes(container)).toHaveLength(2);
    expect(container.querySelectorAll('svg[role="img"] line')).toHaveLength(1);
    expect(screen.getByText("2 pages · 1 links")).toBeInTheDocument();
  });

  it("clicking a node selects that page and closes the dialog", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const a = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Alpha" });
    const b = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Beta" });
    await repo.saveDoc(a.id, linkDoc(b.id, "Beta"));

    await openGraph(nb.id);
    fireEvent.click(screen.getByRole("button", { name: "Open page Beta" }));

    await waitFor(() => expect(useWorkspace.getState().dialog).toBeNull());
    expect(useWorkspace.getState().selectedItemId).toBe(b.id);
    expect(useWorkspace.getState().selectedNotebookId).toBe(nb.id);
  });

  it("shows the empty state when the library has no pages", async () => {
    const nb = await repo.createNotebook({ title: "Vacía" });
    await openGraph(nb.id);
    expect(screen.getByText("Create pages to see the graph.")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Knowledge graph" })).toBeNull();
  });

  it("shows isolated pages with a hint when no links exist yet", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Solo" });
    const container = await openGraph(nb.id);
    expect(pageNodes(container)).toHaveLength(1);
    expect(screen.getByText("0 links", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/No page links yet/)).toBeInTheDocument();
  });

  it("filters the visible nodes by tag", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    const tagged = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Tagged" });
    await repo.createItem({ notebookId: nb.id, kind: "page", title: "Plain" });
    await repo.updateItem(tagged.id, { tags: ["redes"] });

    const container = await openGraph(nb.id);
    expect(pageNodes(container)).toHaveLength(2);

    const tagSelect = screen.getByRole("combobox", { name: "Filter by tag" });
    expect(within(tagSelect).getByRole("option", { name: "redes" })).toBeInTheDocument();
    fireEvent.change(tagSelect, { target: { value: "redes" } });

    expect(pageNodes(container)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Open page Tagged" })).toBeInTheDocument();
    expect(screen.getByText("1 pages · 0 links")).toBeInTheDocument();
  });
});
