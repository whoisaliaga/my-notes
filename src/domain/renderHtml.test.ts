import { describe, expect, it } from "vitest";
import { KATEX_STYLESHEET_NOTE, MERMAID_SOURCE_NOTE, escapeHtml, renderDocHtml } from "./renderHtml";
import type { DocNode } from "./types";
import { validateDoc } from "./validation";

const para = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const text = (value: string, marks?: DocNode["marks"]): DocNode => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

describe("renderDocHtml", () => {
  it("escapes every text node (& < > \" ')", () => {
    const { html } = renderDocHtml(doc(para(text(`<script>alert("x") & 'y'</script>`))));
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("keeps newlines inside code blocks", () => {
    const block: DocNode = { type: "codeBlock", attrs: { language: "ts" }, content: [text("a\nb <c>")] };
    const { html } = renderDocHtml(doc(block));
    expect(html).toContain('<pre><code class="language-ts">a\nb &lt;c&gt;</code></pre>');
  });

  it("maps headings and paragraphs", () => {
    const { html } = renderDocHtml(doc({ type: "heading", attrs: { level: 2 }, content: [text("Title")] }, para(text("Body"))));
    expect(html).toContain("<h2>Title</h2>");
    expect(html).toContain("<p>Body</p>");
  });

  it("renders marks: bold, italic, underline, strike, code, highlight, link, textStyle", () => {
    const { html } = renderDocHtml(
      doc(
        para(
          text("b", [{ type: "bold" }]),
          text("i", [{ type: "italic" }]),
          text("u", [{ type: "underline" }]),
          text("s", [{ type: "strike" }]),
          text("c", [{ type: "code" }]),
          text("h", [{ type: "highlight" }]),
          text("l", [{ type: "link", attrs: { href: "https://example.com" } }]),
          text("t", [{ type: "textStyle", attrs: { color: "#ff0000", fontSize: "14px", fontFamily: "Georgia" } }]),
        ),
      ),
    );
    expect(html).toContain("<strong>b</strong>");
    expect(html).toContain("<em>i</em>");
    expect(html).toContain("<u>u</u>");
    expect(html).toContain("<s>s</s>");
    expect(html).toContain("<code>c</code>");
    expect(html).toContain("<mark>h</mark>");
    expect(html).toContain('<a href="https://example.com">l</a>');
    expect(html).toContain('<span style="color: #ff0000; font-family: Georgia; font-size: 14px">t</span>');
  });

  it("drops unsafe links with a lossy note", () => {
    const result = renderDocHtml(doc(para(text("click", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]))));
    expect(result.html).not.toContain("javascript:");
    expect(result.html).toContain("<p>click</p>");
    expect(result.lossy).toContain("Unsafe link was dropped from the HTML export");
  });

  it("drops unsupported textStyle values instead of injecting CSS", () => {
    const result = renderDocHtml(
      doc(para(text("x", [{ type: "textStyle", attrs: { color: "red; background:url(evil)" } }]))),
    );
    expect(result.html).not.toContain("evil");
    expect(result.html).toContain("<p>x</p>");
    expect(result.lossy.some((l) => l.includes("text style"))).toBe(true);
  });

  it("renders task lists with disabled checkboxes", () => {
    const list: DocNode = {
      type: "taskList",
      content: [
        { type: "taskItem", attrs: { checked: true }, content: [para(text("done"))] },
        { type: "taskItem", attrs: { checked: false }, content: [para(text("open"))] },
      ],
    };
    const { html } = renderDocHtml(doc(list));
    expect(html).toContain('<input type="checkbox" disabled checked>');
    expect(html).toContain('<input type="checkbox" disabled>');
    expect(html).toContain("<div><p>done</p></div>");
  });

  it("renders lists and blockquotes", () => {
    const { html } = renderDocHtml(
      doc(
        { type: "bulletList", content: [{ type: "listItem", content: [para(text("a"))] }] },
        { type: "orderedList", content: [{ type: "listItem", content: [para(text("b"))] }] },
        { type: "blockquote", content: [para(text("quote"))] },
      ),
    );
    expect(html).toContain("<ul><li><p>a</p></li></ul>");
    expect(html).toContain("<ol><li><p>b</p></li></ol>");
    expect(html).toContain("<blockquote><p>quote</p></blockquote>");
  });

  it("renders tables with th for header cells and td for body cells", () => {
    const table: DocNode = {
      type: "table",
      content: [
        { type: "tableRow", content: [{ type: "tableHeader", content: [para(text("H"))] }] },
        { type: "tableRow", content: [{ type: "tableCell", content: [para(text("V"))] }] },
      ],
    };
    const { html } = renderDocHtml(doc(table));
    expect(html).toContain("<thead><tr><th><p>H</p></th></tr></thead>");
    expect(html).toContain("<tbody><tr><td><p>V</p></td></tr></tbody>");
  });

  it("renders callouts with data-kind and definitions", () => {
    const { html } = renderDocHtml(
      doc(
        { type: "callout", attrs: { kind: "warning" }, content: [para(text("careful"))] },
        { type: "definition", attrs: { term: "Term" }, content: [para(text("meaning"))] },
      ),
    );
    expect(html).toContain('<div class="pkms-callout" data-kind="warning"><p>careful</p></div>');
    expect(html).toContain('class="pkms-definition"');
    expect(html).toContain("meaning");
  });

  it("renders block math with a KaTeX span and reports the stylesheet requirement", () => {
    const result = renderDocHtml(doc({ type: "blockMath", attrs: { latex: "x^2" } }, para({ type: "inlineMath", attrs: { latex: "y" } })));
    expect(result.html).toContain('class="pkms-math-block"');
    expect(result.html).toContain('class="katex"');
    expect(result.html).toContain('class="pkms-math-inline"');
    expect(result.lossy).toContain(KATEX_STYLESHEET_NOTE);
  });

  it("falls back to escaped source for mermaid unless an SVG is supplied", () => {
    const fallback = renderDocHtml(doc({ type: "mermaid", attrs: { code: "graph TD\n A-->B" } }));
    expect(fallback.html).toContain('<pre><code class="language-mermaid">graph TD\n A--&gt;B</code></pre>');
    expect(fallback.lossy).toContain(MERMAID_SOURCE_NOTE);

    const withSvg = renderDocHtml(doc({ type: "mermaid", attrs: { code: "graph TD" } }), {
      mermaidSvg: (code) => (code === "graph TD" ? "<svg id='m'></svg>" : undefined),
    });
    expect(withSvg.html).toContain("<figure class=\"pkms-mermaid\"><svg id='m'></svg></figure>");
    expect(withSvg.lossy).not.toContain(MERMAID_SOURCE_NOTE);
  });

  it("renders images via resolveAsset with caption and width", () => {
    const image: DocNode = { type: "pkmsImage", attrs: { assetId: "a1", alt: "Cat", caption: "A cat", width: 300, align: "left" } };
    const result = renderDocHtml(doc(image), { resolveAsset: (id) => (id === "a1" ? "data:image/png;base64,AAAA" : undefined) });
    expect(result.html).toContain('src="data:image/png;base64,AAAA"');
    expect(result.html).toContain('alt="Cat"');
    expect(result.html).toContain("<figcaption>A cat</figcaption>");
    expect(result.html).toContain("width: 300px");
    expect(result.html).toContain('data-align="left"');
    expect(result.lossy).toEqual([]);
  });

  it("reports images that cannot be resolved and emits an empty src", () => {
    const result = renderDocHtml(doc({ type: "pkmsImage", attrs: { assetId: "missing", alt: "x" } }));
    expect(result.html).toContain('src=""');
    expect(result.lossy).toContain('Image "missing" is not embedded in the HTML export');
  });

  it("renders file attachments as a link with name and size", () => {
    const file: DocNode = { type: "fileAttachment", attrs: { assetId: "f1", name: "spec.pdf", size: 2048 } };
    const result = renderDocHtml(doc(file), { resolveAsset: () => "blob:http://x/1" });
    expect(result.html).toContain('href="blob:http://x/1"');
    expect(result.html).toContain("spec.pdf (2 KB)");
  });

  it("renders footnote references and definitions", () => {
    const { html } = renderDocHtml(
      doc(para(text("see"), { type: "footnoteRef", attrs: { id: 1 } }), { type: "footnoteDef", attrs: { id: 1 }, content: [para(text("note"))] }),
    );
    expect(html).toContain('<sup class="pkms-footnote-ref">1</sup>');
    expect(html).toContain('<div class="pkms-footnote-def" data-footnote-def="1"><sup>1</sup> <p>note</p></div>');
  });

  it("wraps output in a complete document with the title when fullDocument is set", () => {
    const { html } = renderDocHtml(doc(para(text("hi"))), { fullDocument: true, title: "My <Page>" });
    expect(html.startsWith("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>My &lt;Page&gt;</title><style>")).toBe(true);
    expect(html).toContain('<body><article class="pkms-doc"><p>hi</p></article></body></html>');
    expect(html).toContain("@media print");
  });

  it("returns a plain fragment without a document shell by default", () => {
    const { html } = renderDocHtml(doc(para(text("hi"))));
    expect(html).not.toContain("<!doctype");
    expect(html).toBe('<article class="pkms-doc"><p>hi</p></article>');
  });

  it("renders unknown nodes as their content without throwing", () => {
    const raw = doc(para(text("x")), { type: "horizontalRule" }, { type: "unknownThing", content: [para(text("inner"))] });
    expect(() => renderDocHtml(raw)).not.toThrow();
    expect(renderDocHtml(raw).html).toContain("<p>inner</p>");
    // Sanity: the allow-list rejects the same unknown node, so it never reaches the renderer from validated input.
    expect(() => validateDoc(raw)).toThrow("Unsupported block/node type: unknownThing");
  });
});

describe("renderDocHtml — wiki links", () => {
  it("renders a wiki link label as a span carrying the target id", () => {
    const { html } = renderDocHtml({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "wikiLink", attrs: { label: "Docker <Basics>", targetItemId: "pg-7" } }],
        },
      ],
    });
    expect(html).toContain('class="pkms-wikilink"');
    expect(html).toContain('data-target-id="pg-7"');
    expect(html).toContain("Docker &lt;Basics&gt;");
  });
});

describe("toggle block HTML (3.4)", () => {
  const toggleDoc = (open: boolean | undefined): DocNode => ({
    type: "doc",
    content: [
      {
        type: "toggleBlock",
        ...(open === undefined ? {} : { attrs: { open } }),
        content: [
          { type: "toggleSummary", content: [text(`<b>Q&A</b>`)] },
          { type: "toggleBody", content: [para(text("answer"))] },
        ],
      },
    ],
  });

  it("open toggle renders <details open> with an escaped summary and body", () => {
    const { html } = renderDocHtml(toggleDoc(true));
    expect(html).toContain('<details open class="pkms-toggle" data-toggle-block><summary>&lt;b&gt;Q&amp;A&lt;/b&gt;</summary><p>answer</p></details>');
  });

  it("closed toggle renders <details> without open", () => {
    const { html } = renderDocHtml(toggleDoc(false));
    expect(html).toContain('<details class="pkms-toggle" data-toggle-block><summary>');
    expect(html).not.toContain("<details open");
  });
});
