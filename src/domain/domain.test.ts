import { describe, expect, it } from "vitest";
import { contentHashOf, canonicalStringify } from "./hash";
import { renderMarkdown } from "./markdown";
import { compactOrders, needsCompaction, orderForIndex, sortByOrder } from "./order";
import { decidePageSync, planOutboxReplay, type PageSyncInput } from "./sync";
import { countWords, makeSnippet, normalizeTag, normalizeTags, plainTextFromDoc, slugify, tokenize } from "./text";
import { extractHeadings } from "./toc";
import { ancestorChain, buildTree, canMove, descendantIds, reorderIds } from "./tree";
import type { DocNode, Item, OutboxEntry } from "./types";
import { isSafeRepoPath, isSafeUrl, validateAsset, validateDoc } from "./validation";
import { buildNotebookFiles } from "./layout";
import type { Notebook, PageDocRecord } from "./types";

function item(partial: Partial<Item> & { id: string; notebookId: string }): Item {
  return {
    parentId: null,
    kind: "page",
    title: partial.id,
    icon: null,
    tags: [],
    favorite: false,
    archivedAt: null,
    trashedAt: null,
    trashedFrom: null,
    createdAt: 0,
    updatedAt: 0,
    order: 1,
    ...partial,
  };
}

describe("fractional ordering", () => {
  it("appends, prepends and inserts between neighbours by midpoint", () => {
    expect(orderForIndex([], 0)).toBe(1);
    expect(orderForIndex([{ order: 1 }], 1)).toBe(2);
    expect(orderForIndex([{ order: 1 }], 0)).toBe(0);
    expect(orderForIndex([{ order: 1 }, { order: 3 }], 1)).toBe(2);
  });

  it("compacts collapsed gaps preserving order", () => {
    const sibs = [
      { id: "b", order: 1 + 1e-10 },
      { id: "a", order: 1 },
    ];
    expect(needsCompaction(sibs)).toBe(true);
    const compacted = compactOrders(sibs);
    expect(compacted).toEqual([
      { id: "a", order: 1 },
      { id: "b", order: 2 },
    ]);
    expect(sortByOrder(sibs).map((s) => s.id)).toEqual(["a", "b"]);
  });
});

describe("tree logic", () => {
  const items = [
    item({ id: "nb-ch1", notebookId: "nb", kind: "chapter", title: "Ch1", order: 1 }),
    item({ id: "p1", notebookId: "nb", parentId: "nb-ch1", title: "P1", order: 2 }),
    item({ id: "p2", notebookId: "nb", parentId: "nb-ch1", title: "P2", order: 1 }),
    item({ id: "sub", notebookId: "nb", parentId: "nb-ch1", kind: "chapter", title: "Sub", order: 3 }),
    item({ id: "p3", notebookId: "nb", parentId: "sub", title: "P3", order: 1 }),
    item({ id: "other", notebookId: "nb2", kind: "chapter", title: "Other" }),
  ];

  it("builds ordered hierarchy", () => {
    const tree = buildTree(items, "nb");
    expect(tree).toHaveLength(1);
    expect(tree[0]?.children.map((c) => c.item.id)).toEqual(["p2", "p1", "sub"]);
    expect(tree[0]?.children[2]?.children.map((c) => c.item.id)).toEqual(["p3"]);
  });

  it("collects descendants", () => {
    expect(descendantIds(items, "nb-ch1").sort()).toEqual(["p1", "p2", "p3", "sub"]);
  });

  it("rejects moves into a page, into itself, into own descendant, or another notebook", () => {
    expect(canMove(items, "p1", "p2")).toMatchObject({ ok: false });
    expect(canMove(items, "nb-ch1", "nb-ch1")).toMatchObject({ ok: false });
    expect(canMove(items, "nb-ch1", "sub")).toMatchObject({ ok: false });
    expect(canMove(items, "p1", "other")).toMatchObject({ ok: false });
    expect(canMove(items, "p1", "nb-ch1")).toEqual({ ok: true });
    expect(canMove(items, "p1", null)).toEqual({ ok: true });
  });

  it("reorders sibling ids and computes ancestor chains", () => {
    expect(reorderIds(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(ancestorChain(items, "p3").map((i) => i.id)).toEqual(["nb-ch1", "sub", "p3"]);
  });
});

describe("text utilities", () => {
  it("folds, tokenizes and normalizes tags", () => {
    expect(tokenize("Ecuaciones Diferenciales: método de Euler")).toContain("metodo");
    expect(normalizeTag("  machine   learning ")).toBe("machine learning");
    expect(normalizeTags(["Linux", "linux", " ", "Bash"])).toEqual(["Linux", "Bash"]);
    expect(slugify("Introducción al Filesystem!")).toBe("introduccion-al-filesystem");
    expect(slugify("***")).toBe("untitled");
    expect(countWords("Hola mundo, 3 ecuaciones")).toBe(4);
  });

  it("extracts plain text and snippets from docs", () => {
    const doc: DocNode = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Sistemas" }] },
        { type: "paragraph", content: [{ type: "text", text: "La memoria virtual asigna páginas." }] },
      ],
    };
    const plain = plainTextFromDoc(doc);
    expect(plain).toContain("Sistemas");
    expect(plain).toContain("memoria virtual");
    expect(makeSnippet(plain, "virtual")).toContain("memoria virtual");
    expect(extractHeadings(doc)).toEqual([{ index: 0, level: 1, text: "Sistemas" }]);
  });
});

