import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { DEFAULT_SETTINGS } from "@/domain/types";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import type { DevicePollResult } from "@/sync/githubTransport";
import { InMemoryGitHubTransport } from "@/sync/memoryTransport";
import { MemoryTokenStore } from "@/sync/tokenStore";
import { setSyncDepsForTests } from "@/sync/transportFactory";
import { CLIENT_ID_MISSING_MESSAGE } from "@/sync/auth";
import { GitHubDialog } from "./GitHubDialog";

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;
let tokenStore: MemoryTokenStore;

/** Keeps the device flow pending forever so the connecting state stays visible. */
class PendingTransport extends InMemoryGitHubTransport {
  async pollAccessToken(): Promise<DevicePollResult> {
    return { error: "authorization_pending" };
  }
}

function resetSyncStore(): void {
  useSync.getState().cancelConnect();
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

async function refreshWorkspace(selectedNotebookId: string | null): Promise<void> {
  await useWorkspace.getState().refreshNotebooks();
  useWorkspace.setState({ selectedNotebookId });
}

/** Seeds a stored token, two repos, and renders the dialog in the connected state. */
async function renderConnected(): Promise<void> {
  transport.authorize("tok-1", "octocat");
  await tokenStore.set({ token: "tok-1", login: "octocat" });
  await transport.seedRepo({ owner: "octocat", repo: "notes", private: true });
  await transport.seedRepo({ owner: "octocat", repo: "site", private: false });
  render(<GitHubDialog />);
  await screen.findByText("@octocat");
  await screen.findByText("octocat/notes");
}

function rowFor(name: string): HTMLElement {
  const row = screen.getByText(name).closest("li");
  if (!row) throw new Error(`no row for ${name}`);
  return row as HTMLElement;
}

beforeEach(() => {
  db = createDatabase(`pkms-github-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  transport = new InMemoryGitHubTransport();
  tokenStore = new MemoryTokenStore();
  setSyncDepsForTests({
    transport,
    tokenStore,
    clientId: "cid",
    sleep: async () => undefined,
  });
  resetSyncStore();
  useWorkspace.setState({
    ready: true,
    settings: DEFAULT_SETTINGS,
    notebooks: [],
    selectedNotebookId: null,
    items: [],
    selectedItemId: null,
    doc: null,
    toasts: [],
    dialog: { kind: "github" },
    templates: [],
  });
});

afterEach(async () => {
  resetSyncStore();
  setSyncDepsForTests(null);
  setRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("GitHubDialog: disconnected", () => {
  it("shows the Connect button, then the device code and verification link while connecting; Cancel stops it", async () => {
    setSyncDepsForTests({ transport: new PendingTransport(), tokenStore, clientId: "cid", sleep: () => new Promise(() => undefined) });
    render(<GitHubDialog />);
    expect(screen.getByRole("dialog", { name: "GitHub" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Include private repositories/ })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Connect with GitHub" }));

    expect(await screen.findByText("ABCD-1234")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open GitHub and enter this code" });
    expect(link).toHaveAttribute("href", "https://github.com/login/device");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Waiting for authorization…")).toBeInTheDocument();
    expect(useSync.getState().connecting).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Connect with GitHub" })).toBeInTheDocument());
    expect(useSync.getState().connecting).toBe(false);
    expect(useSync.getState().token).toBeNull();
  });

  it("shows the missing client id message as an alert instead of connecting", async () => {
    setSyncDepsForTests({ clientId: "" });
    render(<GitHubDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Connect with GitHub" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(CLIENT_ID_MISSING_MESSAGE);
    expect(useSync.getState().connecting).toBe(false);
  });
});

describe("GitHubDialog: connected", () => {
  it("lists repositories, links the selected notebook with the chosen branch and folder, and creates private repos by default", async () => {
    const nb = await repo.createNotebook({ title: "Linux Notes" });
    await refreshWorkspace(nb.id);
    await renderConnected();

    // Public repo shows the warning once expanded; private repo does not.
    fireEvent.click(within(rowFor("octocat/site")).getByRole("button", { name: "Select" }));
    expect(
      screen.getByText("This repository is public — you will be asked to confirm before publishing content."),
    ).toBeInTheDocument();
    fireEvent.click(within(rowFor("octocat/site")).getByRole("button", { name: "Select" }));

    const row = rowFor("octocat/notes");
    fireEvent.click(within(row).getByRole("button", { name: "Select" }));
    expect(within(row).getByLabelText("Notebook")).toHaveValue(nb.id);
    expect(within(row).getByLabelText("Branch")).toHaveValue("main");
    expect(within(row).getByLabelText("Folder")).toHaveValue("linux-notes");

    fireEvent.change(within(row).getByLabelText("Folder"), { target: { value: "notes/linux" } });
    fireEvent.click(within(row).getByRole("button", { name: "Link notebook" }));

    await waitFor(async () => {
      const stored = await repo.getNotebook(nb.id);
      expect(stored.sync).toMatchObject({
        owner: "octocat",
        repo: "notes",
        branch: "main",
        path: "notes/linux",
        publicPublishConfirmed: false,
      });
    });

    // Create repository: private is checked by default and the request is sent as private.
    fireEvent.click(screen.getByRole("button", { name: "Create repository" }));
    expect(screen.getByLabelText("Private")).toBeChecked();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "new-notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(async () => {
      const privateRepos = await transport.listRepos("tok-1", { visibility: "private" });
      expect(privateRepos.map((r) => r.repo)).toContain("new-notes");
    });
  });

  it("rejects an invalid repository name without calling the transport", async () => {
    await renderConnected();
    fireEvent.click(screen.getByRole("button", { name: "Create repository" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "bad name/with slash" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Use 1–100 letters");
    expect(await transport.listRepos("tok-1", { visibility: "all" })).toHaveLength(2);
  });

  it("rejects an unsafe folder path and keeps the notebook unlinked", async () => {
    const nb = await repo.createNotebook({ title: "Linux Notes" });
    await refreshWorkspace(nb.id);
    await renderConnected();
    const row = rowFor("octocat/notes");
    fireEvent.click(within(row).getByRole("button", { name: "Select" }));
    fireEvent.change(within(row).getByLabelText("Folder"), { target: { value: "../escape" } });
    fireEvent.click(within(row).getByRole("button", { name: "Link notebook" }));
    expect(await within(row).findByRole("alert")).toHaveTextContent("Folder path must be relative");
    expect((await repo.getNotebook(nb.id)).sync).toBeNull();
  });

  it("shows the connected login and signs out back to the disconnected state", async () => {
    await renderConnected();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Connect with GitHub" })).toBeInTheDocument());
    expect(useSync.getState().token).toBeNull();
  });
});

describe("GitHubDialog: unlink", () => {
  it("removes the link from a linked notebook", async () => {
    const nb = await repo.createNotebook({ title: "Linux Notes" });
    await repo.setNotebookSync(nb.id, {
      owner: "octocat",
      repo: "notes",
      branch: "main",
      path: "linux-notes",
      publicPublishConfirmed: true,
      lastSyncedAt: null,
      lastCommitSha: null,
    });
    await refreshWorkspace(nb.id);
    await renderConnected();

    const row = rowFor("octocat/notes");
    fireEvent.click(within(row).getByRole("button", { name: "Select" }));
    expect(within(row).getByLabelText("Folder")).toHaveValue("linux-notes");
    fireEvent.click(within(row).getByRole("button", { name: "Unlink" }));

    await waitFor(async () => expect((await repo.getNotebook(nb.id)).sync).toBeNull());
    await waitFor(() => expect(within(rowFor("octocat/notes")).queryByRole("button", { name: "Unlink" })).toBeNull());
  });
});

describe("GitHubDialog: import from repository", () => {
  const notebookFixture = JSON.stringify({
    schemaVersion: 1,
    id: "remote-nb",
    title: "Remote Book",
    description: "",
    category: null,
    color: "#2563eb",
    logo: { type: "icon", name: "book-open" },
    tags: [],
    items: [
      { id: "ch-1", kind: "chapter", parentId: null, title: "Intro", order: 1, icon: null, tags: [], favorite: false, archived: false, path: "chapters/01-intro" },
      { id: "pg-1", kind: "page", parentId: "ch-1", title: "Welcome", order: 1, icon: null, tags: [], favorite: false, archived: false, path: "chapters/01-intro/welcome" },
    ],
  });
  const pageFixture = JSON.stringify({
    schemaVersion: 1,
    id: "pg-1",
    title: "Welcome",
    tags: [],
    hash: "",
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] },
  });

  it("imports the notebook from the selected repository, selects it and closes the dialog", async () => {
    await renderConnected();
    await transport.seedFile({ owner: "octocat", repo: "notes", path: "notebook.json", content: notebookFixture, message: "seed" });
    await transport.seedFile({
      owner: "octocat",
      repo: "notes",
      path: "chapters/01-intro/welcome.json",
      content: pageFixture,
      message: "seed",
    });

    const section = screen.getByRole("region", { name: "Import from repository" });
    expect(within(section).getByRole("heading", { name: "Import a notebook from a repository" })).toBeInTheDocument();
    fireEvent.change(within(section).getByLabelText("Repository to import"), { target: { value: "octocat/notes" } });
    expect(within(section).getByLabelText("Import branch")).toHaveValue("main");
    expect(within(section).getByLabelText("Import folder")).toHaveValue("");
    fireEvent.click(within(section).getByRole("button", { name: "Import notebook" }));

    await waitFor(() => expect(useWorkspace.getState().dialog).toBeNull());
    const imported = await repo.listNotebooks();
    expect(imported.map((n) => n.title)).toEqual(["Remote Book"]);
    const importedId = imported[0]?.id;
    expect(useWorkspace.getState().notebooks.map((n) => n.id)).toEqual([importedId]);
    expect(useWorkspace.getState().selectedNotebookId).toBe(importedId);
    expect(useWorkspace.getState().toasts.map((t) => t.message)).toContain('Imported notebook "Remote Book" (1 page)');
  });

  it("shows the import error inline and keeps the dialog open when the repository has no notebook.json", async () => {
    await renderConnected();
    await transport.seedFile({ owner: "octocat", repo: "notes", path: "README.md", content: "# Notes\n", message: "md" });
    const section = screen.getByRole("region", { name: "Import from repository" });
    fireEvent.change(within(section).getByLabelText("Repository to import"), { target: { value: "octocat/notes" } });
    fireEvent.click(within(section).getByRole("button", { name: "Import notebook" }));

    expect(await within(section).findByRole("alert")).toHaveTextContent(
      "Repository has no notebook.json — Markdown-only import is not supported yet",
    );
    expect(useWorkspace.getState().dialog).toEqual({ kind: "github" });
    expect(await repo.listNotebooks()).toHaveLength(0);
  });

  it("rejects an unsafe import folder without calling the transport", async () => {
    await renderConnected();
    const section = screen.getByRole("region", { name: "Import from repository" });
    fireEvent.change(within(section).getByLabelText("Import folder"), { target: { value: "../escape" } });
    fireEvent.click(within(section).getByRole("button", { name: "Import notebook" }));
    expect(await within(section).findByRole("alert")).toHaveTextContent("Folder path must be relative");
    expect(await repo.listNotebooks()).toHaveLength(0);
  });
});
