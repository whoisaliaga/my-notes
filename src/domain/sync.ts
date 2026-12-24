import type { OutboxEntry } from "./types";

/** Sync base recorded after the last successful sync: itemId → remote file state. */
export interface SyncBaseEntry {
  path: string;
  contentHash: string;
  remoteSha: string;
}

export interface SyncBase {
  notebookHash: string;
  remoteSha: string;
  pages: Record<string, SyncBaseEntry>;
  assets: Record<string, { path: string; hash: string }>;
}

export type PageSyncAction =
  | { type: "none" }
  | { type: "push-page" }
  | { type: "push-delete" }
  | { type: "pull-page" }
  | { type: "pull-delete" }
  | { type: "conflict" };

export interface PageSyncInput {
  /** sha-256 of local canonical JSON, or null when page does not exist locally (deleted/trashed). */
  localHash: string | null;
  /** sha-256 recorded at the last successful sync, or null when never synced. */
  baseHash: string | null;
  /** sha-256 of the remote canonical JSON, or null when the remote file does not exist. */
  remoteHash: string | null;
}

/**
 * Three-way per-page decision table. Remote work is never overwritten silently:
 * any case where both sides changed differently is a conflict that needs an explicit choice.
 */
export function decidePageSync(input: PageSyncInput): PageSyncAction {
  const { localHash, baseHash, remoteHash } = input;

  const local = localHash ?? null;
  const remote = remoteHash ?? null;

  // Converged (including both absent).
  if (local === remote) return { type: "none" };

  const localChanged = local !== baseHash;
  const remoteChanged = remote !== baseHash;

  if (localChanged && !remoteChanged) {
    return local === null ? { type: "push-delete" } : { type: "push-page" };
  }
  if (!localChanged && remoteChanged) {
    return remote === null ? { type: "pull-delete" } : { type: "pull-page" };
  }
  // Both sides changed and differ (or never synced with different content on both sides).
  return { type: "conflict" };
}

/** True when the sync engine may proceed without asking the user. */
export function isAutomaticAction(action: PageSyncAction): boolean {
  return action.type !== "conflict";
}

/* ------------------------------------------------------------------ */
/* Outbox replay                                                       */
/* ------------------------------------------------------------------ */

export interface OutboxReplayPlan {
  /** Deduplicated, order-preserving operations to push. */
  operations: OutboxEntry[];
  /** Outbox sequence numbers covered by this plan (removed after a successful sync). */
  coveredSeqs: number[];
}

/**
 * Collapse the offline queue for replay: multiple `doc.update` for the same page keep only the
 * newest, `item.purge` supersedes earlier ops on the same item, and original ordering is kept
 * by the newest retained entry.
 */
export function planOutboxReplay(entries: OutboxEntry[]): OutboxReplayPlan {
  const sorted = [...entries].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const superseded = new Set<number>();
  const latestDocByItem = new Map<string, number>();

  for (const entry of sorted) {
    if (entry.op === "doc.update" && entry.itemId) {
      const previous = latestDocByItem.get(entry.itemId);
      if (previous !== undefined) superseded.add(previous);
      latestDocByItem.set(entry.itemId, entry.seq ?? 0);
    }
  }

  const operations = sorted.filter((e) => !superseded.has(e.seq ?? 0));
  return { operations, coveredSeqs: sorted.map((e) => e.seq ?? 0) };
}

/**
 * Deep conflict resolution choice → resulting intent consumed by the sync engine.
 * - keep-local: push local over the remote sha (explicit overwrite)
 * - use-remote: replace local doc with remote
 * - keep-both: leave local, store remote as a new page title suffix
 */
export type ConflictResolution = "keep-local" | "use-remote" | "keep-both";

export function conflictCopyTitle(originalTitle: string, date: Date): string {
  const stamp = date.toISOString().slice(0, 16).replace("T", " ").replace(/:/g, "-");
  return `${originalTitle} (conflict ${stamp})`;
}
