"use client";

import { Archive, GitBranch, Cloud, History, Loader2, RefreshCw, Star } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import { ancestorChain } from "@/domain/tree";
import { countWords, normalizeTags, plainTextFromDoc } from "@/domain/text";
import { extractHeadings } from "@/domain/toc";
import type { DocNode, Item, Notebook } from "@/domain/types";
import { useSync, type AutoSyncMode, type NotebookSyncState } from "@/state/sync";
import { useWorkspace, type InspectorTab } from "@/state/workspace";

type Tab = InspectorTab;

function collectLinks(doc: DocNode): string[] {
  const out = new Set<string>();
  const walk = (node: DocNode): void => {
    for (const mark of node.marks ?? []) {
      if (mark.type === "link" && typeof mark.attrs?.href === "string") out.add(mark.attrs.href);
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...out];
}

/** Wiki link labels whose target is not set yet (`targetItemId` empty), deduplicated, in document order. */
function collectUnresolvedWikiLinks(doc: DocNode): string[] {
  const out = new Set<string>();
  const walk = (node: DocNode): void => {
    if (node.type === "wikiLink") {
      const target = node.attrs?.targetItemId;
      if (typeof target !== "string" || target.length === 0) {
        const label = typeof node.attrs?.label === "string" ? node.attrs.label.trim() : "";
        out.add(label);
      }
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...out];
}

interface BacklinkView {
  id: string;
  itemId: string;
  notebookId: string;
  title: string;
  crumbs: string[];
}

interface OutboundView {
  id: string;
  itemId: string;
  notebookId: string;
  title: string | null;
}

/** Resolve the pages that link to `itemId`, skipping missing or trashed sources. */
async function loadBacklinks(itemId: string, currentNotebookId: string, currentItems: Item[]): Promise<BacklinkView[]> {
  const repo = getRepository();
  const rows = await repo.listBacklinks(itemId);
  const notebookItems = new Map<string, Item[]>();
  const out: BacklinkView[] = [];
  for (const row of rows) {
    const source = await repo.getItem(row.fromItemId).catch(() => null);
    if (!source || source.trashedAt !== null) continue;
    let pool: Item[];
    if (source.notebookId === currentNotebookId) {
      pool = currentItems;
    } else {
      let cached = notebookItems.get(source.notebookId);
      if (!cached) {
        cached = await repo.listItems(source.notebookId, { includeArchived: true, includeTrashed: true });
        notebookItems.set(source.notebookId, cached);
      }
      pool = cached;
    }
    const chain = ancestorChain([...pool, source], source.id);
    const notebookTitle = await repo
      .getNotebook(row.notebookId)
      .then((nb) => nb.title)
      .catch(() => "Notebook");
    out.push({
      id: row.id,
      itemId: source.id,
      notebookId: source.notebookId,
      title: source.title,
      crumbs: [notebookTitle, ...chain.slice(0, -1).map((c) => c.title)],
    });
  }
  return out;
}

/** Resolve the wiki targets linked from `itemId`; a missing or trashed target gets `title: null`. */
async function loadOutbound(itemId: string): Promise<OutboundView[]> {
  const repo = getRepository();
  const rows = await repo.listOutbound(itemId);
  const out: OutboundView[] = [];
  for (const row of rows) {
    const target = await repo.getItem(row.toItemId).catch(() => null);
    const live = target && target.trashedAt === null ? target : null;
    out.push({
      id: row.id,
      itemId: row.toItemId,
      notebookId: live?.notebookId ?? row.notebookId,
      title: live ? live.title : null,
    });
  }
  return out;
}

function RefRowButton({ title, crumbs, onClick }: { title: string; crumbs?: string[]; onClick: () => void }) {
  return (
    <button
      type="button"
      className="block w-full rounded px-1.5 py-1 text-left hover:bg-hover"
      title={crumbs ? [...crumbs, title].join(" › ") : title}
      onClick={onClick}
    >
      <span className="block truncate font-medium">{title}</span>
      {crumbs && crumbs.length > 0 ? <span className="block truncate text-[11px] text-muted">{crumbs.join(" › ")}</span> : null}
    </button>
  );
}

/** Refs tab: backlinks (pages linking here) plus outgoing links (wiki, unresolved wiki, external). */
function RefsTab({ item, doc, saveStatus }: { item: Item | undefined; doc: DocNode | null; saveStatus: string }) {
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const selectItem = useWorkspace((s) => s.selectItem);
  const [backlinks, setBacklinks] = useState<{ loading: boolean; rows: BacklinkView[] }>({ loading: false, rows: [] });
  const [outbound, setOutbound] = useState<{ loading: boolean; rows: OutboundView[] }>({ loading: false, rows: [] });
  const itemId = item?.id ?? null;
  const notebookId = item?.notebookId ?? null;

  // Reload after each save completes so links written by saveDoc are picked up.
  useEffect(() => {
    if (!itemId || !notebookId) {
      setBacklinks({ loading: false, rows: [] });
      setOutbound({ loading: false, rows: [] });
      return;
    }
    let cancelled = false;
    setBacklinks((prev) => ({ loading: true, rows: prev.rows }));
    setOutbound((prev) => ({ loading: true, rows: prev.rows }));
    const currentItems = useWorkspace.getState().items;
    void loadBacklinks(itemId, notebookId, currentItems)
      .then((rows) => {
        if (!cancelled) setBacklinks({ loading: false, rows });
      })
      .catch(() => {
        if (!cancelled) setBacklinks({ loading: false, rows: [] });
      });
    void loadOutbound(itemId)
      .then((rows) => {
        if (!cancelled) setOutbound({ loading: false, rows });
      })
      .catch(() => {
        if (!cancelled) setOutbound({ loading: false, rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, notebookId, saveStatus]);

  const unresolved = useMemo(() => (doc ? collectUnresolvedWikiLinks(doc) : []), [doc]);
  const externalLinks = useMemo(() => (doc ? collectLinks(doc) : []), [doc]);
  const outboundEmpty = outbound.rows.length === 0 && unresolved.length === 0 && externalLinks.length === 0;

  const navigateTo = async (targetNotebookId: string, targetItemId: string): Promise<void> => {
    await selectNotebook(targetNotebookId);
    await selectItem(targetItemId);
  };

  if (!item) return <p className="text-xs text-muted">Select a page to see its links.</p>;

  return (
    <div className="space-y-3 text-xs">
      <section aria-label="Linked from">
        <h3 className="font-medium text-muted">Linked from</h3>
        {backlinks.loading && backlinks.rows.length === 0 ? (
          <p className="mt-1 text-muted">Loading…</p>
        ) : backlinks.rows.length === 0 ? (
          <div className="mt-1 space-y-0.5 text-muted">
            <p>No pages link to this page yet.</p>
            <p className="text-[11px]">Type [[ in the editor to link another page.</p>
          </div>
        ) : (
          <ul className="mt-1 list-none space-y-0.5 p-0">
            {backlinks.rows.map((row) => (
              <li key={row.id}>
                <RefRowButton
                  title={row.title}
                  crumbs={row.crumbs}
                  onClick={() => void navigateTo(row.notebookId, row.itemId)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Links in this page">
        <h3 className="font-medium text-muted">Links in this page</h3>
        {outboundEmpty ? <p className="mt-1 text-muted">No links yet.</p> : null}
        {outbound.rows.length > 0 ? (
          <ul className="mt-1 list-none space-y-0.5 p-0">
            {outbound.rows.map((row) => (
              <li key={row.id}>
                {row.title === null ? (
                  <div className="px-1.5 py-1 text-muted">Missing page</div>
                ) : (
                  <RefRowButton title={row.title} onClick={() => void navigateTo(row.notebookId, row.itemId)} />
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {unresolved.length > 0 ? (
          <ul className="mt-1 list-none space-y-0.5 p-0">
            {unresolved.map((label) => (
              <li key={`unresolved:${label}`} className="px-1.5 py-1 text-muted">
                [[{label}]] (not created)
              </li>
            ))}
          </ul>
        ) : null}
        {externalLinks.length > 0 ? (
          <ul className="mt-1 list-none space-y-1 p-0">
            {externalLinks.map((href) => (
              <li key={href} className="truncate">
                <a className="text-[color:var(--accent)] underline" href={href} target="_blank" rel="noopener noreferrer">
                  {href}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString();
}

function SyncStatusBadge({ state }: { state: NotebookSyncState | undefined }) {
  const phase = state?.phase ?? "idle";
  if (phase === "syncing") {
    return (
      <span className="flex items-center gap-1 text-muted">
        <Loader2 size={12} className="animate-spin" aria-hidden /> Syncing…
      </span>
    );
  }
  if (phase === "synced") return <span className="font-medium text-[color:var(--success)]">● Synced</span>;
  if (phase === "error") {
    return (
      <span className="font-medium text-[color:var(--danger)]" title={state?.error ?? undefined}>
        Error
      </span>
    );
  }
  if (phase === "needs-public-confirmation") {
    return <span className="font-medium text-[color:var(--warning)]">Needs public confirmation</span>;
  }
  if (phase === "offline-queued") return <span className="text-[color:var(--warning)]">Offline — queued</span>;
  return <span className="text-muted">Idle</span>;
}

function reportSummary(state: NotebookSyncState | undefined): { text: string; title?: string } | null {
  const report = state?.lastReport;
  if (!report) return null;
  const parts: string[] = [];
  if (report.pushed > 0) parts.push(`↑${report.pushed}`);
  if (report.pulled > 0) parts.push(`↓${report.pulled}`);
  if (report.deleted > 0) parts.push(`${report.deleted} deleted`);
  if (report.assetsPulled > 0) parts.push(`${report.assetsPulled} asset${report.assetsPulled === 1 ? "" : "s"}`);
  if (parts.length === 0) return null;
  const lossy = report.lossy.length;
  return {
    text: parts.join(" "),
    title: lossy > 0 ? `${lossy} not fully preserved: ${report.lossy.join("; ")}` : undefined,
  };
}

function AutoSyncControl() {
  const mode = useSync((s) => s.autoSyncMode);
  const intervalMinutes = useSync((s) => s.syncIntervalMinutes);
  const notify = useWorkspace((s) => s.notify);
  const [draft, setDraft] = useState(String(intervalMinutes));

  useEffect(() => {
    setDraft(String(intervalMinutes));
  }, [intervalMinutes]);

  const apply = async (nextMode: AutoSyncMode, minutes?: number): Promise<void> => {
    try {
      await useSync.getState().setAutoSync(nextMode, minutes);
    } catch (err) {
      notify("error", `Could not save auto-sync: ${errorText(err)}`);
    }
  };

  const commitInterval = (): void => {
    const next = Number(draft);
    if (!Number.isInteger(next) || next < 1 || next > 1440) {
      notify("error", "Sync interval must be a whole number of minutes between 1 and 1440");
      setDraft(String(intervalMinutes));
      return;
    }
    if (next !== intervalMinutes) void apply("interval", next);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <label className="flex items-center gap-1 text-muted" htmlFor="insp-autosync">
        Auto-sync
      </label>
      <select
        id="insp-autosync"
        className="rounded border border-app bg-app px-1 py-0.5 text-[11px]"
        value={mode}
        onChange={(e) => void apply(e.target.value as AutoSyncMode)}
      >
        <option value="manual">Manual</option>
        <option value="after-save">After save</option>
        <option value="interval">Every N minutes</option>
      </select>
      {mode === "interval" ? (
        <>
          <input
            id="insp-interval"
            aria-label="Interval in minutes"
            type="number"
            min={1}
            max={1440}
            step={1}
            className="w-16 rounded border border-app bg-app px-1 py-0.5 text-[11px]"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitInterval}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitInterval();
            }}
          />
          <span className="text-muted">min</span>
        </>
      ) : null}
    </div>
  );
}

/** GitHub sync card (docs/plan-options-1-4.md §1.4). Notebook-scoped status; the store owns the work. */
function GitHubSyncSection({ notebook, itemId }: { notebook: Notebook | undefined; itemId: string | null }) {
  const notebookId = notebook?.id ?? null;
  const link = notebook?.sync ?? null;
  const isLinked = link !== null;
  const token = useSync((s) => s.token);
  const state = useSync((s) => (notebookId ? s.byNotebook[notebookId] : undefined));
  const setDialog = useWorkspace((s) => s.setDialog);

  useEffect(() => {
    if (!notebookId || !isLinked) return;
    void useSync.getState().refreshNotebookState(notebookId);
  }, [notebookId, isLinked, itemId]);

  const syncing = state?.phase === "syncing";
  const report = reportSummary(state);
  const lastSynced = state?.lastSyncedAt ?? link?.lastSyncedAt ?? null;
  const pending = state?.pendingOutbox ?? 0;
  const conflicts = state?.conflictCount ?? 0;

  return (
    <section aria-label="GitHub sync status" className="border-t border-app p-3 text-xs">
      {link ? (
        <div className="space-y-1.5">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <GitBranch size={13} aria-hidden /> GitHub sync
          </h3>
          <div className="truncate text-muted" title={`${link.owner}/${link.repo} · ${link.branch} · ${link.path}`}>
            {link.owner}/{link.repo} · {link.branch}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <SyncStatusBadge state={state} />
            {state?.phase === "error" && state.error ? (
              <span className="min-w-0 truncate text-muted">{state.error}</span>
            ) : null}
            {state?.phase === "needs-public-confirmation" ? (
              <button
                type="button"
                className="rounded border border-app px-1.5 py-0.5 hover:bg-hover"
                onClick={() => notebookId && void useSync.getState().confirmPublicAndSync(notebookId)}
              >
                Confirm &amp; sync
              </button>
            ) : null}
          </div>
          <div className="text-muted">Last synced: {lastSynced ? formatTime(lastSynced) : "never"}</div>
          {pending > 0 ? <div className="text-muted">{pending} queued changes</div> : null}
          {conflicts > 0 ? (
            <div>
              <button
                type="button"
                className="inline-block rounded-full border border-app px-1.5 py-px text-[color:var(--warning)] hover:bg-hover"
                title="Choose which version to keep for each conflicting page"
                onClick={() => notebookId && setDialog({ kind: "conflicts", notebookId })}
              >
                Resolve conflicts ({conflicts})
              </button>
            </div>
          ) : null}
          {report ? (
            <div className="text-muted" title={report.title}>
              Last run: {report.text}
            </div>
          ) : null}
          <div className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              className="btn-primary rounded px-2 py-1 text-[11px] font-medium disabled:opacity-50"
              disabled={syncing || !token}
              title={token ? "Sync this notebook now" : "Connect GitHub first"}
              onClick={() => notebookId && void useSync.getState().syncNow(notebookId)}
            >
              Sync now
            </button>
            <button
              type="button"
              className="flex items-center gap-1 rounded border border-app px-2 py-1 text-[11px] hover:bg-hover"
              title="Browse past versions and restore a page"
              onClick={() => notebookId && setDialog({ kind: "history", notebookId })}
            >
              <History size={12} aria-hidden /> History…
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="GitHub settings"
              title="GitHub settings…"
              onClick={() => setDialog({ kind: "github" })}
            >
              <Cloud size={14} aria-hidden />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh status"
              title="Refresh status"
              onClick={() => notebookId && void useSync.getState().refreshNotebookState(notebookId)}
            >
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-app bg-panel-2 px-2 py-0.5 text-[11px] text-muted"
            title="Not linked to GitHub. Everything is stored on this device and works offline."
          >
            <GitBranch size={12} aria-hidden /> Offline · Local only
          </span>
          {notebook ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className="rounded border border-app px-2 py-1 hover:bg-hover"
                onClick={() => setDialog({ kind: "github" })}
              >
                {token ? "Link repository…" : "Connect GitHub…"}
              </button>
            </div>
          ) : null}
        </div>
      )}
      <AutoSyncControl />
    </section>
  );
}

export function InspectorPanel() {
  const tab = useWorkspace((s) => s.inspectorTab);
  const setTab = useWorkspace((s) => s.setInspectorTab);
  const doc = useWorkspace((s) => s.doc);
  const item = useWorkspace((s) => s.items.find((i) => i.id === s.selectedItemId));
  const notebook = useWorkspace((s) => s.notebooks.find((n) => n.id === s.selectedNotebookId));
  const updateItem = useWorkspace((s) => s.updateItem);
  const archiveItem = useWorkspace((s) => s.archiveItem);
  const toggleFavorite = useWorkspace((s) => s.toggleFavorite);
  const setDialog = useWorkspace((s) => s.setDialog);
  const flushSave = useWorkspace((s) => s.flushSave);
  const saveStatus = useWorkspace((s) => s.saveStatus);

  const headings = useMemo(() => (doc ? extractHeadings(doc) : []), [doc]);
  const words = useMemo(() => (doc ? countWords(plainTextFromDoc(doc)) : 0), [doc]);
  const [tagInput, setTagInput] = useState("");

  const scrollToHeading = (index: number): void => {
    const nodes = document.querySelectorAll(".pkms-editor .ProseMirror h1, .pkms-editor .ProseMirror h2, .pkms-editor .ProseMirror h3, .pkms-editor .ProseMirror h4, .pkms-editor .ProseMirror h5, .pkms-editor .ProseMirror h6");
    const target = nodes[index];
    if (target && "scrollIntoView" in target) {
      (target as HTMLElement).scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const addTags = async (): Promise<void> => {
    if (!item) return;
    const incoming = tagInput.split(",").map((t) => t.trim()).filter(Boolean);
    if (incoming.length === 0) return;
    setTagInput("");
    await updateItem(item.id, { tags: normalizeTags([...item.tags, ...incoming]) });
  };

  const tabBtn = (id: Tab, label: string): React.ReactNode => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      className={`rounded px-2 py-1 text-xs ${tab === id ? "bg-active font-medium" : "text-muted hover:bg-hover"}`}
      onClick={() => setTab(id)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-app">
      <div role="tablist" aria-label="Inspector" className="flex gap-1 border-b border-app px-2 py-2">
        {tabBtn("index", "Index")}
        {tabBtn("props", "Properties")}
        {tabBtn("refs", "Refs")}
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "index" ? (
          headings.length === 0 ? (
            <p className="text-xs text-muted">Add headings (H1–H6) and they will appear here as an automatic outline.</p>
          ) : (
            <ol className="list-none space-y-0.5 p-0">
              {headings.map((h) => (
                <li key={h.index}>
                  <button
                    type="button"
                    className="w-full truncate rounded px-1.5 py-1 text-left text-xs hover:bg-hover"
                    style={{ paddingLeft: 6 + (h.level - 1) * 12 }}
                    onClick={() => scrollToHeading(h.index)}
                  >
                    {h.text}
                  </button>
                </li>
              ))}
            </ol>
          )
        ) : null}

        {tab === "props" ? (
          item ? (
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-medium text-muted">Title</div>
                <div className="mt-0.5 break-words text-sm">{item.title}</div>
              </div>
              <div>
                <label className="font-medium text-muted" htmlFor="insp-tags">
                  Tags
                </label>
                <div className="mt-1 flex flex-wrap gap-1">
                  {item.tags.length === 0 ? <span className="text-muted">No tags</span> : null}
                  {item.tags.map((tag) => (
                    <span key={tag} className="flex items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5">
                      {tag}
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() => void updateItem(item.id, { tags: item.tags.filter((t) => t !== tag) })}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <input
                  id="insp-tags"
                  className="mt-1 w-full rounded border border-app bg-app px-2 py-1 text-xs"
                  placeholder="Add tags (comma separated)"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addTags();
                    }
                  }}
                  onBlur={() => void addTags()}
                />
              </div>
              {item.kind === "page" ? (
                <div className="flex justify-between">
                  <span className="text-muted">Words</span>
                  <span>{words}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span className="text-muted">Created</span>
                <span>{new Date(item.createdAt).toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Updated</span>
                <span>{new Date(item.updatedAt).toLocaleString()}</span>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  className="flex items-center gap-1 rounded border border-app px-2 py-1 hover:bg-hover"
                  onClick={() => void toggleFavorite(item.id, !item.favorite)}
                >
                  <Star size={12} className={item.favorite ? "text-[color:var(--warning)]" : ""} />
                  {item.favorite ? "Unfavorite" : "Favorite"}
                </button>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded border border-app px-2 py-1 hover:bg-hover"
                  onClick={() => {
                    void flushSave().then(() => archiveItem(item.id, true));
                  }}
                >
                  <Archive size={12} /> Archive
                </button>
                {item.kind === "page" ? (
                  <button
                    type="button"
                    className="rounded border border-app px-2 py-1 hover:bg-hover"
                    onClick={() => setDialog({ kind: "export", notebookId: item.notebookId, itemId: item.id })}
                  >
                    Export…
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">Select a page to see its properties.</p>
          )
        ) : null}

        {tab === "refs" ? <RefsTab item={item} doc={doc} saveStatus={saveStatus} /> : null}
      </div>

      <GitHubSyncSection notebook={notebook} itemId={item?.id ?? null} />
    </div>
  );
}
