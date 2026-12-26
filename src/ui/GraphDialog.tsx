"use client";

import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getRepository } from "@/data/clientRepos";
import type { LinkRow } from "@/data/links";
import { buildGraph, layoutGraph, type GraphData, type GraphNode } from "@/domain/graph";
import { normalizeForSearch } from "@/domain/text";
import type { Item } from "@/domain/types";
import { useWorkspace } from "@/state/workspace";
import { DialogShell } from "./Dialogs";

const VIEW_WIDTH = 760;
const VIEW_HEIGHT = 520;
const SCALE_MIN = 0.6;
const SCALE_MAX = 2.2;
const SCALE_STEP = 0.2;
/** Show every label only while the graph stays readable; larger graphs label connected nodes only. */
const ALL_LABELS_MAX_NODES = 40;
const LABEL_MAX_CHARS = 18;

type Scope = "notebook" | "all";

interface LoadedData {
  items: Item[];
  links: LinkRow[];
}

function shortLabel(title: string): string {
  const trimmed = title.trim() || "Untitled";
  return trimmed.length > LABEL_MAX_CHARS ? `${trimmed.slice(0, LABEL_MAX_CHARS - 1)}…` : trimmed;
}

/** Distinct tags of the nodes, one entry per normalised key (first spelling wins), sorted by key. */
function tagOptionsOf(nodes: GraphNode[]): { key: string; label: string }[] {
  const byKey = new Map<string, string>();
  for (const node of nodes) {
    for (const tag of node.tags) {
      const label = tag.trim();
      if (!label) continue;
      const key = normalizeForSearch(label);
      if (!byKey.has(key)) byKey.set(key, label);
    }
  }
  return [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, label]) => ({ key, label }));
}