describe("hash canonicalization", () => {
  it("is stable regardless of key order", async () => {
    expect(canonicalStringify({ b: 1, a: 2 })).toBe(canonicalStringify({ a: 2, b: 1 }));
    const h1 = await contentHashOf({ type: "doc", content: [], extra: 1 });
    const h2 = await contentHashOf({ extra: 1, content: [], type: "doc" });
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });
});

describe("validation", () => {
  it("rejects unknown node types, unsafe links and bad shapes", () => {
    expect(() => validateDoc({ type: "doc", content: [{ type: "script" }] })).toThrow(/Unsupported/);
    expect(() =>
      validateDoc({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }],
          },
        ],
      }),
    ).toThrow(/Link URL/);
    expect(() => validateDoc({ type: "paragraph" })).toThrow();
    expect(() => validateDoc({ type: "doc", content: [{ type: "paragraph" }] })).not.toThrow();
    expect(isSafeUrl("https://example.com")).toBe(true);
    expect(isSafeUrl("data:text/html,<script>")).toBe(false);
    expect(isSafeRepoPath("chapters/01-intro/apuntes.json")).toBe(true);
    expect(isSafeRepoPath("../etc/passwd")).toBe(false);
    expect(isSafeRepoPath("/abs/path")).toBe(false);
  });

  it("validates asset magic bytes and size limits", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(validateAsset({ name: "a.png", declaredMime: "image/png", bytes: png })).toMatchObject({
      kind: "image",
      mime: "image/png",
      extension: "png",
    });
    const pdf = new TextEncoder().encode("%PDF-1.7 rest");
    expect(validateAsset({ name: "a.pdf", declaredMime: "application/pdf", bytes: pdf }).kind).toBe("pdf");
    // declared image/png but content is PDF → mismatch
    expect(() => validateAsset({ name: "evil.png", declaredMime: "image/png", bytes: pdf })).toThrow(/mismatch/);
    // SVG / executable rejected (magic bytes unknown)
    expect(() =>
      validateAsset({ name: "x.svg", declaredMime: "image/svg+xml", bytes: new TextEncoder().encode("<svg onload=alert(1)>") }),
    ).toThrow(/Unsupported file type/);
    // oversize image
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(() => validateAsset({ name: "big.png", declaredMime: "image/png", bytes: big })).toThrow(/too large/);
  });
});

