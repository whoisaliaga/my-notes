import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { renderDocx } from "./exportDocx";
import type { DocNode } from "./types";

const para = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const text = (value: string, marks?: DocNode["marks"]): DocNode => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

/** 1×1 transparent PNG. */
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function pngBytes(): Uint8Array {
  return Uint8Array.from(Buffer.from(PNG_BASE64, "base64"));
}

async function documentXml(bytes: Uint8Array): Promise<string> {
  const files = unzipSync(bytes);
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("word/document.xml missing");
  return new TextDecoder().decode(xml);
}

describe("renderDocx", () => {
  it("returns a ZIP container (PK\\x03\\x04 magic)", async () => {
    const result = await renderDocx(doc(para(text("hello"))));
    expect(Array.from(result.bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("writes plain paragraphs, headings, and table cell text into word/document.xml", async () => {
    const result = await renderDocx(
      doc(
        { type: "heading", attrs: { level: 1 }, content: [text("Big Heading")] },
        para(text("Plain paragraph text")),
        {
          type: "table",
          content: [
            { type: "tableRow", content: [{ type: "tableHeader", content: [para(text("Header cell"))] }] },
            { type: "tableRow", content: [{ type: "tableCell", content: [para(text("Body cell"))] }] },
          ],
        },
      ),
    );
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("Plain paragraph text");
    expect(xml).toContain("Big Heading");
    expect(xml).toContain("Header cell");
    expect(xml).toContain("Body cell");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toMatch(/w:pStyle w:val="Heading1"/);
  });

  it("writes a bold run as a <w:b> property", async () => {
    const result = await renderDocx(doc(para(text("strong words", [{ type: "bold" }]))));
    const xml = await documentXml(result.bytes);
    expect(xml).toMatch(/<w:b(\/| )/);
    expect(xml).toContain("strong words");
  });

  it("maps task items to checkbox glyphs and bullet items to a bullet glyph", async () => {
    const result = await renderDocx(
      doc({
        type: "taskList",
        content: [
          { type: "taskItem", attrs: { checked: true }, content: [para(text("finished"))] },
          { type: "taskItem", attrs: { checked: false }, content: [para(text("pending"))] },
        ],
      }, { type: "bulletList", content: [{ type: "listItem", content: [para(text("bullet item"))] }] }),
    );
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("☑ ");
    expect(xml).toContain("☐ ");
    expect(xml).toContain("bullet item");
  });

  it("reports mermaid and math as lossy while keeping their source text", async () => {
    const result = await renderDocx(
      doc(
        { type: "mermaid", attrs: { code: "graph TD\n A-->B" } },
        { type: "blockMath", attrs: { latex: "x^2" } },
      ),
    );
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("graph TD");
    expect(xml).toContain("$$x^2$$");
    expect(result.lossy).toContain("Mermaid diagram exported as source");
    expect(result.lossy).toContain("Equations exported as LaTeX text");
  });

  it("reports footnotes as plain text and appends them at the end", async () => {
    const result = await renderDocx(
      doc(para(text("claim"), { type: "footnoteRef", attrs: { id: 1 } }), { type: "footnoteDef", attrs: { id: 1 }, content: [para(text("source note"))] }),
    );
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("[1] source note");
    expect(result.lossy).toContain("Footnotes exported as plain text");
  });

  it("embeds a PNG asset via resolveAsset under word/media/", async () => {
    const result = await renderDocx(
      doc(para(text("before")), { type: "pkmsImage", attrs: { assetId: "img-1", alt: "Pixel", caption: "", width: 200 } }),
      {
        resolveAsset: (id) => (id === "img-1" ? { data: pngBytes(), mime: "image/png", width: 1, height: 1 } : undefined),
      },
    );
    const files = unzipSync(result.bytes);
    expect(Object.keys(files).some((name) => name.startsWith("word/media/"))).toBe(true);
    expect(result.lossy).toEqual([]);
  });

  it("uses a placeholder and a lossy note for a missing asset", async () => {
    const result = await renderDocx(doc({ type: "pkmsImage", attrs: { assetId: "gone", alt: "Lost" } }));
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("[Image: Lost]");
    expect(result.lossy).toContain('Image "Lost" was not available for DOCX export');
  });

  it("writes an optional title as the document title paragraph", async () => {
    const result = await renderDocx(doc(para(text("body"))), { title: "My Export" });
    const xml = await documentXml(result.bytes);
    expect(xml).toContain("My Export");
    expect(xml).toMatch(/w:pStyle w:val="Title"/);
  });

  it("renders links as external hyperlinks and drops unsafe ones", async () => {
    const result = await renderDocx(
      doc(para(text("safe", [{ type: "link", attrs: { href: "https://example.com" } }]), text("bad", [{ type: "link", attrs: { href: "javascript:void(0)" } }]))),
    );
    const files = unzipSync(result.bytes);
    const rels = new TextDecoder().decode(files["word/_rels/document.xml.rels"]);
    expect(rels).toContain("https://example.com");
    expect(rels).not.toContain("javascript:");
    expect(result.lossy).toContain("Unsafe link was dropped from the DOCX export");
  });
});
