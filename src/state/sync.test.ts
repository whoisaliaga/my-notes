import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase, type PkmsDatabase } from "@/data/db";
import { PkmsRepository } from "@/data/repository";
import { setRepositoryForTests } from "@/data/clientRepos";
import type { DocNode } from "@/domain/types";
import type { GitHubTransport } from "@/sync/githubTransport";
import { InMemoryGitHubTransport } from "@/sync/memoryTransport";
import { MemoryTokenStore } from "@/sync/tokenStore";
import { setSyncDepsForTests } from "@/sync/transportFactory";
import { AFTER_SAVE_DEBOUNCE_MS, setSyncTimersForTests, useSync, type SyncTimers } from "./sync";
import { useWorkspace } from "./workspace";

const OWNER = "octocat";
const REPO = "notes";

let db: PkmsDatabase;
let repo: PkmsRepository;
let transport: InMemoryGitHubTransport;

function textDoc(text: string): DocNode {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

/** Deterministic manual timers: callbacks run only when the test fires them. */
interface ManualTimer {
  id: number;
  kind: "timeout" | "interval";
  ms: number;
  fn: () => unknown;
  active: boolean;
}

/** Runs a timer callback once, the way a real timer would fire (one-shot timeouts become inactive). */
function fire(timer: ManualTimer | undefined): Promise<unknown> | undefined {
  if (!timer) throw new Error("no timer to fire");
  if (timer.kind === "timeout") timer.active = false;
  return timer.fn() as Promise<unknown> | undefined;
}

function manualTimers(): { list: ManualTimer[]; active: () => ManualTimer[]; api: Partial<SyncTimers> } {
  const list: ManualTimer[] = [];
  let next = 1;
  const add = (kind: ManualTimer["kind"]) => (fn: () => unknown, ms: number): unknown => {
    const timer: ManualTimer = { id: next++, kind, ms, fn, active: true };
    list.push(timer);
    return timer.id;
  };
  const cancel = (handle: unknown): void => {
    const timer = list.find((t) => t.id === handle);
    if (timer) timer.active = false;
  };
  return {
    list,
    active: () => list.filter((t) => t.active),
    api: {
      setTimeout: add("timeout"),
      setInterval: add("interval"),
      clearTimeout: cancel,
      clearInterval: cancel,
    },
  };
}

/** Wraps the in-memory transport, overriding selected methods. Non-overridden calls bind to the inner transport. */
function withOverrides(inner: InMemoryGitHubTransport, overrides: Partial<GitHubTransport>): GitHubTransport {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop in overrides) return overrides[prop as keyof GitHubTransport];
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as unknown as GitHubTransport;
}

