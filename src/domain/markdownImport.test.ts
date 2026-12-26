import { describe, expect, it } from "vitest";
import { markdownToDoc, decodeEntities } from "./markdownImport";
import type { DocNode } from "./types";
import { validateDoc } from "./validation";

const doc = (md: string, opts?: Parameters<typeof markdownToDoc>[1]): DocNode => markdownToDoc(md, opts).doc;

/** Find the first node with the given type (depth-first). */
function find(node: DocNode, type: string): DocNode | undefined {
  if (node.type === type) return node;
  for (const child of node.content ?? []) {
    const hit = find(child, type);
    if (hit) return hit;
  }
  return undefined;
}

function textOf(node: DocNode): string {
  if (node.text !== undefined) return node.text;
  return (node.content ?? []).map(textOf).join("");
}

describe("markdownToDoc", () => {
  it("maps headings h1..h6 to heading nodes with level attrs", () => {
    const d = doc("# One\n\n## Two\n\n###### Six");
    const headings = (d.content ?? []).filter((n) => n.type === "heading");
    expect(headings.map((h) => h.attrs?.level)).toEqual([1, 2, 6]);
    expect(textOf(headings[2] as DocNode)).toBe("Six");
  });

  it("maps inline marks: bold, italic, strike, code and nested strong+em", () => {
    const d = doc("plain **bold** *it* ~~gone~~ `code` ***both***");
    const para = d.content?.[0] as DocNode;
    const marksOf = (text: string) =>
      (para.content ?? []).find((n) => n.text === text)?.marks?.map((m) => m.type) ?? [];
    expect(marksOf("bold")).toEqual(["bold"]);
    expect(marksOf("it")).toEqual(["italic"]);
    expect(marksOf("gone")).toEqual(["strike"]);
    expect(marksOf("code")).toEqual(["code"]);
    expect(marksOf("both").sort()).toEqual(["bold", "italic"]);
  });

  it("keeps safe links as a link mark and drops unsafe ones with a lossy note", () => {
    const safe = markdownToDoc("[site](https://example.com/a)");
    const safeText = (safe.doc.content?.[0]?.content ?? [])[0];
    expect(safeText?.marks).toEqual([{ type: "link", attrs: { href: "https://example.com/a" } }]);
    expect(safe.lossy).toEqual([]);

    const unsafe = markdownToDoc("[bad](javascript:alert(1))");
    const unsafeText = (unsafe.doc.content?.[0]?.content ?? [])[0];
    expect(unsafeText?.text).toBe("bad");
    expect(unsafeText?.marks ?? []).toEqual([]);
    expect(unsafe.lossy.some((l) => l.includes("unsafe URL"))).toBe(true);
  });

  it("maps hard line breaks to hardBreak nodes", () => {
    const d = doc("line one  \nline two");
    expect(find(d, "hardBreak")).toBeDefined();
  });

  it("maps blockquotes recursively", () => {
    const d = doc("> quoted **text**");
    const quote = find(d, "blockquote");
    expect(quote).toBeDefined();
    expect(find(quote as DocNode, "paragraph")).toBeDefined();
    expect(textOf(quote as DocNode)).toBe("quoted text");
  });

  it("maps fenced code with a language to codeBlock and keeps the text raw", () => {
    const d = doc("```ts\nconst a = 1;\nconst b = 2;\n```");
    const block = find(d, "codeBlock");
    expect(block?.attrs?.language).toBe("ts");
    expect(textOf(block as DocNode)).toBe("const a = 1;\nconst b = 2;");
  });

  it("maps a fence without language to codeBlock with language null", () => {
    const block = find(doc("```\nplain\n```"), "codeBlock");
    expect(block?.attrs?.language).toBeNull();
  });

  it("maps ```mermaid fences to a mermaid node", () => {
    const d = doc("```mermaid\ngraph TD\n  A --> B\n```");
    expect(find(d, "mermaid")?.attrs?.code).toBe("graph TD\n  A --> B");
    expect(find(d, "codeBlock")).toBeUndefined();
  });

  it("maps bullet and ordered lists with listItem children", () => {
    const d = doc("- one\n- two\n\n1. first\n2. second");
    const bullets = find(d, "bulletList");
    const ordered = find(d, "orderedList");
    expect(bullets?.content?.map((li) => li.type)).toEqual(["listItem", "listItem"]);
    expect(textOf(bullets?.content?.[1] as DocNode)).toBe("two");
    expect(ordered?.content).toHaveLength(2);
    expect(find(ordered as DocNode, "paragraph")).toBeDefined();
  });

  it("maps task list items to taskList/taskItem with checked attrs", () => {
    const d = doc("- [x] done item\n- [ ] open item");
    const list = find(d, "taskList");
    expect(list?.content?.map((i) => i.type)).toEqual(["taskItem", "taskItem"]);
    expect(list?.content?.map((i) => i.attrs?.checked)).toEqual([true, false]);
    expect(textOf(list?.content?.[0] as DocNode)).toBe("done item");
  });

  it("maps GFM tables with header cells in the first row", () => {
    const d = doc("| Name | Qty |\n| --- | --- |\n| apple | **3** |");
    const table = find(d, "table");
    const rows = table?.content ?? [];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.content?.map((c) => c.type)).toEqual(["tableHeader", "tableHeader"]);
    expect(rows[1]?.content?.map((c) => c.type)).toEqual(["tableCell", "tableCell"]);
    expect(textOf(rows[0] as DocNode)).toBe("NameQty");
    expect(textOf(rows[1]?.content?.[0] as DocNode)).toBe("apple");
    const bold = find(rows[1]?.content?.[1] as DocNode, "paragraph");
    expect(bold?.content?.[0]?.marks).toEqual([{ type: "bold" }]);
  });

  it("maps a horizontal rule", () => {
    expect(find(doc("above\n\n---\n\nbelow"), "horizontalRule")).toBeDefined();
  });

  it("maps a $$…$$ paragraph to blockMath and leaves inline $…$ as text", () => {
    const d = doc("$$\nE = mc^2\n$$\n\nInline $x+1$ stays.");
    expect(find(d, "blockMath")?.attrs?.latex).toBe("E = mc^2");
    const paragraphs = (d.content ?? []).filter((n) => n.type === "paragraph");
    expect(textOf(paragraphs[0] as DocNode)).toBe("Inline $x+1$ stays.");
  });

  it("maps a resolved image to pkmsImage with the asset id", () => {
    const d = doc("![Cat](images/cat.png \"A cat\")", { resolveImage: (src) => (src === "images/cat.png" ? "asset-1" : undefined) });
    const image = find(d, "pkmsImage");
    expect(image?.attrs).toMatchObject({ assetId: "asset-1", alt: "Cat", caption: "A cat" });
  });

  it("maps an unresolved image to pkmsImage with empty assetId and a lossy note", () => {
    const result = markdownToDoc("![Missing](nope.png)", { resolveImage: () => undefined });
    expect(find(result.doc, "pkmsImage")?.attrs).toMatchObject({ assetId: "", alt: "Missing", caption: "" });
    expect(result.lossy).toContain('Image "nope.png" was not imported as an asset');
  });

  it("drops raw HTML blocks and inline HTML with a single lossy note", () => {
    const result = markdownToDoc('<div class="x">block</div>\n\nkeep <span>inline</span> text');
    const text = JSON.stringify(result.doc);
    expect(text).not.toContain("<div");
    expect(text).not.toContain("<span");
    expect(result.lossy.filter((l) => l === "Raw HTML is not imported")).toHaveLength(1);
  });

  it("decodes common HTML entities in text", () => {
    expect(decodeEntities("&amp; &lt;b&gt; &quot;q&quot; &#39;s&#39;&nbsp;x")).toBe("& <b> \"q\" 's'\u00a0x");
    expect(decodeEntities("&amp;lt;")).toBe("&lt;");
    const d = doc("Tom &amp; Jerry &lt;3");
    expect(textOf(d.content?.[0] as DocNode)).toBe("Tom & Jerry <3");
  });

  it("produces a document that passes validateDoc for a mixed document", () => {
    const md = [
      "# Title",
      "",
      "Intro with **bold**, *italic*, [link](https://example.com), and `code`.",
      "",
      "> quote",
      "",
      "- [x] task",
      "",
      "| a | b |",
      "| - | - |",
      "| 1 | 2 |",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "```mermaid",
      "graph TD",
      "```",
      "",
      "$$",
      "x^2",
      "$$",
      "",
      "![pic](pic.png)",
      "",
      "---",
    ].join("\n");
    const result = markdownToDoc(md, { resolveImage: () => "asset-9" });
    expect(() => validateDoc(result.doc)).not.toThrow();
    expect(result.lossy).toEqual([]);
  });
});

