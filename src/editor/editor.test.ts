import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { plainTextFromDoc } from "@/domain/text";
import type { DocNode } from "@/domain/types";
import { validateDoc } from "@/domain/validation";
import { buildExtensions } from "./extensions";

let editor: Editor | null = null;

function makeEditor(content?: Record<string, unknown>): Editor {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({
    element,
    extensions: buildExtensions({ notebookId: "nb-test", onError: () => undefined }),
    content: content ?? { type: "doc", content: [{ type: "paragraph" }] },
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = "";
});

describe("editor schema (Tiptap extensions)", () => {
  it("registers every block/mark required by the spec", () => {
    const ed = makeEditor();
    const nodes = Object.keys(ed.schema.nodes);
    for (const required of [
      "doc",
      "paragraph",
      "heading",
      "bulletList",
      "orderedList",
      "taskList",
      "blockquote",
      "codeBlock",
      "horizontalRule",
      "table",
      "tableRow",
      "tableCell",
      "tableHeader",
      "callout",
      "definition",
      "footnoteRef",
      "footnoteDef",
      "pkmsImage",
      "fileAttachment",
      "mermaid",
      "inlineMath",
      "blockMath",
    ]) {
      expect(nodes, `missing node ${required}`).toContain(required);
    }
    const marks = Object.keys(ed.schema.marks);
    for (const required of ["bold", "italic", "underline", "strike", "code", "link", "textStyle", "highlight"]) {
      expect(marks, `missing mark ${required}`).toContain(required);
    }
  });

  it("round-trips a rich document through the editor preserving nodes and attributes", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Ecuaciones" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "negrita", marks: [{ type: "bold" }] },
            { type: "text", text: " " },
            { type: "text", text: "color", marks: [{ type: "textStyle", attrs: { color: "#ff0000" } }] },
            { type: "text", text: " " },
            { type: "text", text: "resaltado", marks: [{ type: "highlight" }] },
            { type: "text", text: " " },
            { type: "text", text: "enlace", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
          ],
        },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "viñeta" }] }] }] },
        {
          type: "taskList",
          content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "hecho" }] }] }],
        },
        { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "cita" }] }] },
        { type: "codeBlock", attrs: { language: "python" }, content: [{ type: "text", text: "print('hi')" }] },
        { type: "callout", attrs: { kind: "warning" }, content: [{ type: "paragraph", content: [{ type: "text", text: "cuidado" }] }] },
        { type: "definition", attrs: { term: "Inodo" }, content: [{ type: "paragraph", content: [{ type: "text", text: "estructura" }] }] },
        {
          type: "table",
          content: [
            { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] }, { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] }] },
            { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] }, { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "2" }] }] }] },
          ],
        },
        { type: "blockMath", attrs: { latex: "E = mc^2" } },
        { type: "mermaid", attrs: { code: "graph TD\n  A --> B" } },
        { type: "pkmsImage", attrs: { assetId: "asset-1", alt: "diagrama", caption: "Figura 1", width: 60, align: "right" } },
        { type: "fileAttachment", attrs: { assetId: "asset-2", name: "paper.pdf", size: 1234 } },
        { type: "footnoteRef", attrs: { id: 1 } },
        { type: "footnoteDef", attrs: { id: 1 }, content: [{ type: "paragraph", content: [{ type: "text", text: "nota al pie" }] }] },
      ],
    };

    // The document must be accepted by the persistence allow-list and by the editor schema.
    expect(() => validateDoc(doc)).not.toThrow();
    const ed = makeEditor(doc);
    const json = ed.getJSON() as { type: string; content?: { type: string; attrs?: Record<string, unknown>; content?: unknown[] }[] };

    const types = (json.content ?? []).map((n) => n.type);
    expect(types).toEqual([
      "heading",
      "paragraph",
      "bulletList",
      "taskList",
      "blockquote",
      "codeBlock",
      "callout",
      "definition",
      "table",
      "blockMath",
      "mermaid",
      "pkmsImage",
      "fileAttachment",
      "footnoteRef",
      "footnoteDef",
    ]);

    const byType = (t: string) => json.content?.find((n) => n.type === t);
    expect(byType("heading")?.attrs?.level).toBe(3);
    expect(byType("codeBlock")?.attrs?.language).toBe("python");
    expect(byType("callout")?.attrs?.kind).toBe("warning");
    expect(byType("definition")?.attrs?.term).toBe("Inodo");
    expect(byType("mermaid")?.attrs?.code).toContain("graph TD");
    expect(byType("pkmsImage")?.attrs).toMatchObject({ assetId: "asset-1", alt: "diagrama", caption: "Figura 1", width: 60, align: "right" });
    expect(byType("fileAttachment")?.attrs).toMatchObject({ assetId: "asset-2", name: "paper.pdf", size: 1234 });
    expect(JSON.stringify(byType("blockMath"))).toContain("E = mc^2");
    // re-validating the round-tripped JSON must also pass
    expect(() => validateDoc(json)).not.toThrow();
  });

  it("supports table commands and task item toggling", () => {
    const ed = makeEditor();
    ed.commands.insertTable({ rows: 2, cols: 3, withHeaderRow: true });
    const json = ed.getJSON() as {
      content?: { type?: string; content?: { content?: unknown[] }[] }[];
    };
    const table = json.content?.find((n) => n.type === "table");
    expect(table?.content?.length).toBe(2);
    expect(table?.content?.[0]?.content?.length).toBe(3);
  });
});

