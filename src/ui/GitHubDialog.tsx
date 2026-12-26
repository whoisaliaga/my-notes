"use client";

import { AlertTriangle, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import { slugify } from "@/domain/text";
import type { Notebook } from "@/domain/types";
import { isSafeRepoPath } from "@/domain/validation";
import { useSync } from "@/state/sync";
import { useWorkspace } from "@/state/workspace";
import type { GitHubToken } from "@/sync/auth";
import type { RepoSummary } from "@/sync/githubTransport";
import { importNotebookFromRepo } from "@/sync/importRepo";
import { getSyncTransport } from "@/sync/transportFactory";
import { DialogShell } from "./Dialogs";

/*
 * GitHub settings and repository linking (docs/plan-options-1-4.md §1.3). All network calls go
 * through getSyncTransport(); the token lives only in the sync store and the TokenStore.
 */

const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

type Visibility = "all" | "public" | "private";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

function fullName(repo: RepoSummary): string {
  return `${repo.owner}/${repo.repo}`;
}

/* ------------------------------------------------------------------ */
/* Disconnected                                                         */
/* ------------------------------------------------------------------ */

function DeviceFlowPanel() {
  const deviceFlow = useSync((s) => s.deviceFlow);
  return (
    <div className="space-y-3 rounded-md border border-app bg-panel-2 p-3">
      {deviceFlow ? (
        <>
          <p className="text-xs text-muted">Copy this code, then open GitHub and paste it:</p>
          <code className="block select-all text-center font-mono text-2xl font-semibold tracking-widest">
            {deviceFlow.userCode}
          </code>
          <a
            href={deviceFlow.verificationUri}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-center text-[color:var(--accent)] underline"
          >
            Open GitHub and enter this code
          </a>
          <p className="text-center text-[11px] text-muted">
            The code expires in about {Math.max(1, Math.round(deviceFlow.expiresInSec / 60))} min.
          </p>
        </>
      ) : (
        <p className="flex items-center gap-2 text-xs text-muted">
          <Loader2 size={14} className="animate-spin" aria-hidden /> Requesting a code from GitHub…
        </p>
      )}
      <p role="status" className="flex items-center justify-center gap-2 text-xs text-muted">
        <Loader2 size={12} className="animate-spin" aria-hidden /> Waiting for authorization…
      </p>
      <div className="flex justify-center">
        <button
          type="button"
          className="rounded-md border border-app px-3 py-1.5 text-xs hover:bg-hover"
          onClick={() => useSync.getState().cancelConnect()}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function DisconnectedPanel() {
  const connecting = useSync((s) => s.connecting);
  const authError = useSync((s) => s.authError);
  const [includePrivate, setIncludePrivate] = useState(true);

  return (
    <div className="mt-4 space-y-4 text-sm">
      <p className="text-muted">
        Connect your GitHub account to version notebooks in a repository you own. The token is stored in your system
        keyring on the desktop app.
      </p>

      {connecting ? (
        <DeviceFlowPanel />
      ) : (
        <>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={includePrivate}
              onChange={(e) => setIncludePrivate(e.target.checked)}
            />
            <span>
              Include private repositories.{" "}
              <span className="text-muted">
                Requests the broader <code>repo</code> scope; unchecked requests only <code>public_repo</code>.
              </span>
            </span>
          </label>
          <button
            type="button"
            className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium"
            onClick={() => void useSync.getState().connect({ includePrivate })}
          >
            Connect with GitHub
          </button>
        </>
      )}

      {authError ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-app p-2 text-xs text-[color:var(--danger)]">
          <AlertTriangle size={14} aria-hidden className="mt-px shrink-0" />
          <span>{authError}</span>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Linking                                                              */
/* ------------------------------------------------------------------ */

function LinkForm({ repo }: { repo: RepoSummary }) {
  const notebooks = useWorkspace((s) => s.notebooks);
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const updateNotebook = useWorkspace((s) => s.updateNotebook);
  const notify = useWorkspace((s) => s.notify);
  const active = notebooks.filter((n) => n.trashedAt === null && n.archivedAt === null);
  const initial: Notebook | undefined = active.find((n) => n.id === selectedNotebookId) ?? active[0];

  const [notebookId, setNotebookId] = useState(initial?.id ?? "");
  const [branch, setBranch] = useState(repo.defaultBranch || "main");
  const [path, setPath] = useState(slugify(initial?.title ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const notebook = active.find((n) => n.id === notebookId);
  const linkedHere = notebook?.sync ?? null;

  const link = async (): Promise<void> => {
    if (!notebook) return;
    if (!BRANCH_RE.test(branch) || branch.includes("..")) {
      setError("Branch may only use letters, digits, '.', '_', '-' and '/'.");
      return;
    }
    if (!isSafeRepoPath(path)) {
      setError("Folder path must be relative and use letters, digits, '.', '_', '-' or '/'.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await updateNotebook(notebook.id, {
        sync: {
          owner: repo.owner,
          repo: repo.repo,
          branch,
          path,
          publicPublishConfirmed: false,
          lastSyncedAt: null,
          lastCommitSha: null,
        },
      });
      await useSync.getState().refreshNotebookState(notebook.id);
      notify("success", `Notebook "${notebook.title}" linked to ${fullName(repo)}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (): Promise<void> => {
    if (!notebook) return;
    setError(null);
    setBusy(true);
    try {
      await updateNotebook(notebook.id, { sync: null });
      await useSync.getState().refreshNotebookState(notebook.id);
      notify("info", `Notebook "${notebook.title}" unlinked from GitHub`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (active.length === 0) {
    return <p className="text-xs text-muted">Create a notebook first, then link it to this repository.</p>;
  }

  const labelClass = "block text-[11px] font-medium text-muted";
  const inputClass = "mt-0.5 w-full rounded-md border border-app bg-app px-2 py-1 text-xs";

  return (
    <div className="mt-2 space-y-2 rounded-md border border-app p-2">
      {!repo.private ? (
        <p role="note" className="flex items-start gap-1.5 text-xs text-[color:var(--warning)]">
          <AlertTriangle size={13} aria-hidden className="mt-px shrink-0" />
          This repository is public — you will be asked to confirm before publishing content.
        </p>
      ) : null}
      <div>
        <label className={labelClass} htmlFor={`link-nb-${repo.owner}-${repo.repo}`}>
          Notebook
        </label>
        <select
          id={`link-nb-${repo.owner}-${repo.repo}`}
          className={inputClass}
          value={notebookId}
          onChange={(e) => {
            setNotebookId(e.target.value);
            const next = active.find((n) => n.id === e.target.value);
            setPath(slugify(next?.title ?? ""));
          }}
        >
          {active.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
              {n.sync ? " (linked)" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor={`link-branch-${repo.owner}-${repo.repo}`}>
            Branch
          </label>
          <input
            id={`link-branch-${repo.owner}-${repo.repo}`}
            className={inputClass}
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`link-path-${repo.owner}-${repo.repo}`}>
            Folder
          </label>
          <input
            id={`link-path-${repo.owner}-${repo.repo}`}
            className={inputClass}
            value={path}
            onChange={(e) => setPath(e.target.value)}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2 pt-1">
        {linkedHere ? (
          <button
            type="button"
            disabled={busy}
            className="rounded-md border border-app px-2 py-1 text-xs hover:bg-hover disabled:opacity-50"
            onClick={() => void unlink()}
          >
            Unlink
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy || !notebook}
          className="btn-primary rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50"
          onClick={() => void link()}
        >
          Link notebook
        </button>
      </div>
    </div>
  );
}

function RepoList({ token }: { token: string }) {
  const [visibility, setVisibility] = useState<Visibility>("all");
  const [repos, setRepos] = useState<RepoSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    getSyncTransport()
      .listRepos(token, { visibility })
      .then((list) => {
        if (active) setRepos(list);
      })
      .catch((err: unknown) => {
        if (active) setLoadError(errorText(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, visibility, reloadKey]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted">Repositories</h3>
        <label className="flex items-center gap-1 text-[11px] text-muted">
          Show
          <select
            aria-label="Repository visibility"
            className="rounded border border-app bg-app px-1 py-0.5 text-[11px]"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as Visibility)}
          >
            <option value="all">All</option>
            <option value="public">Public</option>
            <option value="private">Private</option>
          </select>
        </label>
      </div>

      {loading && repos === null ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted">
          <Loader2 size={13} className="animate-spin" aria-hidden /> Loading repositories…
        </p>
      ) : null}

      {loadError ? (
        <div role="alert" className="flex items-center justify-between gap-2 text-xs text-[color:var(--danger)]">
          <span>Could not load repositories: {loadError}</span>
          <button
            type="button"
            className="rounded border border-app px-2 py-0.5 hover:bg-hover"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Retry
          </button>
        </div>
      ) : null}

      {repos && repos.length === 0 && !loading ? (
        <p className="text-xs text-muted">No repositories match this filter. Create one below.</p>
      ) : null}

      {repos && repos.length > 0 ? (
        <ul className="thin-scroll max-h-64 list-none space-y-1 overflow-y-auto p-0">
          {repos.map((repo) => {
            const key = fullName(repo);
            const isOpen = expanded === key;
            return (
              <li key={key} className="rounded-md border border-app p-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{key}</span>
                  <span className="rounded-full border border-app px-1.5 py-px text-[10px] text-muted">
                    {repo.private ? "Private" : "Public"}
                  </span>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className="flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-hover"
                    onClick={() => setExpanded(isOpen ? null : key)}
                  >
                    {isOpen ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
                    Select
                  </button>
                </div>
                {isOpen ? <LinkForm key={key} repo={repo} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      <RepoCreator
        token={token}
        onCreated={(created) => {
          setExpanded(fullName(created));
          setVisibility("all");
          setReloadKey((k) => k + 1);
        }}
      />

      <ImportSection token={token} repos={repos ?? []} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Create repository                                                    */
/* ------------------------------------------------------------------ */

function RepoCreator({ token, onCreated }: { token: string; onCreated: (repo: RepoSummary) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notify = useWorkspace((s) => s.notify);

  const create = async (): Promise<void> => {
    const trimmed = name.trim();
    if (!REPO_NAME_RE.test(trimmed)) {
      setError("Use 1–100 letters, digits, '.', '_' or '-'.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const created = await getSyncTransport().createRepo(token, {
        name: trimmed,
        private: isPrivate,
        description: description.trim() || undefined,
        autoInit: false,
      });
      setName("");
      setDescription("");
      notify("success", `Created ${fullName(created)}`);
      onCreated(created);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Create repository" className="rounded-md border border-app p-2">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-1 text-xs font-medium"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
        Create repository
      </button>
      {open ? (
        <div className="mt-2 space-y-2">
          <div>
            <label className="block text-[11px] font-medium text-muted" htmlFor="create-repo-name">
              Name
            </label>
            <input
              id="create-repo-name"
              className="mt-0.5 w-full rounded-md border border-app bg-app px-2 py-1 text-xs"
              placeholder="my-notes"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-muted" htmlFor="create-repo-desc">
              Description (optional)
            </label>
            <input
              id="create-repo-desc"
              className="mt-0.5 w-full rounded-md border border-app bg-app px-2 py-1 text-xs"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
            Private
          </label>
          {error ? (
            <p role="alert" className="text-xs text-[color:var(--danger)]">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || !name.trim()}
              className="btn-primary rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50"
              onClick={() => void create()}
            >
              {busy ? "Creating…" : "Create"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Import                                                               */
/* ------------------------------------------------------------------ */

function ImportSection({ token, repos }: { token: string; repos: RepoSummary[] }) {
  const [selectedKey, setSelectedKey] = useState("");
  const [branchOverride, setBranchOverride] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = repos.find((r) => fullName(r) === selectedKey) ?? repos[0];
  const branch = branchOverride ?? (selected?.defaultBranch || "main");

  const run = async (): Promise<void> => {
    if (!selected) return;
    const branchName = branch.trim() || "main";
    if (!BRANCH_RE.test(branchName) || branchName.includes("..")) {
      setError("Branch may only use letters, digits, '.', '_', '-' and '/'.");
      return;
    }
    const folderPath = folder.trim();
    if (folderPath && !isSafeRepoPath(folderPath)) {
      setError("Folder path must be relative and use letters, digits, '.', '_', '-' or '/'.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await importNotebookFromRepo({
        db: getRepository().database,
        transport: getSyncTransport(),
        token,
        owner: selected.owner,
        repo: selected.repo,
        branch: branchName,
        path: folderPath,
      });
      const ws = useWorkspace.getState();
      await ws.refreshNotebooks();
      await ws.selectNotebook(result.notebookId);
      const title = useWorkspace.getState().notebooks.find((n) => n.id === result.notebookId)?.title ?? "Imported notebook";
      ws.notify("success", `Imported notebook "${title}" (${result.pages} ${result.pages === 1 ? "page" : "pages"})`);
      ws.setDialog(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const labelClass = "block text-[11px] font-medium text-muted";
  const inputClass = "mt-0.5 w-full rounded-md border border-app bg-app px-2 py-1 text-xs";

  return (
    <section aria-label="Import from repository" className="space-y-2 rounded-md border border-app p-2">
      <h3 className="text-xs font-medium">Import a notebook from a repository</h3>
      <p className="text-[11px] text-muted">Reads a notebook written by this app (notebook.json). Imported content gets new ids and is not linked.</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <span className={labelClass}>Repository</span>
          <select
            aria-label="Repository to import"
            className={inputClass}
            disabled={repos.length === 0 || busy}
            value={selected ? fullName(selected) : ""}
            onChange={(e) => {
              setSelectedKey(e.target.value);
              setBranchOverride(null);
            }}
          >
            {repos.map((r) => (
              <option key={fullName(r)} value={fullName(r)}>
                {`${fullName(r)} (${r.private ? "private" : "public"})`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="import-branch">
            Import branch
          </label>
          <input id="import-branch" className={inputClass} value={branch} onChange={(e) => setBranchOverride(e.target.value)} />
        </div>
      </div>
      <div>
        <label className={labelClass} htmlFor="import-folder">
          Import folder
        </label>
        <input
          id="import-folder"
          className={inputClass}
          placeholder="Repository root"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={busy || !selected}
          className="btn-primary rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50"
          onClick={() => void run()}
        >
          {busy ? "Importing…" : "Import notebook"}
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Connected                                                            */
/* ------------------------------------------------------------------ */

function ConnectedPanel({ token }: { token: GitHubToken }) {
  return (
    <div className="mt-4 space-y-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate">
          Signed in as <strong>@{token.login}</strong>
        </span>
        <button
          type="button"
          className="rounded-md border border-app px-2.5 py-1 text-xs hover:bg-hover"
          onClick={() => void useSync.getState().signOut()}
        >
          Sign out
        </button>
      </div>
      <RepoList token={token.token} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dialog                                                               */
/* ------------------------------------------------------------------ */

export function GitHubDialog() {
  const setDialog = useWorkspace((s) => s.setDialog);
  const token = useSync((s) => s.token);

  useEffect(() => {
    void useSync.getState().hydrate();
  }, []);

  return (
    <DialogShell title="GitHub" onClose={() => setDialog(null)}>
      {token ? <ConnectedPanel token={token} /> : <DisconnectedPanel />}
    </DialogShell>
  );
}