export function GraphDialog() {
  const setDialog = useWorkspace((s) => s.setDialog);
  const selectedNotebookId = useWorkspace((s) => s.selectedNotebookId);
  const notebooks = useWorkspace((s) => s.notebooks);
  const selectNotebook = useWorkspace((s) => s.selectNotebook);
  const selectItem = useWorkspace((s) => s.selectItem);
  const notify = useWorkspace((s) => s.notify);

  const [loaded, setLoaded] = useState<LoadedData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>(selectedNotebookId ? "notebook" : "all");
  const [tagKey, setTagKey] = useState("");
  const [scale, setScale] = useState(1);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const db = getRepository().database;
      const items = await db.items.toArray();
      const links = await db.links.toArray();
      if (!cancelled) setLoaded({ items, links });
    })().catch((err: unknown) => {
      if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not build the graph");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const notebookId = scope === "notebook" && selectedNotebookId ? selectedNotebookId : null;

  const scoped = useMemo<GraphData | null>(
    () => (loaded ? buildGraph({ items: loaded.items, links: loaded.links, notebookId }) : null),
    [loaded, notebookId],
  );
  const tagOptions = useMemo(() => (scoped ? tagOptionsOf(scoped.nodes) : []), [scoped]);
  const activeTag = tagOptions.some((t) => t.key === tagKey) ? tagKey : "";

  const graph = useMemo<GraphData | null>(
    () =>
      loaded && activeTag
        ? buildGraph({ items: loaded.items, links: loaded.links, notebookId, tag: activeTag })
        : scoped,
    [loaded, notebookId, activeTag, scoped],
  );

  const positions = useMemo(
    () => (graph ? layoutGraph(graph.nodes, graph.edges, { width: VIEW_WIDTH, height: VIEW_HEIGHT }) : {}),
    [graph],
  );

  const notebookTitle = useMemo(() => new Map(notebooks.map((n) => [n.id, n.title])), [notebooks]);
  const liveLibraryEmpty = loaded !== null && !loaded.items.some((i) => i.kind === "page" && i.trashedAt === null);

  const openNode = async (node: GraphNode): Promise<void> => {
    try {
      await selectNotebook(node.notebookId);
      await selectItem(node.id);
      setDialog(null);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not open the page");
    }
  };

  const labelAll = graph !== null && graph.nodes.length <= ALL_LABELS_MAX_NODES;
  const zoomTo = (next: number): void => setScale(Math.min(SCALE_MAX, Math.max(SCALE_MIN, Number(next.toFixed(2)))));

  return (
    <DialogShell title="Knowledge graph" onClose={() => setDialog(null)} wide>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <select
          aria-label="Graph scope"
          className="rounded-md border border-app bg-app px-2 py-1"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value as Scope);
            setTagKey("");
          }}
        >
          <option value="notebook" disabled={!selectedNotebookId}>
            Current notebook
          </option>
          <option value="all">All notebooks</option>
        </select>
        <select
          aria-label="Filter by tag"
          className="rounded-md border border-app bg-app px-2 py-1"
          value={activeTag}
          onChange={(e) => setTagKey(e.target.value)}
        >
          <option value="">All tags</option>
          {tagOptions.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in" onClick={() => zoomTo(scale + SCALE_STEP)}>
            <ZoomIn size={16} aria-hidden />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => zoomTo(scale - SCALE_STEP)}>
            <ZoomOut size={16} aria-hidden />
          </button>
          <button type="button" className="icon-btn" aria-label="Reset zoom" title="Reset zoom" onClick={() => setScale(1)}>
            <RotateCcw size={16} aria-hidden />
          </button>
        </div>
      </div>

      {graph ? (
        <p className="mt-2 text-xs text-muted">
          {`${graph.nodes.length} pages · ${graph.edges.length} links${graph.truncated ? " · showing a subset" : ""}`}
        </p>
      ) : null}

      <div className="mt-2 overflow-hidden rounded-md border border-app">
        {loadError ? (
          <p role="alert" className="p-6 text-sm text-[color:var(--danger)]">
            {loadError}
          </p>
        ) : !graph ? (
          <p className="p-6 text-sm text-muted">Building graph…</p>
        ) : graph.nodes.length === 0 ? (
          <p className="p-6 text-sm text-muted">
            {liveLibraryEmpty ? "Create pages to see the graph." : "No pages match the current filters."}
          </p>
        ) : (
          <svg viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} role="img" aria-label="Knowledge graph" className="block h-auto w-full text-muted">
            <rect x={0.5} y={0.5} width={VIEW_WIDTH - 1} height={VIEW_HEIGHT - 1} fill="none" stroke="currentColor" opacity={0.2} />
            <g transform={`translate(${VIEW_WIDTH / 2} ${VIEW_HEIGHT / 2}) scale(${scale}) translate(${-VIEW_WIDTH / 2} ${-VIEW_HEIGHT / 2})`}>
              {graph.edges.map((edge) => {
                const a = positions[edge.from];
                const b = positions[edge.to];
                if (!a || !b) return null;
                return (
                  <line
                    key={`${edge.from}|${edge.to}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="currentColor"
                    opacity={0.25}
                  />
                );
              })}
              {graph.nodes.map((node) => {
                const p = positions[node.id];
                if (!p) return null;
                const radius = 5 + Math.min(9, node.degree * 1.5);
                const showLabel = labelAll || node.degree > 0;
                const activate = (): void => void openNode(node);
                return (
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open page ${node.title}`}
                    className="cursor-pointer"
                    onClick={activate}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        activate();
                      }
                    }}
                  >
                    <title>{`${node.title} — ${notebookTitle.get(node.notebookId) ?? ""}`}</title>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={radius}
                      fill={node.degree > 0 ? "var(--accent)" : "var(--text-muted)"}
                    />
                    {showLabel ? (
                      <text x={p.x} y={p.y - radius - 3} textAnchor="middle" fontSize={11} fill="currentColor">
                        {shortLabel(node.title)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>

      {graph && graph.nodes.length > 0 && graph.edges.length === 0 ? (
        <p className="mt-2 text-xs text-muted">No page links yet — type [[ in the editor to connect pages.</p>
      ) : null}
    </DialogShell>
  );
}