/** Labels of every wikiLink node in document order. */
function wikiLabels(node: DocNode): string[] {
  const out: string[] = [];
  const walk = (n: DocNode): void => {
    if (n.type === "wikiLink") out.push(String(n.attrs?.label));
    for (const child of n.content ?? []) walk(child);
  };
  walk(node);
  return out;
}

describe("wiki links [[...]] on import", () => {
  it("maps [[label]] to a wikiLink node between the surrounding text", () => {
    const d = doc("See [[Docker Basics]] now");
    expect(wikiLabels(d)).toEqual(["Docker Basics"]);
    const para = d.content?.[0];
    expect(para?.content?.map((n) => n.type)).toEqual(["text", "wikiLink", "text"]);
    expect(para?.content?.[1]).toEqual({ type: "wikiLink", attrs: { targetItemId: null, label: "Docker Basics" } });
    expect(para?.content?.[0]?.text).toBe("See ");
    expect(para?.content?.[2]?.text).toBe(" now");
  });

  it("uses the alias of [[target|alias]] as the label", () => {
    expect(wikiLabels(doc("See [[Docker Basics]] and [[Advanced|alias]]"))).toEqual(["Docker Basics", "alias"]);
  });

  it("ignores empty brackets and keeps code spans literal", () => {
    expect(wikiLabels(doc("[[ ]] and `[[code]]`"))).toEqual([]);
  });

  it("produces a document that passes validateDoc", () => {
    expect(() => validateDoc(doc("A [[Page]] and [[Other|x]]."))).not.toThrow();
  });
});