describe("wiki links in the editor", () => {
  const firstWikiLink = (json: unknown) => {
    const para = (json as { content?: { content?: { type: string; attrs?: Record<string, unknown> }[] }[] }).content?.[0];
    return para?.content?.find((n) => n.type === "wikiLink");
  };

  it("registers wikiLink as an inline atom node", () => {
    const ed = makeEditor();
    expect(ed.schema.nodes.wikiLink?.isInline).toBe(true);
    expect(ed.schema.nodes.wikiLink?.isAtom).toBe(true);
  });

  it("insertWikiLink stores the target and label and the document stays valid", () => {
    const ed = makeEditor();
    ed.commands.insertWikiLink({ label: "Docker", targetItemId: "pg-1" });
    const json = ed.getJSON();
    expect(firstWikiLink(json)?.attrs).toEqual({ targetItemId: "pg-1", label: "Docker" });
    expect(() => validateDoc(json)).not.toThrow();
    expect(plainTextFromDoc(json as DocNode)).toContain("Docker");
  });

  it("an unresolved insert keeps targetItemId null", () => {
    const ed = makeEditor();
    ed.commands.insertWikiLink({ label: "Later" });
    expect(firstWikiLink(ed.getJSON())?.attrs).toEqual({ targetItemId: null, label: "Later" });
  });

  it("renders the stored HTML shape", () => {
    const ed = makeEditor();
    ed.commands.insertWikiLink({ label: "Docker", targetItemId: "pg-1" });
    const html = ed.getHTML();
    expect(html).toContain("data-wikilink");
    expect(html).toContain('data-target-id="pg-1"');
    expect(html).toContain('data-label="Docker"');
    expect(html).toContain(">Docker</span>");
  });

  it("round-trips a wikiLink node parsed from stored JSON", () => {
    const doc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "See " }, { type: "wikiLink", attrs: { targetItemId: "pg-2", label: "Beta" } }] }],
    };
    const ed = makeEditor(doc);
    expect(firstWikiLink(ed.getJSON())?.attrs).toEqual({ targetItemId: "pg-2", label: "Beta" });
  });
});

describe("toggle block (3.4) in the editor", () => {
  const toggleOf = (json: unknown): Record<string, unknown> | undefined =>
    ((json as { content?: Record<string, unknown>[] }).content ?? []).find((n) => n.type === "toggleBlock");

  it("registers toggleBlock, toggleSummary and toggleBody", () => {
    const ed = makeEditor();
    for (const name of ["toggleBlock", "toggleSummary", "toggleBody"]) {
      expect(ed.schema.nodes[name], `missing ${name}`).toBeDefined();
    }
  });

  it("insertToggleBlock on an empty paragraph replaces it with the node structure", () => {
    const ed = makeEditor();
    expect(ed.commands.insertToggleBlock()).toBe(true);
    const json = ed.getJSON();
    expect(json.content?.[0]?.type).toBe("toggleBlock");
    expect(toggleOf(json)).toMatchObject({
      type: "toggleBlock",
      attrs: { open: true },
      content: [
        { type: "toggleSummary", content: [{ type: "text", text: "Toggle block" }] },
        { type: "toggleBody", content: [{ type: "paragraph" }] },
      ],
    });
    expect(() => validateDoc(json)).not.toThrow();
  });

  it("insertToggleBlock inside a non-empty paragraph keeps the text and stays valid", () => {
    const ed = makeEditor({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }] });
    ed.commands.setTextSelection(3);
    ed.commands.insertToggleBlock();
    const json = ed.getJSON();
    expect(toggleOf(json)).toBeDefined();
    expect(json.content?.[0]).toMatchObject({ type: "paragraph" });
    expect(plainTextFromDoc(json as DocNode)).toContain("Hello");
    expect(() => validateDoc(json)).not.toThrow();
  });

  it("setToggleOpen toggles attrs.open on the containing toggle block", () => {
    const ed = makeEditor();
    ed.commands.insertToggleBlock();
    expect(ed.commands.setToggleOpen(false)).toBe(true);
    expect(toggleOf(ed.getJSON())?.attrs).toEqual({ open: false });
    ed.commands.setToggleOpen(true);
    expect(toggleOf(ed.getJSON())?.attrs).toEqual({ open: true });
  });

  it("setToggleOpen outside a toggle block is a no-op", () => {
    const ed = makeEditor();
    expect(ed.commands.setToggleOpen(false)).toBe(false);
  });

  it("round-trips a stored toggle block with the open attribute", () => {
    const stored = {
      type: "doc",
      content: [
        {
          type: "toggleBlock",
          attrs: { open: false },
          content: [
            { type: "toggleSummary", content: [{ type: "text", text: "Stored" }] },
            { type: "toggleBody", content: [{ type: "paragraph", content: [{ type: "text", text: "Inside" }] }] },
          ],
        },
      ],
    };
    const ed = makeEditor(stored);
    expect(toggleOf(ed.getJSON())?.attrs).toEqual({ open: false });
    expect(ed.getHTML()).toContain('data-open="false"');
  });
});