describe("markdown projection", () => {
  const doc: DocNode = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Filesystem" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "bold", marks: [{ type: "bold" }] },
          { type: "text", text: " and " },
          { type: "text", text: "colored", marks: [{ type: "textStyle", attrs: { color: "#ff0000" } }] },
          { type: "text", text: " highlighted", marks: [{ type: "highlight" }] },
        ],
      },
      {
        type: "codeBlock",
        attrs: { language: "bash" },
        content: [{ type: "text", text: "ls -la" }],
      },
      {
        type: "mathBlock",
        attrs: { latex: "E = mc^2" },
      },
      {
        type: "mermaid",
        attrs: { code: "graph TD; A-->B" },
      },
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] }, { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] }] },
          { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] }, { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "2" }] }] }] },
        ],
      },
      {
        type: "callout",
        attrs: { kind: "warning" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "rm -rf" }] }],
      },
      {
        type: "definition",
        attrs: { term: "Inodo" },
        content: [{ type: "paragraph", content: [{ type: "text", text: "estructura de datos" }] }],
      },
      {
        type: "image",
        attrs: { assetId: "asset-1", alt: "diagrama", caption: "Figura 1", width: 50, align: "right" },
      },
      {
        type: "taskList",
        content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "listo" }] }] }],
      },
    ],
  };

  it("renders readable GFM and reports lossy constructs", () => {
    const { markdown, lossy } = renderMarkdown(doc, { resolveAsset: () => "assets/filesystem.png" });
    expect(markdown).toContain("## Filesystem");
    expect(markdown).toContain("**bold**");
    expect(markdown).toContain("```bash\nls -la\n```");
    expect(markdown).toContain("$$\nE = mc^2\n$$");
    expect(markdown).toContain("```mermaid\ngraph TD; A-->B\n```");
    expect(markdown).toContain("| A | B |");
    expect(markdown).toContain("| --- | --- |");
    expect(markdown).toContain("> [!WARNING]");
    expect(markdown).toContain("**Inodo**");
    expect(markdown).toContain("![diagrama](assets/filesystem.png)");
    expect(markdown).toContain("- [x] listo");
    expect(lossy.join(" ")).toMatch(/color #ff0000/);
    expect(lossy.join(" ")).toMatch(/highlight/i);
    expect(lossy.join(" ")).toMatch(/width\/alignment/i);
  });
});

describe("sync conflict decision table", () => {
  const cases: Array<[PageSyncInput, string]> = [
    [{ localHash: null, baseHash: null, remoteHash: null }, "none"],
    [{ localHash: "a", baseHash: "a", remoteHash: "a" }, "none"],
    [{ localHash: "a", baseHash: null, remoteHash: "a" }, "none"],
    // local changed, remote unchanged → push
    [{ localHash: "b", baseHash: "a", remoteHash: "a" }, "push-page"],
    // local unchanged, remote changed → pull
    [{ localHash: "a", baseHash: "a", remoteHash: "b" }, "pull-page"],
    // both changed the same way → converged
    [{ localHash: "b", baseHash: "a", remoteHash: "b" }, "none"],
    // both changed differently → conflict (never silent overwrite)
    [{ localHash: "b", baseHash: "a", remoteHash: "c" }, "conflict"],
    // first sync, only local → push
    [{ localHash: "a", baseHash: null, remoteHash: null }, "push-page"],
    // first sync, only remote → pull
    [{ localHash: null, baseHash: null, remoteHash: "a" }, "pull-page"],
    // first sync, both exist and differ → conflict
    [{ localHash: "a", baseHash: null, remoteHash: "b" }, "conflict"],
    // local deleted, remote unchanged → push delete
    [{ localHash: null, baseHash: "a", remoteHash: "a" }, "push-delete"],
    // local deleted, remote changed → conflict
    [{ localHash: null, baseHash: "a", remoteHash: "b" }, "conflict"],
    // remote deleted, local unchanged → pull delete
    [{ localHash: "a", baseHash: "a", remoteHash: null }, "pull-delete"],
    // remote deleted, local changed → conflict
    [{ localHash: "b", baseHash: "a", remoteHash: null }, "conflict"],
  ];

  it.each(cases)("%o → %s", (input, expected) => {
    expect(decidePageSync(input).type).toBe(expected);
  });
});

