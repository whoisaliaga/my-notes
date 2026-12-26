import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { DEFAULT_SETTINGS, type Notebook } from "@/domain/types";
import { useSync, type NotebookSyncState } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { InMemoryGitHubTransport } from "@/sync/memoryTransport";
import { MemoryTokenStore } from "@/sync/tokenStore";
import { setSyncDepsForTests } from "@/sync/transportFactory";
import { InspectorPanel } from "./InspectorPanel";

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;

function resetSyncStore(): void {
  useSync.getState().disposeTimers();
  useSync.setState({
    token: null,
    login: null,
    connecting: false,
    deviceFlow: null,
    authError: null,
    autoSyncMode: "manual",
    syncIntervalMinutes: 5,
    byNotebook: {},
  });
}

function setWorkspace(notebooks: Notebook[], selectedNotebookId: string | null): void {
  useWorkspace.setState({
    ready: true,
    settings: DEFAULT_SETTINGS,
    notebooks,
    selectedNotebookId,
    items: [],
    selectedItemId: null,
    doc: null,
    inspectorTab: "index",
    toasts: [],
    dialog: null,
    templates: [],
  });
}

async function linkedNotebook(): Promise<Notebook> {
  const nb = await repo.createNotebook({ title: "Linux" });
  return repo.setNotebookSync(nb.id, {
    owner: "octocat",
    repo: "notes",
    branch: "main",
    path: "linux",
    publicPublishConfirmed: false,
    lastSyncedAt: null,
    lastCommitSha: null,
  });
}

function seedPhase(notebookId: string, patch: Partial<NotebookSyncState>): void {
  useSync.setState({
    byNotebook: {
      [notebookId]: {
        phase: "idle",
        lastSyncedAt: null,
        lastCommitSha: null,
        pendingOutbox: 0,
        conflictCount: 0,
        lastReport: null,
        error: null,
        ...patch,
      },
    },
  });
}

beforeEach(() => {
  db = createDatabase(`pkms-inspector-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  transport = new InMemoryGitHubTransport();
  transport.authorize("tok-1", "octocat");
  setSyncDepsForTests({ transport, tokenStore: new MemoryTokenStore(), clientId: "cid", sleep: async () => undefined });
  resetSyncStore();
});

afterEach(async () => {
  // Unmount first, then let the mount-time status refresh finish before the database closes.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 50));
  resetSyncStore();
  setSyncDepsForTests(null);
  setRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("InspectorPanel: page export", () => {
  it("Export… in the Properties tab opens the export dialog for the open page", async () => {
    const nb = await repo.createNotebook({ title: "Local" });
    const page = await repo.createItem({ notebookId: nb.id, kind: "page", title: "Lecture" });
    setWorkspace([nb], nb.id);
    useWorkspace.setState({ items: [page], selectedItemId: page.id, doc: { type: "doc", content: [] }, inspectorTab: "props" });
    render(<InspectorPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Export…" }));
    expect(useWorkspace.getState().dialog).toEqual({ kind: "export", notebookId: nb.id, itemId: page.id });
  });
});

describe("InspectorPanel: GitHub sync card", () => {
  it("shows the compact local-only badge for an unlinked notebook, with a Connect action when signed out", async () => {
    const nb = await repo.createNotebook({ title: "Local" });
    setWorkspace([nb], nb.id);
    render(<InspectorPanel />);

    expect(screen.getByText("Offline · Local only")).toHaveAttribute(
      "title",
      "Not linked to GitHub. Everything is stored on this device and works offline.",
    );
    expect(screen.getByRole("button", { name: "Connect GitHub…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sync now" })).not.toBeInTheDocument();
  });

  it("shows the linked repository, the sync button and the status badge for the current phase", async () => {
    const nb = await linkedNotebook();
    setWorkspace([nb], nb.id);
    useSync.setState({ token: { token: "tok-1", login: "octocat" }, login: "octocat" });
    seedPhase(nb.id, {
      phase: "synced",
      lastSyncedAt: Date.UTC(2024, 0, 2, 10, 0),
      lastReport: { pushed: 2, pulled: 1, deleted: 0, assetsPulled: 1, lossy: ["embedded font"] },
    });
    render(<InspectorPanel />);

    expect(screen.getByText("octocat/notes · main")).toBeInTheDocument();
    expect(screen.getByText("● Synced")).toBeInTheDocument();
    expect(screen.getByText("Last run: ↑2 ↓1 1 asset")).toHaveAttribute("title", "1 not fully preserved: embedded font");
    expect(screen.getByRole("button", { name: "Sync now" })).toBeEnabled();
  });

  it("disables Sync now with an explanation when GitHub is not connected", async () => {
    const nb = await linkedNotebook();
    setWorkspace([nb], nb.id);
    render(<InspectorPanel />);
    const button = screen.getByRole("button", { name: "Sync now" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Connect GitHub first");
  });

  it("Sync now runs the real sync through the transport and reports the synced phase", async () => {
    await transport.seedRepo({ owner: "octocat", repo: "notes", private: true });
    const nb = await linkedNotebook();
    setWorkspace([nb], nb.id);
    useSync.setState({ token: { token: "tok-1", login: "octocat" }, login: "octocat" });
    render(<InspectorPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Sync now" }));

    await waitFor(() => expect(screen.getByText("● Synced")).toBeInTheDocument());
    expect(useSync.getState().byNotebook[nb.id]?.phase).toBe("synced");
    expect(transport.commitCount("octocat", "notes")).toBeGreaterThan(0);
  });

  it("opens the conflicts dialog from the conflicts button and the history dialog from History…", async () => {
    const nb = await linkedNotebook();
    setWorkspace([nb], nb.id);
    useSync.setState({ token: { token: "tok-1", login: "octocat" }, login: "octocat" });
    seedPhase(nb.id, { phase: "synced", conflictCount: 2 });
    render(<InspectorPanel />);

    fireEvent.click(screen.getByRole("button", { name: "Resolve conflicts (2)" }));
    expect(useWorkspace.getState().dialog).toEqual({ kind: "conflicts", notebookId: nb.id });

    fireEvent.click(screen.getByRole("button", { name: "History…" }));
    expect(useWorkspace.getState().dialog).toEqual({ kind: "history", notebookId: nb.id });
  });

  it("offers Confirm & sync when the repository needs public confirmation", async () => {
    const nb = await linkedNotebook();
    setWorkspace([nb], nb.id);
    useSync.setState({ token: { token: "tok-1", login: "octocat" }, login: "octocat" });
    seedPhase(nb.id, { phase: "needs-public-confirmation" });
    render(<InspectorPanel />);
    expect(screen.getByText("Needs public confirmation")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm & sync" })).toBeInTheDocument();
  });
});
