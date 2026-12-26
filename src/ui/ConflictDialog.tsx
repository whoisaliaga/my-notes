"use client";

import { useCallback, useEffect, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import type { PkmsDatabase } from "@/data/db";
import { isPkmsError } from "@/domain/errors";
import { plainTextFromDoc } from "@/domain/text";
import type { ConflictRecord, Item } from "@/domain/types";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { resolveConflict, type ResolveConflictInput } from "@/sync/syncEngine";
import { getSyncTransport } from "@/sync/transportFactory";
import { DialogShell } from "./Dialogs";

type Resolution = ResolveConflictInput["resolution"];

const PREVIEW_CHARS = 600;
const NOTEBOOK_CONFLICT_ID = "notebook";

export function messageOf(error: unknown): string {
  if (isPkmsError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return "Unexpected error";
}

/** Titles of the ancestors of an item, root first, e.g. "Intro / Chapter 2" (empty for root items). */
export function itemPath(items: Item[], id: string): string | null {
  const byId = new Map(items.map((i) => [i.id, i]));
  const parts: string[] = [];
  let parentId = byId.get(id)?.parentId ?? null;
  const seen = new Set<string>();
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    parts.unshift(parent.title);
    parentId = parent.parentId;
  }
  return parts.length > 0 ? parts.join(" / ") : null;
}

/**
 * Refreshes the workspace after a change made underneath it by sync (conflict resolution or history restore):
 * notebook list, item list when this notebook is open, the open page's editor doc, and the sync badge counts.
 */
export async function refreshAfterSyncedChange(notebookId: string, changedItemId: string | null): Promise<void> {
  const ws = useWorkspace.getState();
  await ws.refreshNotebooks();
  if (useWorkspace.getState().selectedNotebookId === notebookId) {
    await useWorkspace.getState().refreshItems();
    const selected = useWorkspace.getState().selectedItemId;
    if (changedItemId && selected === changedItemId) await useWorkspace.getState().reloadCurrentDoc();
  }
  await useSync.getState().refreshNotebookState(notebookId);
}

export function previewText(text: string): string {
  if (text.length === 0) return "(empty)";
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text;
}

interface ConflictView {
  row: ConflictRecord;
  isNotebook: boolean;
  title: string;
  path: string | null;
  local: string;
  remote: string;
}

async function loadView(db: PkmsDatabase, row: ConflictRecord): Promise<ConflictView> {
  if (row.itemId === NOTEBOOK_CONFLICT_ID) {
    const notebook = await db.notebooks.get(row.notebookId);
    const localItems = (await db.items.where("notebookId").equals(row.notebookId).toArray()).filter(
      (i) => i.trashedAt === null,
    ).length;
    const remote = row.remoteNotebook ?? null;
    return {
      row,
      isNotebook: true,
      title: "Notebook structure (notebook.json)",
      path: null,
      local: `${notebook?.title ?? "Untitled notebook"}\n${localItems} ${localItems === 1 ? "item" : "items"}`,
      remote: remote
        ? `${remote.title}\n${remote.items.length} ${remote.items.length === 1 ? "item" : "items"}`
        : "(notebook.json was removed on GitHub)",
    };
  }

  const item = await db.items.get(row.itemId);
  const doc = await db.docs.get(row.itemId);
  const siblings = await db.items.where("notebookId").equals(row.notebookId).toArray();
  return {
    row,
    isNotebook: false,
    title: item?.title ?? "Untitled page",
    path: itemPath(siblings, row.itemId),
    local: item && doc ? plainTextFromDoc(doc.doc) : "(page is missing locally)",
    remote: row.remoteDoc ? plainTextFromDoc(row.remoteDoc.doc) : "(page was deleted on GitHub)",
  };
}

function Preview({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="thin-scroll mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded border border-app bg-app p-2 text-xs">
        {previewText(text)}
      </div>
    </div>
  );
}

/** Conflicts left by a sync (docs/plan-options-1-4.md §1.5). Lists the notebook's ConflictRecords and resolves them. */
export function ConflictDialog({ notebookId }: { notebookId: string }) {
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const token = useSync((s) => s.token);
  const [views, setViews] = useState<ConflictView[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const db = getRepository().database;
      const rows = await db.conflicts.where("notebookId").equals(notebookId).toArray();
      rows.sort((a, b) => a.createdAt - b.createdAt);
      setViews(await Promise.all(rows.map((row) => loadView(db, row))));
    } catch (err) {
      setError(messageOf(err));
    }
  }, [notebookId]);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (view: ConflictView, resolution: Resolution): Promise<void> => {
    if (!token) return;
    setBusyId(view.row.id);
    setError(null);
    try {
      // Save the open editor first so the resolution is applied on top of what the user typed.
      await useWorkspace.getState().flushSave();
      const result = await resolveConflict({
        db: getRepository().database,
        transport: getSyncTransport(),
        token: token.token,
        conflictId: view.row.id,
        resolution,
      });
      if (!result.resolved) {
        setError(`"${view.title}" is deleted or in the trash. Restore or purge it first.`);
      } else if (resolution === "keep-both") {
        notify("success", `Kept both: the remote version of "${view.title}" is a new page`);
      } else {
        notify("success", resolution === "keep-local" ? `Kept local "${view.title}"` : `Used remote "${view.title}"`);
      }
      await refreshAfterSyncedChange(notebookId, view.row.itemId);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyId(null);
      await load();
    }
  };

  const syncAndMaybeClose = async (): Promise<void> => {
    setError(null);
    await useSync.getState().syncNow(notebookId);
    const remaining = await getRepository().database.conflicts.where("notebookId").equals(notebookId).count();
    await load();
    const syncError = useSync.getState().byNotebook[notebookId]?.error;
    if (syncError) setError(syncError);
    if (remaining === 0 && useWorkspace.getState().dialog?.kind === "conflicts") setDialog(null);
  };

  const disabled = !token || busyId !== null;

  return (
    <DialogShell title="Resolve sync conflicts" onClose={() => setDialog(null)} wide>
      <p className="mt-2 text-xs text-muted">
        Local and GitHub both changed these since the last sync. Choose which version to keep.
      </p>
      {!token ? (
        <p role="alert" className="mt-2 text-xs text-[color:var(--danger)]">
          Connect GitHub to resolve conflicts.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}

      {views === null ? (
        <p className="mt-4 text-sm text-muted">Loading conflicts…</p>
      ) : views.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No conflicts</p>
      ) : (
        <ul className="mt-4 list-none space-y-4 p-0">
          {views.map((view) => (
            <li key={view.row.id} className="rounded-lg border border-app p-3">
              <h3 className="text-sm font-medium">{view.title}</h3>
              {view.path ? <p className="text-xs text-muted">{view.path}</p> : null}
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Preview label="Local" text={view.local} />
                <Preview label="Remote" text={view.remote} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50"
                  onClick={() => void resolve(view, "keep-local")}
                >
                  Keep local
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50"
                  onClick={() => void resolve(view, "use-remote")}
                >
                  Use remote
                </button>
                {view.isNotebook ? null : (
                  <button
                    type="button"
                    disabled={disabled}
                    className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50"
                    onClick={() => void resolve(view, "keep-both")}
                  >
                    Keep both
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          disabled={!token || busyId !== null}
          className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          onClick={() => void syncAndMaybeClose()}
        >
          Sync now
        </button>
        <button
          type="button"
          className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover"
          onClick={() => setDialog(null)}
        >
          Close
        </button>
      </div>
    </DialogShell>
  );
}
