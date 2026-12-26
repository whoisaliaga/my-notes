import { describe, expect, it } from "vitest";
import { buildGraph, layoutGraph, type GraphInputItem, type GraphInputLink } from "./graph";

function page(id: string, extra: Partial<GraphInputItem> = {}): GraphInputItem {
  return { id, notebookId: "nb1", kind: "page", title: `Title ${id}`, tags: [], trashedAt: null, ...extra };
}

describe("buildGraph: filtering", () => {
  it("keeps only live pages and drops chapters, trashed pages and dangling links", () => {
    const items: GraphInputItem[] = [
      page("a"),
      page("b"),
      page("trashed", { trashedAt: 5 }),
      { ...page("chap"), kind: "chapter" },
    ];
    const links: GraphInputLink[] = [
      { fromItemId: "a", toItemId: "b" },
      { fromItemId: "a", toItemId: "trashed" },
      { fromItemId: "a", toItemId: "chap" },
      { fromItemId: "a", toItemId: "missing" },
    ];
    const graph = buildGraph({ items, links });
    expect(graph.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(graph.edges).toEqual([{ from: "a", to: "b" }]);
    expect(graph.truncated).toBe(false);
  });

  it("filters by notebook and keeps only links with both ends in the selection", () => {
    const items = [page("a"), page("b", { notebookId: "nb2" }), page("c")];
    const links = [
      { fromItemId: "a", toItemId: "b" },
      { fromItemId: "a", toItemId: "c" },
    ];
    const graph = buildGraph({ items, links, notebookId: "nb1" });
    expect(graph.nodes.map((n) => n.id)).toEqual(["a", "c"]);
    expect(graph.edges).toEqual([{ from: "a", to: "c" }]);
  });

  it("filters by tag case- and diacritic-insensitively", () => {
    const items = [page("a", { tags: ["Linux"] }), page("b", { tags: ["Sistemas"] }), page("c", { tags: ["sístémas"] })];
    const links = [
      { fromItemId: "a", toItemId: "b" },
      { fromItemId: "b", toItemId: "c" },
    ];
    const graph = buildGraph({ items, links, tag: "linux" });
    expect(graph.nodes.map((n) => n.id)).toEqual(["a"]);
    expect(graph.edges).toEqual([]);
    const sistemas = buildGraph({ items, links, tag: "SISTEMAS" });
    expect(sistemas.nodes.map((n) => n.id)).toEqual(["b", "c"]);
    expect(sistemas.edges).toEqual([{ from: "b", to: "c" }]);
  });
});

describe("buildGraph: edges and degree", () => {
  it("dedupes undirected links, drops self loops, and normalises endpoint order", () => {
    const items = [page("a"), page("b"), page("c")];
    const links = [
      { fromItemId: "b", toItemId: "a" },
      { fromItemId: "a", toItemId: "b" },
      { fromItemId: "a", toItemId: "a" },
      { fromItemId: "c", toItemId: "a" },
    ];
    const graph = buildGraph({ items, links });
    expect(graph.edges).toEqual([
      { from: "a", to: "b" },
      { from: "a", to: "c" },
    ]);
  });

  it("computes degree on the final edges and keeps isolated nodes", () => {
    const items = [page("a"), page("b"), page("c"), page("lonely")];
    const links = [
      { fromItemId: "a", toItemId: "b" },
      { fromItemId: "b", toItemId: "a" },
      { fromItemId: "c", toItemId: "a" },
    ];
    const graph = buildGraph({ items, links });
    const degree = Object.fromEntries(graph.nodes.map((n) => [n.id, n.degree]));
    expect(degree).toEqual({ a: 2, b: 1, c: 1, lonely: 0 });
  });

  it("orders nodes by notebook, then title, then id", () => {
    const items = [
      page("z", { notebookId: "nb1", title: "Beta" }),
      page("y", { notebookId: "nb1", title: "Alpha" }),
      page("x", { notebookId: "nb0", title: "Zeta" }),
    ];
    const graph = buildGraph({ items, links: [] });
    expect(graph.nodes.map((n) => n.id)).toEqual(["x", "y", "z"]);
  });
});

describe("buildGraph: maxNodes truncation", () => {
  it("keeps the highest-degree nodes with a deterministic tie-break and marks truncated", () => {
    // hub has degree 3; p1..p3 have degree 1; q1 and q2 have degree 0.
    const items = [page("hub"), page("p1"), page("p2"), page("p3"), page("q1"), page("q2")];
    const links = [
      { fromItemId: "hub", toItemId: "p1" },
      { fromItemId: "hub", toItemId: "p2" },
      { fromItemId: "hub", toItemId: "p3" },
    ];
    const first = buildGraph({ items, links, maxNodes: 3 });
    const second = buildGraph({ items: [...items].reverse(), links: [...links].reverse(), maxNodes: 3 });
    expect(first.truncated).toBe(true);
    expect(first.nodes.map((n) => n.id)).toEqual(["hub", "p1", "p2"]);
    expect(first.edges).toEqual([
      { from: "hub", to: "p1" },
      { from: "hub", to: "p2" },
    ]);
    expect(first.nodes.find((n) => n.id === "hub")?.degree).toBe(2);
    expect(second).toEqual(first);
  });

  it("is not truncated when the node count equals maxNodes", () => {
    const graph = buildGraph({ items: [page("a"), page("b")], links: [], maxNodes: 2 });
    expect(graph.truncated).toBe(false);
    expect(graph.nodes).toHaveLength(2);
  });
});

describe("layoutGraph", () => {
  function ring(count: number) {
    const nodes = Array.from({ length: count }, (_, i) => ({
      id: `n${String(i).padStart(3, "0")}`,
      title: `N${i}`,
      notebookId: "nb1",
      degree: 0,
      tags: [],
    }));
    const edges = nodes.map((n, i) => ({ from: n.id, to: nodes[(i + 1) % count]!.id }));
    return { nodes, edges };
  }

  it("is deterministic: the same input gives deep-equal positions", () => {
    const { nodes, edges } = ring(40);
    const a = layoutGraph(nodes, edges);
    const b = layoutGraph(nodes, edges);
    expect(b).toEqual(a);
  });

  it("keeps every position inside the canvas bounds with rounded coordinates", () => {
    const { nodes, edges } = ring(60);
    const positions = layoutGraph(nodes, edges, { width: 760, height: 520 });
    expect(Object.keys(positions)).toHaveLength(60);
    for (const { x, y } of Object.values(positions)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(760);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(520);
      expect(Math.round(x * 100) / 100).toBe(x);
      expect(Math.round(y * 100) / 100).toBe(y);
    }
  });

  it("places connected nodes closer on average than disconnected pairs", () => {
    const nodes = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, title: id, notebookId: "nb1", degree: 0, tags: [] }));
    // Two triangles with no link between them.
    const edges = [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "a", to: "c" },
      { from: "d", to: "e" },
      { from: "e", to: "f" },
      { from: "d", to: "f" },
    ];
    const pos = layoutGraph(nodes, edges);
    const dist = (p: string, q: string) => Math.hypot(pos[p]!.x - pos[q]!.x, pos[p]!.y - pos[q]!.y);
    const connected = edges.map((e) => dist(e.from, e.to));
    const disconnected: number[] = [];
    for (const p of ["a", "b", "c"]) for (const q of ["d", "e", "f"]) disconnected.push(dist(p, q));
    const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
    expect(avg(connected)).toBeLessThan(avg(disconnected));
  });

  it("handles empty and single-node inputs and stays fast for 300 nodes", () => {
    expect(layoutGraph([], [])).toEqual({});
    const single = layoutGraph([{ id: "only", title: "", notebookId: "nb1", degree: 0, tags: [] }], []);
    expect(Object.keys(single)).toEqual(["only"]);

    const big = ring(300);
    const started = Date.now();
    const positions = layoutGraph(big.nodes, big.edges);
    expect(Object.keys(positions)).toHaveLength(300);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