describe("outbox replay planning", () => {
  const e = (seq: number, op: OutboxEntry["op"], itemId: string | null): OutboxEntry => ({
    seq,
    op,
    notebookId: "nb",
    itemId,
    payload: {},
    createdAt: seq,
    attempts: 0,
  });

  it("collapses repeated doc updates and keeps order", () => {
    const plan = planOutboxReplay([
      e(1, "item.create", "p1"),
      e(2, "doc.update", "p1"),
      e(3, "doc.update", "p1"),
      e(4, "doc.update", "p2"),
      e(5, "asset.put", null),
    ]);
    expect(plan.operations.map((o) => o.seq)).toEqual([1, 3, 4, 5]);
    expect(plan.coveredSeqs).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("repository layout", () => {
  it("derives the documented structure with relative asset paths", async () => {
    const notebook: Notebook = {
      id: "nb1",
      title: "Linux Fundamentals",
      description: "",
      category: null,
      color: "#2563eb",
      coverAssetId: null,
      logo: { type: "image", assetId: "logo" },
      tags: [],
      favorite: false,
      archivedAt: null,
      trashedAt: null,
      createdAt: 0,
      updatedAt: 0,
      order: 1,
      sync: null,
    };
    const items: Item[] = [
      item({ id: "c1", notebookId: "nb1", kind: "chapter", title: "Introducción", order: 1 }),
      item({ id: "pg1", notebookId: "nb1", parentId: "c1", title: "Apuntes", order: 1 }),
      item({ id: "c2", notebookId: "nb1", kind: "chapter", title: "Filesystem", order: 2 }),
      item({ id: "c3", notebookId: "nb1", kind: "chapter", title: "Comandos", order: 3 }),
    ];
    const doc: PageDocRecord = {
      itemId: "pg1",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }] },
      plainText: "hi",
      wordCount: 1,
      contentHash: "h1",
      revision: 1,
      updatedAt: 0,
    };
    const files = buildNotebookFiles({
      notebook,
      items,
      docs: (id) => (id === "pg1" ? doc : undefined),
      assets: (id) =>
        id === "logo" ? { id: "logo", name: "logo.png", hash: "abcdef1234", mime: "image/png" } : undefined,
    });
    const paths = files.files.map((f) => f.path);
    expect(paths).toContain("notebook.json");
    expect(paths).toContain("README.md");
    expect(paths).toContain("chapters/01-introduccion/apuntes.json");
    expect(paths).toContain("chapters/01-introduccion/apuntes.md");
    expect(files.assets).toEqual([{ assetId: "logo", path: "assets/logo-abcdef12.png" }]);
    expect(files.pagePaths["pg1"]).toBe("chapters/01-introduccion/apuntes");
    const meta = JSON.parse(files.files.find((f) => f.path === "notebook.json")?.text ?? "{}");
    expect(meta.logo).toEqual({ type: "image", path: "assets/logo-abcdef12.png" });
    expect(meta.items.map((i: { path: string }) => i.path)).toContain("chapters/03-comandos");
  });
});

describe("notebook asset manifest (repo schema v2)", () => {
  it("lists every asset referenced by pages and the logo, sorted by path, with hashes", () => {
    const notebook = {
      id: "nb1", title: "N", description: "", category: null, color: "#2563eb", coverAssetId: null,
      logo: { type: "image", assetId: "logo" }, tags: [], favorite: false, archivedAt: null, trashedAt: null,
      createdAt: 0, updatedAt: 0, order: 0, sync: null,
    } as Notebook;
    const page: Item = {
      id: "pg1", notebookId: "nb1", parentId: null, kind: "page", title: "Pg", icon: null, tags: [], favorite: false,
      archivedAt: null, trashedAt: null, trashedFrom: null, createdAt: 0, updatedAt: 0, order: 1,
    };
    const doc: PageDocRecord = {
      itemId: "pg1", doc: { type: "doc", content: [{ type: "image", attrs: { assetId: "zeta" } }] },
      plainText: "", wordCount: 0, contentHash: "h", revision: 1, updatedAt: 0,
    };
    const assetsById: Record<string, { id: string; name: string; hash: string; mime: string }> = {
      logo: { id: "logo", name: "logo.png", hash: "abcdef1234", mime: "image/png" },
      zeta: { id: "zeta", name: "b.png", hash: "1234567890", mime: "image/png" },
    };
    const files = buildNotebookFiles({ notebook, items: [page], docs: (id) => (id === "pg1" ? doc : undefined), assets: (id) => assetsById[id] });
    const meta = JSON.parse(files.files.find((f) => f.path === "notebook.json")?.text ?? "{}");

    expect(meta.schemaVersion).toBe(2);
    expect(meta.assets.map((a: { assetId: string }) => a.assetId)).toEqual(["zeta", "logo"]);
    expect(meta.assets.map((a: { hash: string }) => a.hash)).toEqual(["1234567890", "abcdef1234"]);
    expect(meta.assets.map((a: { path: string }) => a.path)).toEqual([...meta.assets.map((a: { path: string }) => a.path)].sort());
    expect(meta.items[0].path).toBe("pages/pg");
  });
});

describe("sample notebook (onboarding)", () => {
  it("contains a chapter → subchapter → page hierarchy where every document passes validation", async () => {
    const { buildSampleNotebook } = await import("./sample");
    const sample = buildSampleNotebook();
    type Node = ReturnType<typeof buildSampleNotebook>["chapters"][number];
    let chapters = 0;
    let pages = 0;
    let nestedChapter = false;
    const walk = (nodes: Node[], depth: number): void => {
      for (const node of nodes) {
        if (node.kind === "chapter") {
          chapters += 1;
          if (depth >= 1) nestedChapter = true;
          walk(node.children, depth + 1);
        } else {
          pages += 1;
          expect(() => validateDoc(node.doc)).not.toThrow();
        }
      }
    };
    walk(sample.chapters, 0);
    expect(chapters).toBeGreaterThanOrEqual(3);
    expect(nestedChapter).toBe(true); // there is at least one subchapter
    expect(pages).toBeGreaterThanOrEqual(4);
  });
});

describe("wiki links [[Page]] (domain)", () => {
  const wiki = (targetItemId: string | null, label: string): DocNode => ({ type: "wikiLink", attrs: { targetItemId, label } });
  const para = (...content: DocNode[]): DocNode => ({ type: "doc", content: [{ type: "paragraph", content }] });
  const text = (value: string): DocNode => ({ type: "text", text: value });

  it("validateDoc accepts wikiLink nodes", () => {
    expect(() => validateDoc(para(text("See "), wiki("pg1", "Docker")))).not.toThrow();
  });

  it("plainTextFromDoc includes the wiki link label", () => {
    expect(plainTextFromDoc(para(text("See "), wiki("pg1", "Docker"), text(".")))).toBe("See Docker.");
  });

  it("projects a resolved wiki link to a relative Markdown link", () => {
    const { markdown } = renderMarkdown(para(text("See "), wiki("pg1", "Docker")), {
      resolveWikiLink: (target, label) => (target === "pg1" && label === "Docker" ? "pages/docker.md" : undefined),
    });
    expect(markdown).toBe("See [Docker](pages/docker.md)\n");
  });

  it("keeps [[label]] when there is no resolver or the target is unresolved", () => {
    expect(renderMarkdown(para(wiki("pg1", "Docker"))).markdown).toBe("[[Docker]]\n");
    expect(renderMarkdown(para(wiki(null, "Docker")), { resolveWikiLink: () => undefined }).markdown).toBe("[[Docker]]\n");
  });

  it("escapes a closing ]] inside the label so it cannot end the link early", () => {
    expect(renderMarkdown(para(wiki(null, "a]]b"))).markdown).toBe("[[a]\\]b]]\n");
  });

  it("layout resolves wiki links across pages regardless of page order", () => {
    const notebook = {
      id: "nb1", title: "N", description: "", category: null, color: "#2563eb", coverAssetId: null,
      logo: { type: "icon", name: "book-open" }, tags: [], favorite: false, archivedAt: null, trashedAt: null,
      createdAt: 0, updatedAt: 0, order: 0, sync: null,
    } as Notebook;
    const pageDoc = (content: DocNode[]): PageDocRecord => ({
      itemId: "", doc: { type: "doc", content: [{ type: "paragraph", content }] },
      plainText: "", wordCount: 0, contentHash: "h", revision: 1, updatedAt: 0,
    });
    const docs: Record<string, PageDocRecord> = {
      pgA: { ...pageDoc([wiki("pgB", "Beta"), wiki("pgGhost", "Ghost")]), itemId: "pgA" },
      pgB: { ...pageDoc([wiki("pgA", "Alpha")]), itemId: "pgB" },
    };
    const files = buildNotebookFiles({
      notebook,
      items: [
        item({ id: "pgA", notebookId: "nb1", title: "Alpha", order: 1 }),
        item({ id: "pgB", notebookId: "nb1", title: "Beta", order: 2 }),
        item({ id: "pgGhost", notebookId: "nb1", title: "Ghost", order: 3, trashedAt: 5 }),
      ],
      docs: (id) => docs[id],
      assets: () => undefined,
    });
    const md = (path: string) => files.files.find((f) => f.path === path)?.text ?? "";
    expect(files.pagePaths).toEqual({ pgA: "pages/alpha", pgB: "pages/beta" });
    expect(md("pages/alpha.md")).toBe("[Beta](pages/beta.md)[[Ghost]]\n");
    expect(md("pages/beta.md")).toBe("[Alpha](pages/alpha.md)\n");
  });
});

describe("toggle block (3.4)", () => {
  const toggle = (open: boolean | undefined): DocNode => ({
    type: "toggleBlock",
    ...(open === undefined ? {} : { attrs: { open } }),
    content: [
      { type: "toggleSummary", content: [{ type: "text", text: "More <info>" }] },
      { type: "toggleBody", content: [{ type: "paragraph", content: [{ type: "text", text: "Hidden body" }] }] },
    ],
  });

  it("markdown projection of an open toggle uses <details open> with summary, body and lossy note", () => {
    const { markdown, lossy } = renderMarkdown({ type: "doc", content: [toggle(true)] });
    expect(markdown).toContain("<details open>");
    expect(markdown).toContain("<summary>More &lt;info&gt;</summary>");
    expect(markdown).toContain("Hidden body");
    expect(markdown).toContain("</details>");
    expect(lossy).toContain("Toggle blocks are exported as HTML <details>.");
  });

  it("markdown projection of a closed toggle omits the open attribute", () => {
    const { markdown } = renderMarkdown({ type: "doc", content: [toggle(false)] });
    expect(markdown).toContain("<details>\n<summary>");
    expect(markdown).not.toContain("<details open>");
  });

  it("plain text includes the toggle summary and body", () => {
    expect(plainTextFromDoc({ type: "doc", content: [toggle(true)] })).toContain("Hidden body");
    expect(plainTextFromDoc({ type: "doc", content: [toggle(true)] })).toContain("More <info>");
  });

  it("validateDoc accepts toggleBlock, toggleSummary and toggleBody", () => {
    expect(() => validateDoc({ type: "doc", content: [toggle(false)] })).not.toThrow();
  });

  it("PRESERVE: callout plain text and markdown output are unchanged", () => {
    const callout: DocNode = { type: "callout", attrs: { kind: "note" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Careful" }] }] };
    expect(plainTextFromDoc({ type: "doc", content: [callout] })).toBe("Careful");
    expect(renderMarkdown({ type: "doc", content: [callout] }).markdown).toBe("> [!NOTE]\n> Careful\n");
  });
});
