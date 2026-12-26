"use client";

import { create } from "zustand";
import { getRepository } from "@/data/clientRepos";
import type { PkmsDatabase } from "@/data/db";
import { PkmsError, isPkmsError } from "@/domain/errors";
import type { GitHubToken } from "@/sync/auth";
import { connectGitHub } from "@/sync/auth";
import { confirmPublicPublish, syncNotebook } from "@/sync/syncEngine";
import {
  getSyncTransport,
  getTokenStore,
  resolveClientId,
  resolveNow,
  resolveSleep,
} from "@/sync/transportFactory";
import { useWorkspace } from "./workspace";

/*
 * Sync store (docs/plan-options-1-4.md §1.4). In-memory state only: the GitHub token lives here
 * and in the TokenStore (keychain / memory), never in IndexedDB.
 *
 * Auto-sync settings are persisted in the `settings` table (db.settings) under these keys:
 *   - `autoSyncMode`: "manual" | "after-save" | "interval" (default "manual")
 *   - `syncIntervalMinutes`: positive whole number of minutes (default 5), used by "interval" mode
 * They are read defensively, so DEFAULT_SETTINGS in domain/types.ts does not need to change.
 */

export type SyncPhase = "idle" | "syncing" | "synced" | "error" | "needs-public-confirmation" | "offline-queued";

export type AutoSyncMode = "manual" | "after-save" | "interval";

export interface NotebookSyncState {
  phase: SyncPhase;
  lastSyncedAt: number | null;
  lastCommitSha: string | null;
  pendingOutbox: number;
  conflictCount: number;
  lastReport: { pushed: number; pulled: number; deleted: number; assetsPulled: number; lossy: string[] } | null;
  error: string | null;
}

export interface SyncState {
  token: GitHubToken | null;
  login: string | null;
  connecting: boolean;
  deviceFlow: { userCode: string; verificationUri: string; expiresInSec: number } | null;
  authError: string | null;
  autoSyncMode: AutoSyncMode;
  syncIntervalMinutes: number;
  byNotebook: Record<string, NotebookSyncState>;

  hydrate: () => Promise<void>;
  connect: (opts?: { includePrivate?: boolean }) => Promise<void>;
  cancelConnect: () => void;
  signOut: () => Promise<void>;
  refreshNotebookState: (notebookId: string) => Promise<void>;
  /** Returns the in-flight promise when a sync for this notebook is already running. Never rejects. */
  syncNow: (notebookId: string) => Promise<void>;
  confirmPublicAndSync: (notebookId: string) => Promise<void>;
  setAutoSync: (mode: AutoSyncMode, intervalMinutes?: number) => Promise<void>;
  scheduleAfterSave: (notebookId: string) => void;
  /** Starts the interval timer (interval mode) and the `online` listener. Returns cleanup. */
  startScheduler: () => () => void;
  /** Test helper: clears pending after-save timers and stops the scheduler. */
  disposeTimers: () => void;
}

export const AFTER_SAVE_DEBOUNCE_MS = 30_000;
export const DEFAULT_AUTO_SYNC_MODE: AutoSyncMode = "manual";
export const DEFAULT_SYNC_INTERVAL_MINUTES = 5;
const AUTO_SYNC_MODES: readonly AutoSyncMode[] = ["manual", "after-save", "interval"];
const MODE_KEY = "autoSyncMode";
const INTERVAL_KEY = "syncIntervalMinutes";

/* ------------------------------------------------------------------ */
/* Timers (injectable so tests run without real or Dexie-bound timers)  */
/* ------------------------------------------------------------------ */

export interface SyncTimers {
  setTimeout: (fn: () => unknown, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  setInterval: (fn: () => unknown, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  /** Debounce before a save-triggered sync. */
  afterSaveDelayMs: number;
}

const defaultTimers: SyncTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as Parameters<typeof globalThis.clearInterval>[0]),
  afterSaveDelayMs: AFTER_SAVE_DEBOUNCE_MS,
};

let timers: SyncTimers = defaultTimers;

