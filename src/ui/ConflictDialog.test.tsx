import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setRepositoryForTests } from "@/data/clientRepos";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { plainTextFromDoc } from "@/domain/text";
import type { DocNode } from "@/domain/types";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { InMemoryGitHubTransport } from "@/sync/memoryTransport";
import { MemoryTokenStore } from "@/sync/tokenStore";
import { setSyncDepsForTests } from "@/sync/transportFactory";
import { ConflictDialog } from "./ConflictDialog";

const OWNER = "octocat";
const REPO = "notes";

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;

function textDoc(text: string): DocNode {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function seedLinkedNotebook(): Promise<{ notebookId: string; pageId: string }> {
  await transport.seedRepo({ owner: OWNER, repo: REPO, private: true });
  const nb = await repo.createNotebook({ title: "Linux" });
  const chapter = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Intro" });
  const page = await repo.createItem({ notebookId: nb.id, parentId: chapter.id, kind: "page", title: "Apuntes" });
  await repo.saveDoc(page.id, textDoc("hola mundo"));
  await repo.setNotebookSync(nb.id, {
    owner: OWNER,
    repo: REPO,
    branch: "main",
    path: "",
    publicPublishConfirmed: false,
    lastSyncedAt: null,
    lastCommitSha: null,
  });
  return { notebookId: nb.id, pageId: page.id };
}

/** Syncs once, edits the page locally and remotely, syncs again: leaves one page conflict in the db. */
async function makePageConflict(notebookId: string, pageId: string): Promise<void> {
  await useSync.getState().syncNow(notebookId);
  await repo.saveDoc(pageId, textDoc("local edit"));
  const pageFile = transport.listAllFiles(OWNER, REPO).find((p) => p.endsWith(".json") && p !== "notebook.json");
  if (!pageFile) throw new Error("page json missing from fake repo");
  const remote = JSON.parse(transport.readText(OWNER, REPO, "main", pageFile) ?? "{}") as Record<string, unknown>;
  remote.doc = textDoc("remote edit");
  await transport.remoteEdit({ owner: OWNER, repo: REPO, path: pageFile, content: JSON.stringify(remote), message: "remote" });
  await useSync.getState().syncNow(notebookId);
  expect(await db.conflicts.count()).toBe(1);
}

beforeEach(() => {
  db = createDatabase(`pkms-conflicts-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  transport = new InMemoryGitHubTransport();
  transport.authorize("tok-1", OWNER);
  setSyncDepsForTests({ transport, tokenStore: new MemoryTokenStore(), clientId: "cid", sleep: async () => undefined });
  useSync.getState().disposeTimers();
  useSync.setState({
    token: { token: "tok-1", login: OWNER },
    login: OWNER,
    connecting: false,
    deviceFlow: null,
    authError: null,
    autoSyncMode: "manual",
    syncIntervalMinutes: 5,
    byNotebook: {},
  });
  useWorkspace.setState({ ready: true, toasts: [], dialog: null, doc: null, selectedItemId: null, selectedNotebookId: null });
});

afterEach(async () => {
  useSync.getState().disposeTimers();
  useSync.setState({ token: null, login: null, byNotebook: {} });
  setSyncDepsForTests(null);
  setRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("ConflictDialog: page conflicts", () => {
  it("shows local and remote previews; Use remote replaces the local page and refreshes the open editor", async () => {
    const { notebookId, pageId } = await seedLinkedNotebook();
    await makePageConflict(notebookId, pageId);
    await useWorkspace.getState().selectNotebook(notebookId);
    expect(useWorkspace.getState().selectedItemId).toBe(pageId);

    render(<ConflictDialog notebookId={notebookId} />);
    expect(await screen.findByRole("heading", { name: "Apuntes" })).toBeInTheDocument();
    expect(screen.getByText("Intro")).toBeInTheDocument();
    expect(screen.getByText("local edit")).toBeInTheDocument();
    expect(screen.getByText("remote edit")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use remote" }));

    await waitFor(async () => expect(await db.conflicts.count()).toBe(0));
    const stored = await repo.getDoc(pageId);
    expect(stored && plainTextFromDoc(stored.doc)).toBe("remote edit");
    await waitFor(() => expect(useWorkspace.getState().doc && plainTextFromDoc(useWorkspace.getState().doc!)).toBe("remote edit"));
    expect(await screen.findByText("No conflicts")).toBeInTheDocument();
    expect(useSync.getState().byNotebook[notebookId]?.conflictCount).toBe(0);
  });

  it("Keep both keeps the local page and adds the remote version as a conflict copy", async () => {
    const { notebookId, pageId } = await seedLinkedNotebook();
    await makePageConflict(notebookId, pageId);

    render(<ConflictDialog notebookId={notebookId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep both" }));

    await waitFor(async () => expect(await db.conflicts.count()).toBe(0));
    const items = await repo.listItems(notebookId);
    const copy = items.find((i) => /^Apuntes \(conflict \d{4}-\d{2}-\d{2} \d{2}-\d{2}\)$/.test(i.title));
    expect(copy).toBeDefined();
    const copyDoc = copy ? await repo.getDoc(copy.id) : null;
    expect(copyDoc && plainTextFromDoc(copyDoc.doc)).toBe("remote edit");
    const local = await repo.getDoc(pageId);
    expect(local && plainTextFromDoc(local.doc)).toBe("local edit");
  });

  it("disables every action and shows the connect message when GitHub is not connected", async () => {
    const { notebookId, pageId } = await seedLinkedNotebook();
    await makePageConflict(notebookId, pageId);
    useSync.setState({ token: null });

    render(<ConflictDialog notebookId={notebookId} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Connect GitHub to resolve conflicts.");
    expect(await screen.findByRole("button", { name: "Keep local" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Use remote" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep both" })).toBeDisabled();
    expect(await db.conflicts.count()).toBe(1);
  });
});

describe("ConflictDialog: notebook metadata conflicts", () => {
  it("shows only Keep local and Use remote for a notebook.json conflict", async () => {
    const nb = await repo.createNotebook({ title: "Linux" });
    await db.conflicts.put({
      id: "conflict-notebook",
      notebookId: nb.id,
      itemId: "notebook",
      localHash: "local-hash",
      remoteHash: "remote-hash",
      baseHash: null,
      remoteDoc: null,
      remoteItem: null,
      remoteNotebook: {
        schemaVersion: 2,
        id: nb.id,
        title: "Remote title",
        description: "",
        category: null,
        color: "#000000",
        logo: {},
        tags: [],
        items: [],
      },
      createdAt: Date.now(),
    });

    render(<ConflictDialog notebookId={nb.id} />);
    const heading = await screen.findByText("Notebook structure (notebook.json)");
    const row = heading.closest("li") as HTMLElement;
    expect(row).not.toBeNull();
    expect(within(row).getByRole("button", { name: "Keep local" })).toBeEnabled();
    expect(within(row).getByRole("button", { name: "Use remote" })).toBeEnabled();
    expect(within(row).queryByRole("button", { name: "Keep both" })).toBeNull();
    expect(within(row).getByText(/Remote title/)).toBeInTheDocument();
  });
});