async function seedLinkedNotebook(opts: { private: boolean }): Promise<{ notebookId: string; pageId: string }> {
  await transport.seedRepo({ owner: OWNER, repo: REPO, private: opts.private });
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

function resetSyncStore(): void {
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
}

beforeEach(() => {
  db = createDatabase(`pkms-sync-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  repo = new PkmsRepository(db);
  setRepositoryForTests(repo);
  transport = new InMemoryGitHubTransport();
  transport.authorize("tok-1", OWNER);
  setSyncDepsForTests({
    transport,
    tokenStore: new MemoryTokenStore(),
    clientId: "test-client-id",
    sleep: async () => undefined,
  });
  setSyncTimersForTests(null);
  useWorkspace.setState({ toasts: [], dialog: null });
  resetSyncStore();
});

afterEach(async () => {
  resetSyncStore();
  setSyncTimersForTests(null);
  setSyncDepsForTests(null);
  setRepositoryForTests(null);
  await db.delete();
  db.close();
});

describe("useSync: account", () => {
  it("hydrate loads the stored token; connect runs the device flow and keeps the token in memory", async () => {
    const store = new MemoryTokenStore();
    await store.set({ token: "saved-token", login: "ana" });
    let polls = 0;
    const scripted = withOverrides(transport, {
      requestDeviceCode: async () => ({
        deviceCode: "dc-1",
        userCode: "WDJB-MJHT",
        verificationUri: "https://github.com/login/device",
        interval: 0,
        expiresIn: 900,
      }),
      pollAccessToken: async () => {
        polls += 1;
        return polls === 1
          ? { error: "authorization_pending" as const }
          : { accessToken: "tok-scripted", scope: "public_repo", tokenType: "bearer" };
      },
      getViewer: async () => ({ login: "mona", id: 2 }),
    });
    setSyncDepsForTests({ transport: scripted, tokenStore: store, clientId: "test-client-id", sleep: async () => undefined });
    useSync.setState({ token: null, login: null });

    await useSync.getState().hydrate();
    expect(useSync.getState().token).toEqual({ token: "saved-token", login: "ana" });
    expect(useSync.getState().login).toBe("ana");

    const seenCodes: unknown[] = [];
    const unsubscribe = useSync.subscribe((state) => {
      if (state.deviceFlow) seenCodes.push(state.deviceFlow);
    });
    await useSync.getState().connect();
    unsubscribe();

    expect(seenCodes[0]).toMatchObject({ userCode: "WDJB-MJHT", verificationUri: "https://github.com/login/device" });
    expect(useSync.getState()).toMatchObject({ login: "mona", connecting: false, deviceFlow: null, authError: null });
    expect(useSync.getState().token).toEqual({ token: "tok-scripted", login: "mona" });
    expect(await store.get()).toEqual({ token: "tok-scripted", login: "mona" });
    // The token never reaches IndexedDB.
    expect(JSON.stringify(await db.settings.toArray())).not.toContain("tok-scripted");
  });

  it("connect records an authError instead of throwing when the client id is missing", async () => {
    setSyncDepsForTests({ clientId: "" });
    useSync.setState({ token: null, login: null });
    await expect(useSync.getState().connect()).resolves.toBeUndefined();
    expect(useSync.getState().authError).toContain("client id");
    expect(useSync.getState().token).toBeNull();
    expect(useSync.getState().connecting).toBe(false);
  });
});

describe("useSync: syncNow", () => {
  it("pushes a linked private notebook, reports counts and clears the outbox; a second sync is a no-op", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    const commitsBefore = transport.commitCount(OWNER, REPO);

    await useSync.getState().refreshNotebookState(notebookId);
    expect(useSync.getState().byNotebook[notebookId]?.pendingOutbox).toBeGreaterThan(0);

    await useSync.getState().syncNow(notebookId);
    const first = useSync.getState().byNotebook[notebookId];
    expect(first?.phase).toBe("synced");
    expect(first?.lastReport?.pushed).toBeGreaterThan(0);
    expect(first?.lastCommitSha).toBeTruthy();
    expect(first?.lastSyncedAt).not.toBeNull();
    expect(first?.pendingOutbox).toBe(0);
    expect(transport.commitCount(OWNER, REPO)).toBeGreaterThan(commitsBefore);
    expect(transport.listAllFiles(OWNER, REPO).some((p) => p.endsWith(".json") && p !== "notebook.json")).toBe(true);

    const commitsAfterFirst = transport.commitCount(OWNER, REPO);
    await useSync.getState().syncNow(notebookId);
    expect(useSync.getState().byNotebook[notebookId]?.lastReport?.pushed).toBe(0);
    expect(transport.commitCount(OWNER, REPO)).toBe(commitsAfterFirst);
  });

  it("stops at needs-public-confirmation on a public repo, then confirmPublicAndSync pushes", async () => {
    await transport.seedRepo({ owner: OWNER, repo: REPO, private: false });
    const { notebookId } = await seedLinkedNotebook({ private: false });
    const commitsBefore = transport.commitCount(OWNER, REPO);

    await useSync.getState().syncNow(notebookId);
    expect(useSync.getState().byNotebook[notebookId]?.phase).toBe("needs-public-confirmation");
    expect(transport.commitCount(OWNER, REPO)).toBe(commitsBefore);
    expect(useWorkspace.getState().toasts.some((t) => t.message.includes("This repository is public"))).toBe(true);
    expect(useWorkspace.getState().dialog).toEqual({ kind: "public-confirm", notebookId });

    await useSync.getState().confirmPublicAndSync(notebookId);
    expect(useSync.getState().byNotebook[notebookId]?.phase).toBe("synced");
    expect(transport.commitCount(OWNER, REPO)).toBeGreaterThan(commitsBefore);
    const stored = await db.notebooks.get(notebookId);
    expect(stored?.sync?.publicPublishConfirmed).toBe(true);
  });

  it("keeps both sides on a local+remote edit: phase synced, one conflict, remote not overwritten", async () => {
    const { notebookId, pageId } = await seedLinkedNotebook({ private: true });
    await useSync.getState().syncNow(notebookId);

    await repo.saveDoc(pageId, textDoc("local edit"));
    const pageFile = transport.listAllFiles(OWNER, REPO).find((p) => p.endsWith(".json") && p !== "notebook.json");
    if (!pageFile) throw new Error("page json missing from fake repo");
    const remote = JSON.parse(transport.readText(OWNER, REPO, "main", pageFile) ?? "{}") as Record<string, unknown>;
    remote.doc = textDoc("remote edit");
    await transport.remoteEdit({ owner: OWNER, repo: REPO, path: pageFile, content: JSON.stringify(remote), message: "remote" });

    await useSync.getState().syncNow(notebookId);
    expect(useSync.getState().byNotebook[notebookId]).toMatchObject({ phase: "synced", conflictCount: 1 });
    expect(transport.readText(OWNER, REPO, "main", pageFile)).toContain("remote edit");
    expect((await repo.getDoc(pageId))?.doc).toEqual(textDoc("local edit"));
  });

  it("opens the conflicts dialog when a sync records a conflict, and not before", async () => {
    const { notebookId, pageId } = await seedLinkedNotebook({ private: true });
    await useSync.getState().syncNow(notebookId);
    expect(useWorkspace.getState().dialog).toBeNull();

    await repo.saveDoc(pageId, textDoc("local edit"));
    const pageFile = transport.listAllFiles(OWNER, REPO).find((p) => p.endsWith(".json") && p !== "notebook.json");
    if (!pageFile) throw new Error("page json missing from fake repo");
    const remote = JSON.parse(transport.readText(OWNER, REPO, "main", pageFile) ?? "{}") as Record<string, unknown>;
    remote.doc = textDoc("remote edit");
    await transport.remoteEdit({ owner: OWNER, repo: REPO, path: pageFile, content: JSON.stringify(remote), message: "remote" });

    await useSync.getState().syncNow(notebookId);
    expect(useSync.getState().byNotebook[notebookId]?.conflictCount).toBe(1);
    expect(useWorkspace.getState().dialog).toEqual({ kind: "conflicts", notebookId });
  });

  it("without a token sets phase error with the message and does not throw", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    useSync.setState({ token: null, login: null });
    await expect(useSync.getState().syncNow(notebookId)).resolves.toBeUndefined();
    expect(useSync.getState().byNotebook[notebookId]).toMatchObject({
      phase: "error",
      error: "Not connected to GitHub",
    });
  });

  it("returns the same in-flight promise for concurrent calls, so only one sync runs", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    const getRepoSpy = vi.spyOn(transport, "getRepo");

    const first = useSync.getState().syncNow(notebookId);
    const second = useSync.getState().syncNow(notebookId);
    expect(second).toBe(first);
    await Promise.all([first, second]);

    expect(getRepoSpy).toHaveBeenCalledTimes(1);
    expect(useSync.getState().byNotebook[notebookId]?.phase).toBe("synced");
  });

  it("when offline, queues without calling the engine and reports offline-queued", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    const getRepoSpy = vi.spyOn(transport, "getRepo");
    const original = Object.getOwnPropertyDescriptor(window.navigator, "onLine");
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    try {
      await useSync.getState().syncNow(notebookId);
    } finally {
      if (original) Object.defineProperty(window.navigator, "onLine", original);
      else delete (window.navigator as unknown as Record<string, unknown>).onLine;
    }
    expect(getRepoSpy).not.toHaveBeenCalled();
    expect(useSync.getState().byNotebook[notebookId]).toMatchObject({ phase: "offline-queued" });
    expect(useWorkspace.getState().toasts.some((t) => t.message.includes("Offline"))).toBe(true);
  });
});

describe("useSync: auto-sync settings", () => {
  it("setAutoSync persists mode and interval; hydrate reads them back; invalid input throws", async () => {
    await useSync.getState().setAutoSync("interval", 10);
    expect(useSync.getState()).toMatchObject({ autoSyncMode: "interval", syncIntervalMinutes: 10 });

    useSync.setState({ autoSyncMode: "manual", syncIntervalMinutes: 5 });
    await useSync.getState().hydrate();
    expect(useSync.getState()).toMatchObject({ autoSyncMode: "interval", syncIntervalMinutes: 10 });

    await expect(useSync.getState().setAutoSync("sometimes" as "manual")).rejects.toThrow();
    await expect(useSync.getState().setAutoSync("interval", 0)).rejects.toThrow();
    expect(useSync.getState()).toMatchObject({ autoSyncMode: "interval", syncIntervalMinutes: 10 });
  });
});

describe("useSync: scheduling", () => {
  it("scheduleAfterSave does nothing in manual mode and debounces one sync in after-save mode", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    const unlinked = await repo.createNotebook({ title: "Scratch" });
    const clock = manualTimers();
    setSyncTimersForTests(clock.api);
    const syncSpy = vi.fn(async (_id: string) => undefined);
    useSync.setState({ syncNow: syncSpy });

    useSync.setState({ autoSyncMode: "manual" });
    useSync.getState().scheduleAfterSave(notebookId);
    expect(clock.active()).toHaveLength(0);

    useSync.setState({ autoSyncMode: "after-save" });
    useSync.getState().scheduleAfterSave(notebookId);
    useSync.getState().scheduleAfterSave(notebookId);
    useSync.getState().scheduleAfterSave(notebookId);
    const pending = clock.active();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.ms).toBe(AFTER_SAVE_DEBOUNCE_MS);
    expect(AFTER_SAVE_DEBOUNCE_MS).toBe(30_000);

    await fire(pending[0]);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(syncSpy).toHaveBeenCalledWith(notebookId);

    useSync.getState().scheduleAfterSave(unlinked.id);
    await fire(clock.active()[0]);
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });

  it("startScheduler syncs linked notebooks on each interval tick, reacts to online for queued work, and cleans up", async () => {
    const { notebookId } = await seedLinkedNotebook({ private: true });
    const unlinked = await repo.createNotebook({ title: "Scratch" });
    const clock = manualTimers();
    setSyncTimersForTests(clock.api);
    const syncSpy = vi.fn(async (_id: string) => undefined);
    useSync.setState({ syncNow: syncSpy, autoSyncMode: "interval", syncIntervalMinutes: 5 });

    const stop = useSync.getState().startScheduler();
    const ticks = clock.active().filter((t) => t.kind === "interval");
    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.ms).toBe(5 * 60_000);

    await fire(ticks[0]);
    expect(syncSpy).toHaveBeenCalledWith(notebookId);
    expect(syncSpy).not.toHaveBeenCalledWith(unlinked.id);

    syncSpy.mockClear();
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(syncSpy).toHaveBeenCalledWith(notebookId));
    expect(syncSpy).not.toHaveBeenCalledWith(unlinked.id);

    stop();
    expect(clock.active()).toHaveLength(0);
    syncSpy.mockClear();
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(syncSpy).not.toHaveBeenCalled();

  });
});
