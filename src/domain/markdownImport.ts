import { marked, type Token, type Tokens } from "marked";
import type { DocNode } from "./types";
import { isSafeUrl, validateDoc } from "./validation";

export interface MarkdownImportOptions {
  /** Resolve an image src (relative path or file name) to a local assetId already stored by the importer. */
  resolveImage?: (src: string) => string | undefined;
}

export interface MarkdownImportResult {
  doc: DocNode;
  lossy: string[];
}

type Mark = NonNullable<DocNode["marks"]>[number];

export const RAW_HTML_NOTE = "Raw HTML is not imported";

/** Obsidian-style wiki link: `[[label]]` or `[[target|label]]` (no brackets or newlines inside). */
const WIKI_LINK_RE = /\[\[([^[\]\n]+)\]\]/g;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": "\u00a0",
};

/** Decode the common HTML entities in a single pass (so "&amp;lt;" becomes "&lt;", not "<"). */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (match) => ENTITIES[match] ?? match);
}

/** Convert Markdown into a document accepted by `validateDoc`. Unsupported constructs are reported in `lossy`. */
export function markdownToDoc(markdown: string, opts: MarkdownImportOptions = {}): MarkdownImportResult {
  const lossy: string[] = [];
  const note = (message: string): void => {
    if (!lossy.includes(message)) lossy.push(message);
  };

  const textNodes = (text: string, marks: Mark[] = []): DocNode[] => {
    const decoded = decodeEntities(text);
    if (!decoded) return [];
    return [marks.length > 0 ? { type: "text", text: decoded, marks: [...marks] } : { type: "text", text: decoded }];
  };

  /**
   * Plain text with `[[label]]` / `[[target|label]]` split out as wikiLink nodes (target resolution
   * happens later, by title). Only leaf text tokens use this; code spans stay literal.
   */
  const textWithWikiLinks = (text: string, marks: Mark[] = []): DocNode[] => {
    const out: DocNode[] = [];
    let last = 0;
    for (const match of text.matchAll(WIKI_LINK_RE)) {
      const raw = decodeEntities(match[1] ?? "");
      const label = (raw.includes("|") ? raw.slice(raw.indexOf("|") + 1) : raw).trim();
      if (!label) continue;
      const index = match.index ?? 0;
      if (index > last) out.push(...textNodes(text.slice(last, index), marks));
      out.push({ type: "wikiLink", attrs: { targetItemId: null, label } });
      last = index + match[0].length;
    }
    if (last === 0) return textNodes(text, marks);
    if (last < text.length) out.push(...textNodes(text.slice(last), marks));
    return out;
  };

  const inline = (tokens: Token[] | undefined, marks: Mark[]): DocNode[] => {
    const out: DocNode[] = [];
    for (const token of tokens ?? []) {
      switch (token.type) {
        case "text": {
          const t = token as Tokens.Text;
          if (t.tokens?.length) out.push(...inline(t.tokens, marks));
          else out.push(...textWithWikiLinks(t.text, marks));
          break;
        }
        case "escape":
          out.push(...textNodes((token as Tokens.Escape).text, marks));
          break;
        case "strong":
          out.push(...inline((token as Tokens.Strong).tokens, [...marks, { type: "bold" }]));
          break;
        case "em":
          out.push(...inline((token as Tokens.Em).tokens, [...marks, { type: "italic" }]));
          break;
        case "del":
          out.push(...inline((token as Tokens.Del).tokens, [...marks, { type: "strike" }]));
          break;
        case "codespan":
          out.push(...textNodes((token as Tokens.Codespan).text, [...marks, { type: "code" }]));
          break;
        case "br":
          out.push({ type: "hardBreak" });
          break;
        case "link": {
          const t = token as Tokens.Link;
          if (isSafeUrl(t.href)) {
            out.push(...inline(t.tokens, [...marks, { type: "link", attrs: { href: t.href.trim() } }]));
          } else {
            note(`Link "${t.href}" was dropped: unsafe URL`);
            out.push(...inline(t.tokens, marks));
          }
          break;
        }
        case "image": {
          const t = token as Tokens.Image;
          const assetId = opts.resolveImage?.(t.href);
          if (!assetId) note(`Image "${t.href}" was not imported as an asset`);
          out.push({
            type: "pkmsImage",
            attrs: {
              assetId: assetId ?? "",
              alt: decodeEntities(t.text),
              caption: t.title ?? "",
              width: null,
              align: "center",
            },
          });
          break;
        }
        case "html":
          note(RAW_HTML_NOTE);
          break;
        case "checkbox":
          break;
        default: {
          const t = token as Tokens.Generic;
          if (t.tokens?.length) out.push(...inline(t.tokens, marks));
          else if (typeof t.text === "string") out.push(...textNodes(t.text, marks));
        }
      }
    }
    return out;
  };

  /** A paragraph holding only an image becomes a block-level image; blank text is dropped. */
  const paragraphFrom = (content: DocNode[]): DocNode[] => {
    const meaningful = content.filter((n) => !(n.type === "text" && !(n.text ?? "").trim()));
    if (meaningful.length === 1 && meaningful[0]?.type === "pkmsImage") return [meaningful[0]];
    return content.length > 0 ? [{ type: "paragraph", content }] : [];
  };

  /** `$$…$$` paragraphs become block math; inline `$…$` stays plain text. */
  const blockMathFrom = (raw: string): DocNode | null => {
    const match = /^\$\$([\s\S]+)\$\$$/.exec(raw.trim());
    if (!match) return null;
    const latex = (match[1] ?? "").trim();
    if (!latex || latex.includes("$$")) return null;
    return { type: "blockMath", attrs: { latex } };
  };

  const ensureBlocks = (nodes: DocNode[]): DocNode[] => (nodes.length > 0 ? nodes : [{ type: "paragraph" }]);

  const itemBlocks = (item: Tokens.ListItem): DocNode[] => ensureBlocks(blocks(item.tokens));

  const listNode = (list: Tokens.List): DocNode => {
    if (list.items.some((item) => item.task)) {
      return {
        type: "taskList",
        content: list.items.map((item) => ({
          type: "taskItem",
          attrs: { checked: item.task ? Boolean(item.checked) : false },
          content: itemBlocks(item),
        })),
      };
    }
    const node: DocNode = {
      type: list.ordered ? "orderedList" : "bulletList",
      content: list.items.map((item) => ({ type: "listItem", content: itemBlocks(item) })),
    };
    if (list.ordered && typeof list.start === "number" && list.start !== 1) node.attrs = { start: list.start };
    return node;
  };

  const cellNode = (cell: Tokens.TableCell, type: "tableHeader" | "tableCell"): DocNode => ({
    type,
    content: [{ type: "paragraph", content: inline(cell.tokens, []) }],
  });

  const tableNode = (table: Tokens.Table): DocNode => ({
    type: "table",
    content: [
      { type: "tableRow", content: table.header.map((cell) => cellNode(cell, "tableHeader")) },
      ...table.rows.map((row) => ({ type: "tableRow", content: row.map((cell) => cellNode(cell, "tableCell")) })),
    ],
  });

  const blocks = (tokens: Token[] | undefined): DocNode[] => {
    const out: DocNode[] = [];
    for (const token of tokens ?? []) {
      switch (token.type) {
        case "space":
        case "def":
          break;
        case "heading": {
          const t = token as Tokens.Heading;
          if (t.depth >= 1 && t.depth <= 6) {
            out.push({ type: "heading", attrs: { level: t.depth }, content: inline(t.tokens, []) });
          } else {
            out.push({ type: "paragraph", content: inline(t.tokens, [{ type: "bold" }]) });
          }
          break;
        }
        case "paragraph": {
          const t = token as Tokens.Paragraph;
          const math = blockMathFrom(t.text);
          if (math) out.push(math);
          else out.push(...paragraphFrom(inline(t.tokens, [])));
          break;
        }
        case "text": {
          // Tight list items carry their inline content as block-level "text" tokens.
          const t = token as Tokens.Text;
          const content = t.tokens?.length ? inline(t.tokens, []) : textWithWikiLinks(t.text);
          out.push(...paragraphFrom(content));
          break;
        }
        case "blockquote":
          out.push({ type: "blockquote", content: ensureBlocks(blocks((token as Tokens.Blockquote).tokens)) });
          break;
        case "code": {
          const t = token as Tokens.Code;
          const lang = (t.lang ?? "").trim().split(/\s+/)[0] ?? "";
          if (lang === "mermaid") {
            out.push({ type: "mermaid", attrs: { code: t.text } });
          } else {
            out.push({
              type: "codeBlock",
              attrs: { language: lang || null },
              content: t.text ? [{ type: "text", text: t.text }] : [],
            });
          }
          break;
        }
        case "list":
          out.push(listNode(token as Tokens.List));
          break;
        case "table":
          out.push(tableNode(token as Tokens.Table));
          break;
        case "hr":
          out.push({ type: "horizontalRule" });
          break;
        case "html":
          note(RAW_HTML_NOTE);
          break;
        default: {
          const t = token as Tokens.Generic;
          if (t.tokens?.length) out.push(...blocks(t.tokens));
          else if (typeof t.text === "string") out.push(...paragraphFrom(textNodes(t.text)));
        }
      }
    }
    return out;
  };

  const doc = validateDoc({ type: "doc", content: blocks(marked.lexer(markdown)) });
  return { doc, lossy };
}
