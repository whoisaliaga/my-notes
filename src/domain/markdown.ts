import type { DocNode } from "./types";

export interface MarkdownOptions {
  /** Resolve a local assetId to a repo-relative path (e.g. "assets/filesystem.png"). */
  resolveAsset?: (assetId: string) => string | undefined;
  /**
   * Resolve a wiki link target to a repo-relative Markdown path. When it returns undefined the link
   * is kept as `[[label]]` text.
   */
  resolveWikiLink?: (targetItemId: string | null, label: string) => string | undefined;
}

export interface MarkdownResult {
  markdown: string;
  /** Human-readable descriptions of constructs Markdown cannot represent faithfully. */
  lossy: string[];
}

/**
 * Project the canonical document JSON to GitHub-flavoured Markdown.
 * Markdown is a derived view: any information dropped here is reported in `lossy`.
 */
export function renderMarkdown(doc: DocNode, opts: MarkdownOptions = {}): MarkdownResult {
  const lossy = new Set<string>();
  const footnoteDefs: string[] = [];
  let footnoteCounter = 0;
  const keepFootnotes = new Set<number>();

  const lossyOnce = (msg: string): void => {
    lossy.add(msg);
  };

  const renderInline = (node: DocNode): string => {
    switch (node.type) {
      case "text": {
        let text = escapeInline(node.text ?? "");
        for (const mark of node.marks ?? []) {
          switch (mark.type) {
            case "bold":
              text = `**${text}**`;
              break;
            case "italic":
              text = `*${text}*`;
              break;
            case "strike":
              text = `~~${text}~~`;
              break;
            case "underline":
              text = `<u>${text}</u>`;
              lossyOnce("Underline is emitted as inline HTML <u>; GitHub renders it but plain Markdown readers may not.");
              break;
            case "code":
              text = `\`${(node.text ?? "").replace(/`/g, "\\`")}\``;
              break;
            case "link": {
              const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";
              text = `[${text}](${href})`;
              break;
            }
            case "highlight":
              text = `==${text}==`;
              lossyOnce("Text highlight is not representable in GFM; emitted as ==text==.");
              break;
            case "textStyle": {
              const attrs = mark.attrs ?? {};
              const dropped: string[] = [];
              if (typeof attrs.color === "string" && attrs.color) dropped.push(`color ${attrs.color}`);
              if (typeof attrs.fontFamily === "string" && attrs.fontFamily) dropped.push(`font ${attrs.fontFamily}`);
              if (typeof attrs.fontSize === "string" && attrs.fontSize) dropped.push(`size ${attrs.fontSize}`);
              if (typeof attrs.lineHeight === "string" && attrs.lineHeight) dropped.push(`line-height ${attrs.lineHeight}`);
              if (dropped.length > 0) lossyOnce(`Inline text styling dropped in Markdown: ${dropped.join(", ")}.`);
              break;
            }
            default:
              break;
          }
        }
        return text;
      }
      case "hardBreak":
        return "  \n";
      case "wikiLink": {
        const label = String(node.attrs?.label ?? "");
        const target = typeof node.attrs?.targetItemId === "string" ? node.attrs.targetItemId : null;
        const path = opts.resolveWikiLink?.(target, label);
        if (path) return `[${escapeInline(label)}](${path})`;
        return `[[${label.replace(/\]\]/g, "]\\]")}]]`;
      }
      case "mathInline":
      case "inlineMath": {
        const latex = String(node.attrs?.latex ?? "");
        return `$${latex}$`;
      }
      case "footnoteRef": {
        const id = Number(node.attrs?.id ?? 0);
        const label = String(node.attrs?.label ?? "");
        keepFootnotes.add(id);
        footnoteCounter += 1;
        void label;
        return `[^${id}]`;
      }
      case "image":
      case "pkmsImage": {
        const assetId = String(node.attrs?.assetId ?? "");
        const alt = String(node.attrs?.alt ?? "");
        const caption = String(node.attrs?.caption ?? "");
        const width = typeof node.attrs?.width === "number" ? node.attrs.width : null;
        const align = String(node.attrs?.align ?? "center");
        const path = opts.resolveAsset?.(assetId) ?? assetId;
        if (width !== null || align !== "center") {
          lossyOnce("Image width/alignment is dropped in Markdown (images render at natural size).");
        }
        const img = `![${escapeInline(alt)}](${path})`;
        return caption ? `${img}\n\n*${escapeInline(caption)}*` : img;
      }
      default: {
        if (node.content) return node.content.map(renderInline).join("");
        return "";
      }
    }
  };

  const renderBlocks = (nodes: DocNode[], indent = ""): string => {
    const parts: string[] = [];
    for (const node of nodes) {
      const block = renderBlock(node, indent);
      if (block !== null && block !== "") parts.push(block);
      else if (block === "") parts.push("");
    }
    return parts.join("\n\n");
  };

  const renderBlock = (node: DocNode, indent = ""): string => {
    switch (node.type) {
      case "paragraph":
        return renderInlineChildren(node);
      case "heading": {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
        return `${"#".repeat(level)} ${renderInlineChildren(node)}`;
      }
      case "bulletList":
        return (node.content ?? [])
          .map((li) => {
            const inner = (li.content ?? []).map((c) => renderBlocks([c], "")).join("\n");
            return `${indent}- ${inner.replace(/\n/g, `\n${indent}  `)}`;
          })
          .join("\n");
      case "orderedList":
        return (node.content ?? [])
          .map((li, i) => {
            const inner = (li.content ?? []).map((c) => renderBlocks([c], "")).join("\n");
            return `${indent}${i + 1}. ${inner.replace(/\n/g, `\n${indent}   `)}`;
          })
          .join("\n");
      case "listItem":
        return renderBlocks(node.content ?? [], indent);
      case "taskList":
        return (node.content ?? [])
          .map((li) => {
            const checked = Boolean(li.attrs?.checked);
            const inner = (li.content ?? []).map((c) => renderBlocks([c], "")).join("\n");
            return `${indent}- [${checked ? "x" : " "}] ${inner.replace(/\n/g, `\n${indent}  `)}`;
          })
          .join("\n");
      case "taskItem": {
        const checked = Boolean(node.attrs?.checked);
        return `${indent}- [${checked ? "x" : " "}] ${renderBlocks(node.content ?? [], indent)}`;
      }
      case "blockquote":
        return renderBlocks(node.content ?? [])
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
      case "codeBlock": {
        const lang = String(node.attrs?.language ?? "");
        const code = textContent(node);
        return `\`\`\`${lang}\n${code.replace(/```/g, "\\`\\`\\`")}\n\`\`\``;
      }
      case "horizontalRule":
        return "---";
      case "table": {
        const rows = (node.content ?? []).filter((r) => r.type === "tableRow");
        if (rows.length === 0) return "";
        const cellText = (cell: DocNode): string =>
          renderBlocks(cell.content ?? [], "")
            .replace(/\n+/g, " ")
            .replace(/\|/g, "\\|")
            .trim();
        const headerRow = rows[0];
        const headerCells = (headerRow?.content ?? []).map(cellText);
        const lines: string[] = [];
        lines.push(`| ${headerCells.join(" | ")} |`);
        lines.push(`| ${headerCells.map(() => "---").join(" | ")} |`);
        for (const row of rows.slice(1)) {
          const cells = (row.content ?? []).map(cellText);
          while (cells.length < headerCells.length) cells.push("");
          lines.push(`| ${cells.slice(0, headerCells.length).join(" | ")} |`);
        }
        return lines.join("\n");
      }
      case "callout": {
        const kind = String(node.attrs?.kind ?? "note");
        const alert = kind === "warning" ? "WARNING" : kind === "observation" ? "TIP" : "NOTE";
        const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
        if (title) lossyOnce("Callout custom titles are not preserved in Markdown alerts.");
        const body = renderBlocks(node.content ?? [])
          .split("\n")
          .map((l) => `> ${l}`)
          .join("\n");
        return `> [!${alert}]\n${body}`;
      }
      case "toggleBlock": {
        const children = node.content ?? [];
        const summaryNode = children.find((c) => c.type === "toggleSummary");
        const bodyNode = children.find((c) => c.type === "toggleBody");
        // Summary is HTML-embedded, so it is emitted as plain escaped text (Markdown escapes would show literally).
        const summary = escapeHtmlText(summaryNode ? textContent(summaryNode) : "Toggle");
        const body = renderBlocks(bodyNode?.content ?? []);
        lossyOnce("Toggle blocks are exported as HTML <details>.");
        const open = node.attrs?.open === false ? "" : " open";
        return `<details${open}>\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;
      }
      case "toggleSummary":
        return renderInlineChildren(node);
      case "toggleBody":
        return renderBlocks(node.content ?? []);
      case "definition": {
        const term = String(node.attrs?.term ?? "");
        const body = renderBlocks(node.content ?? []);
        lossyOnce("Definition blocks are flattened to a bold term + paragraph in Markdown.");
        return `**${escapeInline(term)}**\n\n${body}`;
      }
      case "footnoteDef": {
        const id = Number(node.attrs?.id ?? 0);
        const body = renderBlocks(node.content ?? []);
        footnoteDefs.push(`[^${id}]: ${body.replace(/\n+/g, " ")}`);
        if (!keepFootnotes.has(id)) return "";
        return `[^${id}]`;
      }
      case "mathBlock":
      case "blockMath": {
        const latex = String(node.attrs?.latex ?? "");
        return `$$\n${latex}\n$$`;
      }
      case "mermaid": {
        const code = String(node.attrs?.code ?? "");
        return `\`\`\`mermaid\n${code}\n\`\`\``;
      }
      case "image":
      case "pkmsImage": {
        return renderInline(node);
      }
      case "fileAttachment": {
        const assetId = String(node.attrs?.assetId ?? "");
        const name = String(node.attrs?.name ?? "attachment");
        const path = opts.resolveAsset?.(assetId) ?? assetId;
        return `[📎 ${escapeInline(name)}](${path})`;
      }
      default:
        return renderInline(node);
    }
  };

  const renderInlineChildren = (node: DocNode): string => (node.content ?? []).map(renderInline).join("");

  let body = renderBlocks(doc.content ?? []);
  if (footnoteDefs.length > 0) body += `\n\n${footnoteDefs.join("\n")}`;

  return { markdown: `${body.trim()}\n`, lossy: [...lossy] };
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeInline(text: string): string {
  return text.replace(/([\\`*_{}\[\]()#+\-.!|>~<])/g, "\\$1");
}

export function textContent(node: DocNode): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(textContent).join("");
}
