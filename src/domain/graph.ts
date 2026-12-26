import { normalizeForSearch } from "./text";

/**
 * Knowledge graph model (docs/plan-options-1-4.md §2.4). Pure and deterministic: no I/O, no
 * randomness. Nodes are pages; edges are the undirected wiki links between them.
 */

export interface GraphInputItem {
  id: string;
  notebookId: string;
  kind: "chapter" | "page";
  title: string;
  tags: string[];
  trashedAt: number | null;
  archivedAt?: number | null;
}

export interface GraphInputLink {
  fromItemId: string;
  toItemId: string;
}

export interface GraphNode {
  id: string;
  title: string;
  notebookId: string;
  degree: number;
  tags: string[];
}

export interface GraphEdge {
  from: string;
  to: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  truncated: boolean;
}

export const GRAPH_DEFAULT_MAX_NODES = 800;

/** Plain code-unit comparison so the ordering never depends on the runtime locale. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareNodes(a: GraphNode, b: GraphNode): number {
  return compareText(a.notebookId, b.notebookId) || compareText(a.title, b.title) || compareText(a.id, b.id);
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

function degreesOf(ids: Iterable<string>, edges: GraphEdge[]): Map<string, number> {
  const degree = new Map<string, number>();
  for (const id of ids) degree.set(id, 0);
  for (const edge of edges) {
    degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
    degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
  }
  return degree;
}

export function buildGraph(input: {
  items: GraphInputItem[];
  links: GraphInputLink[];
  notebookId?: string | null;
  tag?: string | null;
  maxNodes?: number;
}): GraphData {
  const tagKey = input.tag?.trim() ? normalizeForSearch(input.tag.trim()) : null;
  const maxNodes = Math.max(0, Math.floor(input.maxNodes ?? GRAPH_DEFAULT_MAX_NODES));

  // 1. Pages only, not trashed, optionally scoped to one notebook and one tag.
  const included = new Map<string, GraphNode>();
  for (const item of input.items) {
    if (item.kind !== "page" || item.trashedAt !== null) continue;
    if (input.notebookId && item.notebookId !== input.notebookId) continue;
    if (tagKey !== null && !item.tags.some((t) => normalizeForSearch(t.trim()) === tagKey)) continue;
    included.set(item.id, { id: item.id, title: item.title, notebookId: item.notebookId, degree: 0, tags: [...item.tags] });
  }

  // 2. Links with both ends included, undirected, deduplicated, no self loops.
  const seen = new Set<string>();
  let edges: GraphEdge[] = [];
  for (const link of input.links) {
    if (link.fromItemId === link.toItemId) continue;
    if (!included.has(link.fromItemId) || !included.has(link.toItemId)) continue;
    const key = edgeKey(link.fromItemId, link.toItemId);
    if (seen.has(key)) continue;
    seen.add(key);
    const [from, to] = link.fromItemId < link.toItemId ? [link.fromItemId, link.toItemId] : [link.toItemId, link.fromItemId];
    edges.push({ from, to });
  }

  // 3. Cap the node count: keep the highest-degree nodes (deterministic tie-break).
  let nodes = [...included.values()];
  let truncated = false;
  if (nodes.length > maxNodes) {
    const degree = degreesOf(included.keys(), edges);
    const ranked = [...nodes].sort(
      (a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || compareNodes(a, b),
    );
    const kept = new Set(ranked.slice(0, maxNodes).map((n) => n.id));
    nodes = nodes.filter((n) => kept.has(n.id));
    edges = edges.filter((e) => kept.has(e.from) && kept.has(e.to));
    truncated = true;
  }

  // 4. Degree on the final edges, deterministic ordering.
  const degree = degreesOf(
    nodes.map((n) => n.id),
    edges,
  );
  for (const node of nodes) node.degree = degree.get(node.id) ?? 0;
  nodes.sort(compareNodes);
  edges.sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to));

  return { nodes, edges, truncated };
}

const LAYOUT_WIDTH = 760;
const LAYOUT_HEIGHT = 520;
const LAYOUT_PADDING = 24;
const LAYOUT_ITERATIONS = 300;

/**
 * Fruchterman–Reingold force layout on a `width × height` canvas. Initial positions sit on a circle
 * ordered by node id, so the same input always yields the same output. O(n²) per iteration.
 */