/** Test seam: pass `null` to restore the real timers and the 30 s debounce. */
export function setSyncTimersForTests(overridesOrNull: Partial<SyncTimers> | null): void {
  timers = overridesOrNull ? { ...defaultTimers, ...overridesOrNull } : defaultTimers;
}

/* ------------------------------------------------------------------ */
/* Module state                                                         */
/* ------------------------------------------------------------------ */

const inFlight = new Map<string, Promise<void>>();
const afterSaveHandles = new Map<string, unknown>();
let connectAttempt = 0;
let schedulerStop: (() => void) | null = null;
let schedulerRefresh: (() => void) | null = null;

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

function emptyNotebookState(): NotebookSyncState {
  return {
    phase: "idle",
    lastSyncedAt: null,
    lastCommitSha: null,
    pendingOutbox: 0,
    conflictCount: 0,
    lastReport: null,
    error: null,
  };
}

function currentDb(): PkmsDatabase {
  return getRepository().database;
}

function errorText(error: unknown): string {
  if (isPkmsError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return "Unexpected error";
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function isAutoSyncMode(value: unknown): value is AutoSyncMode {
  return typeof value === "string" && (AUTO_SYNC_MODES as readonly string[]).includes(value);
}

function isValidInterval(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function patchNotebook(notebookId: string, patch: Partial<NotebookSyncState>): void {
  useSync.setState((state) => ({
    byNotebook: {
      ...state.byNotebook,
      [notebookId]: { ...(state.byNotebook[notebookId] ?? emptyNotebookState()), ...patch },
    },
  }));
}

function notify(kind: "info" | "success" | "error", message: string): void {
  useWorkspace.getState().notify(kind, message);
}

async function readAutoSyncSettings(db: PkmsDatabase): Promise<{ mode: AutoSyncMode; interval: number }> {
  const [modeRow, intervalRow] = await db.settings.bulkGet([MODE_KEY, INTERVAL_KEY]);
  return {
    mode: isAutoSyncMode(modeRow?.value) ? modeRow.value : DEFAULT_AUTO_SYNC_MODE,
    interval: isValidInterval(intervalRow?.value) ? intervalRow.value : DEFAULT_SYNC_INTERVAL_MINUTES,
  };
}

async function linkedNotebookIds(): Promise<string[]> {
  const notebooks = await currentDb().notebooks.toArray();
  return notebooks.filter((n) => n.sync != null && n.trashedAt === null).map((n) => n.id);
}

/** Interval tick and manual "sync all": every linked notebook, one after another. */
async function syncLinkedNotebooks(): Promise<void> {
  if (!useSync.getState().token) return;
  try {
    for (const id of await linkedNotebookIds()) {
      await useSync.getState().syncNow(id);
    }
  } catch (error) {
    notify("error", `Scheduled sync failed: ${errorText(error)}`);
  }
}

/** `online` event: only notebooks with queued work (offline state or outbox entries). */
async function syncQueuedNotebooks(): Promise<void> {
  if (!useSync.getState().token) return;
  try {
    const repo = getRepository();
    for (const id of await linkedNotebookIds()) {
      const queued =
        useSync.getState().byNotebook[id]?.phase === "offline-queued" || (await repo.listOutbox(id)).length > 0;
      if (queued) await useSync.getState().syncNow(id);
    }
  } catch (error) {
    notify("error", `Reconnect sync failed: ${errorText(error)}`);
  }
}

/** Save-triggered sync: re-checks mode and link at fire time, so a change of mode or unlinking cancels it. */
async function runAfterSave(notebookId: string): Promise<void> {
  const state = useSync.getState();
  if (state.autoSyncMode !== "after-save" || !state.token) return;
  const notebook = await currentDb().notebooks.get(notebookId);
  if (!notebook?.sync) return;
  await useSync.getState().syncNow(notebookId);
}

/* ------------------------------------------------------------------ */
/* Store                                                                */
/* ------------------------------------------------------------------ */

export const useSync = create<SyncState>((set, get) => ({
  token: null,
  login: null,
  connecting: false,
  deviceFlow: null,
  authError: null,
  autoSyncMode: DEFAULT_AUTO_SYNC_MODE,
  syncIntervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
  byNotebook: {},

  async hydrate() {
    try {
      const token = await getTokenStore().get();
      const settings = await readAutoSyncSettings(currentDb());
      set({
        token,
        login: token?.login ?? null,
        autoSyncMode: settings.mode,
        syncIntervalMinutes: settings.interval,
      });
    } catch (error) {
      set({ authError: errorText(error) });
    }
  },

  async connect(opts = {}) {
    const attempt = ++connectAttempt;
    set({ connecting: true, authError: null, deviceFlow: null });
    try {
      const sleep = resolveSleep();
      const record = await connectGitHub({
        transport: getSyncTransport(),
        store: getTokenStore(),
        clientId: resolveClientId(),
        includePrivate: opts.includePrivate === true,
        onCode: (info) => {
          if (attempt === connectAttempt) set({ deviceFlow: info });
        },
        // A cancelled attempt stops at its next wait instead of polling GitHub again.
        sleep: async (ms) => {
          await sleep(ms);
          if (attempt !== connectAttempt) {
            throw new PkmsError("FORBIDDEN_OPERATION", "GitHub connection cancelled");
          }
        },
        now: resolveNow(),
      });
      set({ token: record, login: record.login });
      if (attempt === connectAttempt) set({ connecting: false, deviceFlow: null });
      notify("success", `Connected to GitHub as ${record.login}`);
    } catch (error) {
      if (attempt !== connectAttempt) return;
      set({ connecting: false, deviceFlow: null, authError: errorText(error) });
    }
  },

  cancelConnect() {
    connectAttempt += 1;
    set({ connecting: false, deviceFlow: null });
  },

  async signOut() {
    connectAttempt += 1;
    let authError: string | null = null;
    try {
      await getTokenStore().delete();
    } catch (error) {
      authError = errorText(error);
    }
    set({ token: null, login: null, connecting: false, deviceFlow: null, authError });
  },

  async refreshNotebookState(notebookId) {
    const db = currentDb();
    const outbox = await getRepository().listOutbox(notebookId);
    const conflictCount = await db.conflicts.where("notebookId").equals(notebookId).count();
    const notebook = await db.notebooks.get(notebookId);
    const current = get().byNotebook[notebookId] ?? emptyNotebookState();
    patchNotebook(notebookId, {
      pendingOutbox: outbox.length,
      conflictCount,
      lastSyncedAt: current.lastSyncedAt ?? notebook?.sync?.lastSyncedAt ?? null,
      lastCommitSha: current.lastCommitSha ?? notebook?.sync?.lastCommitSha ?? null,
    });
  },

  syncNow(notebookId) {
    const running = inFlight.get(notebookId);
    if (running) return running;

    const { token } = get();
    if (!token) {
      patchNotebook(notebookId, { phase: "error", error: "Not connected to GitHub" });
      return Promise.resolve();
    }

    if (isOffline()) {
      patchNotebook(notebookId, { phase: "offline-queued", error: null });
      notify("info", "Offline — changes stay queued");
      return get().refreshNotebookState(notebookId).catch(() => undefined);
    }

    patchNotebook(notebookId, { phase: "syncing", error: null });
    const nowFn = resolveNow();
    const run = (async (): Promise<void> => {
      try {
        const report = await syncNotebook({
          db: currentDb(),
          transport: getSyncTransport(),
          token: token.token,
          notebookId,
          now: nowFn,
        });
        if (report.needsPublicConfirmation) {
          patchNotebook(notebookId, { phase: "needs-public-confirmation", error: null });
          // Ask the user explicitly before publishing content to a public repository.
          useWorkspace.getState().setDialog({ kind: "public-confirm", notebookId });
          notify("info", "This repository is public — confirm before publishing");
        } else {
          const previous = get().byNotebook[notebookId] ?? emptyNotebookState();
          patchNotebook(notebookId, {
            phase: "synced",
            error: null,
            lastSyncedAt: nowFn(),
            lastCommitSha: report.commitSha ?? previous.lastCommitSha,
            lastReport: {
              pushed: report.pushed.length,
              pulled: report.pulled.length,
              deleted: report.deleted.length,
              assetsPulled: report.assetsPulled,
              lossy: report.lossy,
            },
          });
          notify(
            "success",
            `Synced: ${report.pushed.length} pushed, ${report.pulled.length} pulled, ` +
              `${report.deleted.length} deleted, ${report.assetsPulled} assets`,
          );
          if (report.lossy.length > 0) notify("info", `Not fully preserved: ${report.lossy.join(", ")}`);
          if (report.conflicts.length > 0) {
            // Conflicts need a manual choice: open the resolution dialog right away.
            useWorkspace.getState().setDialog({ kind: "conflicts", notebookId });
          }
        }
      } catch (error) {
        const message = errorText(error);
        patchNotebook(notebookId, { phase: "error", error: message });
        notify("error", `Sync failed: ${message}`);
        return;
      } finally {
        inFlight.delete(notebookId);
      }
      await get().refreshNotebookState(notebookId).catch(() => undefined);
    })();
    inFlight.set(notebookId, run);
    return run;
  },

  async confirmPublicAndSync(notebookId) {
    try {
      await confirmPublicPublish({ db: currentDb(), notebookId });
    } catch (error) {
      const message = errorText(error);
      patchNotebook(notebookId, { phase: "error", error: message });
      notify("error", `Could not confirm publishing: ${message}`);
      return;
    }
    await get().syncNow(notebookId);
  },

  async setAutoSync(mode, intervalMinutes) {
    if (!isAutoSyncMode(mode)) throw new PkmsError("VALIDATION", `Unknown auto-sync mode: ${String(mode)}`);
    const interval = intervalMinutes ?? get().syncIntervalMinutes;
    if (!isValidInterval(interval)) {
      throw new PkmsError("VALIDATION", "Sync interval must be a whole number of minutes (1 or more)");
    }
    const db = currentDb();
    await db.settings.put({ key: MODE_KEY, value: mode });
    await db.settings.put({ key: INTERVAL_KEY, value: interval });
    set({ autoSyncMode: mode, syncIntervalMinutes: interval });
    schedulerRefresh?.();
  },

  scheduleAfterSave(notebookId) {
    if (get().autoSyncMode !== "after-save") return;
    if (afterSaveHandles.has(notebookId)) timers.clearTimeout(afterSaveHandles.get(notebookId));
    const handle = timers.setTimeout(() => {
      afterSaveHandles.delete(notebookId);
      return runAfterSave(notebookId).catch((error) => notify("error", `Auto-sync failed: ${errorText(error)}`));
    }, timers.afterSaveDelayMs);
    afterSaveHandles.set(notebookId, handle);
  },

  startScheduler() {
    schedulerStop?.();
    let intervalHandle: unknown = null;

    const installInterval = (): void => {
      if (intervalHandle !== null) timers.clearInterval(intervalHandle);
      intervalHandle = null;
      const { autoSyncMode, syncIntervalMinutes } = get();
      if (autoSyncMode === "interval") {
        intervalHandle = timers.setInterval(() => syncLinkedNotebooks(), syncIntervalMinutes * 60_000);
      }
    };

    const onOnline = (): void => {
      void syncQueuedNotebooks();
    };

    installInterval();
    const hasWindow = typeof window !== "undefined";
    if (hasWindow) window.addEventListener("online", onOnline);

    const stop = (): void => {
      if (intervalHandle !== null) timers.clearInterval(intervalHandle);
      intervalHandle = null;
      if (hasWindow) window.removeEventListener("online", onOnline);
      if (schedulerStop === stop) {
        schedulerStop = null;
        schedulerRefresh = null;
      }
    };
    schedulerStop = stop;
    schedulerRefresh = installInterval;
    return stop;
  },

  disposeTimers() {
    for (const handle of afterSaveHandles.values()) timers.clearTimeout(handle);
    afterSaveHandles.clear();
    schedulerStop?.();
  },
}));
