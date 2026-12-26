"use client";

import { useEffect, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import type { Notebook } from "@/domain/types";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import { restorePageFromCommit } from "@/sync/syncEngine";
import type { CommitSummary } from "@/sync/githubTransport";
import { getSyncTransport } from "@/sync/transportFactory";
import { DialogShell } from "./Dialogs";
import { itemPath, messageOf, refreshAfterSyncedChange } from "./ConflictDialog";

interface PageOption {
  id: string;
  label: string;
  title: string;
}

function firstLine(message: string): string {
  return message.split("\n")[0] ?? "";
}

/** Commit history of a linked notebook and "Restore this version" per page (docs/plan-options-1-4.md §1.6). */
export function HistoryDialog({ notebookId }: { notebookId: string }) {
  const setDialog = useWorkspace((s) => s.setDialog);
  const notify = useWorkspace((s) => s.notify);
  const token = useSync((s) => s.token);

  const [notebook, setNotebook] = useState<Notebook | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pages, setPages] = useState<PageOption[]>([]);
  const [pageId, setPageId] = useState("");
  const [commits, setCommits] = useState<CommitSummary[] | null>(null);
  const [commitsError, setCommitsError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [confirmSha, setConfirmSha] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Notebook metadata and page list: once per open, and again when the notebook changes.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const repo = getRepository();
        const nb = await repo.getNotebook(notebookId);
        const items = await repo.listItems(notebookId);
        if (cancelled) return;
        const options = items
          .filter((i) => i.kind === "page" && i.trashedAt === null)
          .map((i) => {
            const parent = itemPath(items, i.id);
            return { id: i.id, title: i.title, label: parent ? `${parent} / ${i.title}` : i.title };
          });
        const selected = useWorkspace.getState().selectedItemId;
        setNotebook(nb.sync ? nb : null);
        setPages(options);
        setPageId(options.find((o) => o.id === selected)?.id ?? options[0]?.id ?? "");
      } catch (err) {
        if (!cancelled) setLoadError(messageOf(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notebookId]);

  const link = notebook?.sync ?? null;
  const tokenValue = token?.token ?? null;
  const linkOwner = link?.owner ?? null;
  const linkRepo = link?.repo ?? null;
  const linkBranch = link?.branch ?? null;
  const linkPath = link?.path ?? null;

  // Commits for the notebook folder, newest first. Retry reruns this effect.
  useEffect(() => {
    if (!tokenValue || linkOwner === null || linkRepo === null || linkBranch === null || linkPath === null) return;
    let cancelled = false;
    setCommits(null);
    setCommitsError(null);
    getSyncTransport()
      .listCommits(tokenValue, { owner: linkOwner, repo: linkRepo, branch: linkBranch }, linkPath, 30)
      .then((list) => {
        if (!cancelled) setCommits(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCommitsError(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
  }, [tokenValue, linkOwner, linkRepo, linkBranch, linkPath, retryKey]);

  const restore = async (sha: string): Promise<void> => {
    if (!tokenValue || !pageId) return;
    const short = sha.slice(0, 7);
    setBusy(true);
    setActionError(null);
    try {
      // Save the open editor first so the restore is not overwritten by a pending autosave.
      await useWorkspace.getState().flushSave();
      const { title } = await restorePageFromCommit({
        db: getRepository().database,
        transport: getSyncTransport(),
        token: tokenValue,
        notebookId,
        itemId: pageId,
        sha,
      });
      setConfirmSha(null);
      await useSync.getState().syncNow(notebookId);
      await refreshAfterSyncedChange(notebookId, pageId);
      const after = useSync.getState().byNotebook[notebookId];
      if (after?.phase === "synced" && (after.lastReport?.pushed ?? 0) > 0) {
        notify("success", `Restored "${title}" from ${short} — pushed as a new commit`);
      } else if (after?.phase === "error") {
        setActionError(`Restored "${title}" locally, but the sync failed: ${after.error ?? "unknown error"}`);
      } else if (after?.phase === "offline-queued") {
        notify("info", `Restored "${title}" from ${short} — the push is queued until you are online`);
      } else if (after?.phase === "needs-public-confirmation") {
        notify("info", `Restored "${title}" from ${short} — confirm publishing to push it`);
      } else {
        notify("info", `Restored "${title}" from ${short}`);
      }
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const onClose = (): void => setDialog(null);
  const pageTitle = pages.find((p) => p.id === pageId)?.title ?? "page";

  let body: React.ReactNode;
  if (loadError) {
    body = (
      <p role="alert" className="mt-4 text-xs text-[color:var(--danger)]">
        {loadError}
      </p>
    );
  } else if (notebook === undefined) {
    body = <p className="mt-4 text-sm text-muted">Loading…</p>;
  } else if (notebook === null) {
    body = (
      <p className="mt-4 text-sm text-muted">
        This notebook is not linked to GitHub, so it has no history. Link it from the GitHub settings first.
      </p>
    );
  } else if (!token) {
    body = <p className="mt-4 text-sm text-muted">Connect GitHub to load this notebook&apos;s history.</p>;
  } else {
    body = (
      <>
        <div className="mt-4">
          <label className="block text-xs font-medium text-muted" htmlFor="history-page">
            Page to restore
          </label>
          {pages.length === 0 ? (
            <p className="mt-1 text-sm text-muted">This notebook has no pages to restore.</p>
          ) : (
            <select
              id="history-page"
              aria-label="Page"
              className="mt-1 w-full rounded-md border border-app bg-app px-2 py-1.5 text-sm"
              value={pageId}
              disabled={busy}
              onChange={(e) => {
                setPageId(e.target.value);
                setConfirmSha(null);
              }}
            >
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          )}
        </div>

        {actionError ? (
          <p role="alert" className="mt-3 text-xs text-[color:var(--danger)]">
            {actionError}
          </p>
        ) : null}

        <div className="mt-4">
          <h3 className="text-xs font-medium text-muted">Versions of this notebook on GitHub</h3>
          {commitsError ? (
            <div className="mt-2 flex items-center gap-2">
              <p role="alert" className="text-xs text-[color:var(--danger)]">
                {commitsError}
              </p>
              <button
                type="button"
                className="rounded border border-app px-2 py-0.5 text-xs hover:bg-hover"
                onClick={() => setRetryKey((k) => k + 1)}
              >
                Retry
              </button>
            </div>
          ) : commits === null ? (
            <p className="mt-2 text-sm text-muted">Loading history…</p>
          ) : commits.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No versions yet. Sync this notebook to create one.</p>
          ) : (
            <ul className="mt-2 list-none p-0">
              {commits.map((c) => (
                <li key={c.sha} className="flex flex-col gap-1 border-b border-app py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <code className="font-mono">{c.sha.slice(0, 7)}</code>
                    <span className="text-muted">{new Date(c.date).toLocaleString()}</span>
                  </div>
                  <div className="truncate text-sm">{firstLine(c.message)}</div>
                  {confirmSha === c.sha ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span>Replace &quot;{pageTitle}&quot; with this version?</span>
                      <button
                        type="button"
                        disabled={busy}
                        className="btn-primary rounded px-2 py-0.5 font-medium disabled:opacity-50"
                        onClick={() => void restore(c.sha)}
                      >
                        {busy ? "Restoring…" : "Confirm restore"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded border border-app px-2 py-0.5 hover:bg-hover"
                        onClick={() => setConfirmSha(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div>
                      <button
                        type="button"
                        disabled={!pageId || busy}
                        className="self-start rounded border border-app px-2 py-0.5 text-xs hover:bg-hover disabled:opacity-50"
                        onClick={() => setConfirmSha(c.sha)}
                      >
                        Restore this version
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  }

  return (
    <DialogShell title="History" onClose={onClose} wide>
      {body}
      <div className="mt-5 flex justify-end">
        <button
          type="button"
          className="rounded-md border border-app px-3 py-1.5 text-sm hover:bg-hover"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </DialogShell>
  );
}