export function layoutGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  opts: { width?: number; height?: number; iterations?: number } = {},
): Record<string, { x: number; y: number }> {
  const width = opts.width ?? LAYOUT_WIDTH;
  const height = opts.height ?? LAYOUT_HEIGHT;
  const iterations = Math.max(0, Math.floor(opts.iterations ?? LAYOUT_ITERATIONS));
  const ids = [...new Set(nodes.map((n) => n.id))].sort(compareText);
  const n = ids.length;
  const out: Record<string, { x: number; y: number }> = {};
  if (n === 0) return out;

  const minX = LAYOUT_PADDING;
  const minY = LAYOUT_PADDING;
  const maxX = Math.max(minX, width - LAYOUT_PADDING);
  const maxY = Math.max(minY, height - LAYOUT_PADDING);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.max(0, Math.min(maxX - cx, maxY - cy) * 0.9);

  const index = new Map<string, number>();
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  ids.forEach((id, i) => {
    index.set(id, i);
    const angle = (2 * Math.PI * i) / n;
    x[i] = cx + radius * Math.cos(angle);
    y[i] = cy + radius * Math.sin(angle);
  });

  const pairs: [number, number][] = [];
  for (const edge of edges) {
    const a = index.get(edge.from);
    const b = index.get(edge.to);
    if (a === undefined || b === undefined || a === b) continue;
    pairs.push([a, b]);
  }

  if (n === 1) {
    out[ids[0]!] = { x: round2(cx), y: round2(cy) };
    return out;
  }

  const area = Math.max(1, (maxX - minX) * (maxY - minY));
  const k = Math.sqrt(area / n);
  const t0 = Math.max(maxX - minX, maxY - minY) / 10;
  const dispX = new Float64Array(n);
  const dispY = new Float64Array(n);

  for (let it = 0; it < iterations; it++) {
    dispX.fill(0);
    dispY.fill(0);

    // Repulsion between every pair (k² / d).
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = x[i]! - x[j]!;
        let dy = y[i]! - y[j]!;
        let d = Math.sqrt(dx * dx + dy * dy);
        if (d < 1e-6) {
          // Coincident nodes: deterministic nudge derived from the indices only.
          dx = ((i * 31 + j * 17) % 7) - 3 || 1;
          dy = ((i * 13 + j * 29) % 5) - 2 || 1;
          d = Math.sqrt(dx * dx + dy * dy);
        }
        const force = (k * k) / d;
        const ux = (dx / d) * force;
        const uy = (dy / d) * force;
        dispX[i]! += ux;
        dispY[i]! += uy;
        dispX[j]! -= ux;
        dispY[j]! -= uy;
      }
    }

    // Attraction along edges (d² / k).
    for (const [a, b] of pairs) {
      const dx = x[a]! - x[b]!;
      const dy = y[a]! - y[b]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 1e-9) continue;
      const force = (d * d) / k;
      const ux = (dx / d) * force;
      const uy = (dy / d) * force;
      dispX[a]! -= ux;
      dispY[a]! -= uy;
      dispX[b]! += ux;
      dispY[b]! += uy;
    }

    // Linear cooling; each node moves at most `temperature` per iteration.
    const temperature = Math.max(0.01, t0 * (1 - it / iterations));
    for (let i = 0; i < n; i++) {
      const dx = dispX[i]!;
      const dy = dispY[i]!;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) {
        const step = Math.min(len, temperature) / len;
        x[i] = x[i]! + dx * step;
        y[i] = y[i]! + dy * step;
      }
      x[i] = Math.min(maxX, Math.max(minX, x[i]!));
      y[i] = Math.min(maxY, Math.max(minY, y[i]!));
    }
  }

  ids.forEach((id, i) => {
    out[id] = { x: round2(x[i]!), y: round2(y[i]!) };
  });
  return out;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
