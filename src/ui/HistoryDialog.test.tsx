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
import { HistoryDialog } from "./HistoryDialog";

const OWNER = "octocat";
const REPO = "notes";

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;

function textDoc(text: string): DocNode {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

function pageFileOf(): string {
  const file = transport.listAllFiles(OWNER, REPO).find((p) => p.endsWith(".json") && p !== "notebook.json");
  if (!file) throw new Error("page json missing from fake repo");
  return file;
}

beforeEach(() => {
  db = createDatabase(`pkms-history-${Date.now()}-${Math.random().toString(36).slice(2)}`);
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

describe("HistoryDialog", () => {
  it("lists pushed versions and restores a page to an older commit as a new pushed commit", async () => {
    await transport.seedRepo({ owner: OWNER, repo: REPO, private: true });
    const nb = await repo.createNotebook({ title: "Linux" });
    const chapter = await repo.createItem({ notebookId: nb.id, kind: "chapter", title: "Intro" });
    const page = await repo.createItem({ notebookId: nb.id, parentId: chapter.id, kind: "page", title: "Apuntes" });
    await repo.saveDoc(page.id, textDoc("first version"));
    await repo.setNotebookSync(nb.id, {
      owner: OWNER,
      repo: REPO,
      branch: "main",
      path: "",
      publicPublishConfirmed: false,
      lastSyncedAt: null,
      lastCommitSha: null,
    });
    await useSync.getState().syncNow(nb.id);
    // The commit that holds "first version" in a complete notebook snapshot (the last commit of that sync).
    const firstSha = useSync.getState().byNotebook[nb.id]?.lastCommitSha;
    if (!firstSha) throw new Error("first sync produced no commit");
    await repo.saveDoc(page.id, textDoc("second version"));
    await useSync.getState().syncNow(nb.id);

    const history = await transport.listCommits("tok-1", { owner: OWNER, repo: REPO, branch: "main" }, "", 30);
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history.some((c) => c.sha === firstSha)).toBe(true);
    const sha7 = firstSha.slice(0, 7);

    await useWorkspace.getState().selectNotebook(nb.id);
    const revisionBefore = (await repo.getDoc(page.id))?.revision ?? 0;
    const commitsBefore = transport.commitCount(OWNER, REPO);

    render(<HistoryDialog notebookId={nb.id} />);
    expect(await screen.findByText(sha7)).toBeInTheDocument();
    expect(screen.getByLabelText("Page")).toHaveValue(page.id);
    for (const commit of history) {
      expect(screen.getByText(commit.sha.slice(0, 7))).toBeInTheDocument();
    }

    const row = screen.getByText(sha7).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Restore this version" }));
    fireEvent.click(within(row).getByRole("button", { name: "Confirm restore" }));

    await waitFor(() => expect(transport.commitCount(OWNER, REPO)).toBeGreaterThan(commitsBefore));
    await waitFor(() =>
      expect(useWorkspace.getState().toasts.some((t) => t.message.includes("pushed as a new commit"))).toBe(true),
    );

    const stored = await repo.getDoc(page.id);
    expect(stored && plainTextFromDoc(stored.doc)).toBe("first version");
    expect(stored?.revision ?? 0).toBeGreaterThan(revisionBefore);
    expect(transport.readText(OWNER, REPO, "main", pageFileOf())).toContain("first version");
    const open = useWorkspace.getState().doc;
    expect(open && plainTextFromDoc(open)).toBe("first version");
  });

  it("tells the user when the notebook is not linked to GitHub", async () => {
    const nb = await repo.createNotebook({ title: "Local only" });
    render(<HistoryDialog notebookId={nb.id} />);
    expect(await screen.findByText(/not linked to GitHub/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore this version" })).toBeNull();
  });
});
