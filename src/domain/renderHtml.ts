import katex from "katex";
import type { DocNode } from "./types";
import { isSafeUrl } from "./validation";

export interface RenderHtmlOptions {
  /** Returns a URL or data: URL for an assetId. */
  resolveAsset?: (assetId: string) => string | undefined;
  /** Rendered SVG for a mermaid block (the UI passes mermaid's strict-mode output). Fallback: source code. */
  mermaidSvg?: (code: string) => string | undefined;
  /** Wrap the output in a complete HTML document with inline print-friendly CSS. */
  fullDocument?: boolean;
  title?: string;
}

export interface RenderHtmlResult {
  html: string;
  lossy: string[];
}

type Mark = NonNullable<DocNode["marks"]>[number];

export const MERMAID_SOURCE_NOTE = "Mermaid diagram exported as source";
export const KATEX_STYLESHEET_NOTE =
  "KaTeX equations are emitted as KaTeX HTML; the KaTeX stylesheet must be provided by the host to render them";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

const STYLE_PATTERNS = {
  color: /^(#[0-9a-fA-F]{3,8}|rgb\(\s*[\d.%,\s]+\)|[a-zA-Z]{3,20})$/,
  fontFamily: /^[\w\s,"'-]{1,120}$/,
  fontSize: /^\d+(\.\d+)?(px|pt|em|rem|%)$/,
};

const CALLOUT_KINDS = ["note", "warning", "observation"];
const ALIGNS = ["left", "center", "right"];

export const PRINT_CSS = `body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5;color:#111;margin:0;background:#fff}
.pkms-doc{max-width:48rem;margin:2rem auto;padding:0 1rem}
h1,h2,h3,h4,h5,h6{line-height:1.25}
pre{background:#f5f5f5;padding:.75rem;overflow:auto;border-radius:4px;white-space:pre-wrap}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #ccc;padding:.4rem .6rem;vertical-align:top;text-align:left}
th{background:#f3f4f6}
blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1rem;color:#444}
.pkms-callout{border-left:4px solid #2563eb;background:#eff6ff;padding:.75rem 1rem;margin:1rem 0;border-radius:4px}
.pkms-callout[data-kind="warning"]{border-color:#d97706;background:#fffbeb}
.pkms-callout[data-kind="observation"]{border-color:#059669;background:#ecfdf5}
.pkms-callout-title{font-weight:600;margin-bottom:.25rem}
.pkms-definition{margin:.75rem 0}
.pkms-definition-term{font-weight:600}
.pkms-image-figure{margin:1rem 0}
.pkms-image-figure img{max-width:100%;height:auto}
.pkms-image-figure figcaption{font-size:.9em;color:#555}
.pkms-inline-image{max-width:100%;height:auto;vertical-align:middle}
.pkms-task-list{list-style:none;padding-left:0}
.pkms-task-item input{margin-right:.4rem}
.pkms-footnote-def{font-size:.9em;color:#444;margin-top:.5rem}
.pkms-file{display:inline-block;border:1px solid #ccc;border-radius:4px;padding:.25rem .5rem}
.pkms-math-block{overflow-x:auto;margin:1rem 0}
.pkms-mermaid{margin:1rem 0}
@media print{body{color:#000}.pkms-doc{margin:0;max-width:none;padding:0}pre{white-space:pre-wrap}a{color:inherit;text-decoration:none}.pkms-callout,pre,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Project the canonical document JSON to self-contained HTML. Dropped or approximated content is reported in `lossy`. */
export function renderDocHtml(doc: DocNode, opts: RenderHtmlOptions = {}): RenderHtmlResult {
  const lossy: string[] = [];
  const note = (message: string): void => {
    if (!lossy.includes(message)) lossy.push(message);
  };

  const str = (value: unknown): string => (typeof value === "string" ? value : "");
  const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

  const assetUrl = (assetId: string): string | undefined => {
    if (!assetId) return undefined;
    const url = opts.resolveAsset?.(assetId);
    if (!url) return undefined;
    // Never emit script-capable or non-image data URLs.
    if (/^\s*(javascript|vbscript):/i.test(url) || /^\s*data:(?!image\/)/i.test(url)) return undefined;
    return url;
  };

  const mathHtml = (latex: string, displayMode: boolean): string => {
    note(KATEX_STYLESHEET_NOTE);
    try {
      return katex.renderToString(latex, { displayMode, throwOnError: false, trust: false, strict: "ignore" });
    } catch {
      return escapeHtml(latex);
    }
  };

  const textStyleCss = (attrs: Record<string, unknown> | undefined): string => {
    const parts: string[] = [];
    let dropped = false;
    const checks: [string, RegExp, string][] = [
      [str(attrs?.color), STYLE_PATTERNS.color, "color"],
      [str(attrs?.fontFamily), STYLE_PATTERNS.fontFamily, "font-family"],
      [str(attrs?.fontSize), STYLE_PATTERNS.fontSize, "font-size"],
    ];
    for (const [value, pattern, property] of checks) {
      if (!value) continue;
      if (pattern.test(value)) parts.push(`${property}: ${value}`);
      else dropped = true;
    }
    if (dropped) note("Unsupported text style value was dropped from the HTML export");
    return parts.join("; ");
  };

  const applyMark = (html: string, mark: Mark): string => {
    switch (mark.type) {
      case "bold":
        return `<strong>${html}</strong>`;
      case "italic":
        return `<em>${html}</em>`;
      case "underline":
        return `<u>${html}</u>`;
      case "strike":
        return `<s>${html}</s>`;
      case "code":
        return `<code>${html}</code>`;
      case "highlight":
        return `<mark>${html}</mark>`;
      case "link": {
        const href = str(mark.attrs?.href);
        if (href && isSafeUrl(href)) return `<a href="${escapeHtml(href)}">${html}</a>`;
        note("Unsafe link was dropped from the HTML export");
        return html;
      }
      case "textStyle": {
        const css = textStyleCss(mark.attrs);
        return css ? `<span style="${escapeHtml(css)}">${html}</span>` : html;
      }
      default:
        return html;
    }
  };

  const imageHtml = (node: DocNode, figure: boolean): string => {
    const attrs = node.attrs ?? {};
    const assetId = str(attrs.assetId);
    const alt = escapeHtml(str(attrs.alt));
    const src = assetUrl(assetId);
    if (!src) note(`Image ${assetId ? `"${assetId}"` : "without an asset"} is not embedded in the HTML export`);
    const srcAttr = escapeHtml(src ?? "");
    if (!figure) return `<img class="pkms-inline-image" src="${srcAttr}" alt="${alt}">`;
    const align = ALIGNS.includes(str(attrs.align)) ? str(attrs.align) : "center";
    const width = num(attrs.width);
    const sizing = width > 0 ? `width: ${Math.round(width)}px; max-width: 100%` : "max-width: 100%";
    const caption = str(attrs.caption);
    const figcaption = caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : "";
    return `<figure class="pkms-image-figure" data-align="${align}" style="text-align: ${align}"><img src="${srcAttr}" alt="${alt}" style="${sizing}">${figcaption}</figure>`;
  };

  const fileHtml = (node: DocNode): string => {
    const attrs = node.attrs ?? {};
    const name = str(attrs.name) || "attachment";
    const size = num(attrs.size) > 0 ? ` (${formatBytes(num(attrs.size))})` : "";
    const href = assetUrl(str(attrs.assetId));
    const label = escapeHtml(`${name}${size}`);
    if (!href) {
      note(`Attachment "${name}" is not embedded in the HTML export`);
      return `<span class="pkms-file">${label}</span>`;
    }
    return `<a class="pkms-file" href="${escapeHtml(href)}" download="${escapeHtml(name)}">${label}</a>`;
  };

  const inlineHtml = (node: DocNode): string => {
    if (node.type === "text" || (node.type === undefined && node.text !== undefined)) {
      let html = escapeHtml(node.text ?? "");
      for (const mark of node.marks ?? []) html = applyMark(html, mark);
      return html;
    }
    switch (node.type) {
      case "hardBreak":
        return "<br>";
      case "mathInline":
      case "inlineMath":
        return `<span class="pkms-math-inline">${mathHtml(str(node.attrs?.latex), false)}</span>`;
      case "wikiLink": {
        const label = escapeHtml(str(node.attrs?.label) || "Untitled page");
        const target = str(node.attrs?.targetItemId);
        return `<span class="pkms-wikilink"${target ? ` data-target-id="${escapeHtml(target)}"` : ""}>${label}</span>`;
      }
      case "footnoteRef":
        return `<sup class="pkms-footnote-ref">${Math.round(num(node.attrs?.id))}</sup>`;
      case "image":
      case "pkmsImage":
        return imageHtml(node, false);
      case "fileAttachment":
        return fileHtml(node);
      default:
        return inlineChildren(node);
    }
  };

  const inlineChildren = (node: DocNode): string => (node.content ?? []).map(inlineHtml).join("");

  const blocksOf = (nodes: DocNode[] | undefined): string => (nodes ?? []).map(blockHtml).join("\n");

  const tableHtml = (node: DocNode): string => {
    const rows = (node.content ?? []).filter((row) => row.type === "tableRow");
    const rowHtml = (row: DocNode): string =>
      `<tr>${(row.content ?? [])
        .map((cell) => {
          const tag = cell.type === "tableHeader" ? "th" : "td";
          return `<${tag}>${blocksOf(cell.content)}</${tag}>`;
        })
        .join("")}</tr>`;
    const [head, ...body] = rows;
    const headHtml = head ? `<thead>${rowHtml(head)}</thead>` : "";
    const bodyHtml = body.length > 0 ? `<tbody>${body.map(rowHtml).join("")}</tbody>` : "";
    return `<table class="pkms-table">${headHtml}${bodyHtml}</table>`;
  };

  const blockHtml = (node: DocNode): string => {
    switch (node.type) {
      case "paragraph":
        return `<p>${inlineChildren(node)}</p>`;
      case "heading": {
        const level = Math.min(6, Math.max(1, Math.round(num(node.attrs?.level)) || 1));
        return `<h${level}>${inlineChildren(node)}</h${level}>`;
      }
      case "bulletList":
        return `<ul>${blocksOf(node.content)}</ul>`;
      case "orderedList": {
        const start = Math.round(num(node.attrs?.start));
        return `<ol${start > 1 ? ` start="${start}"` : ""}>${blocksOf(node.content)}</ol>`;
      }
      case "listItem":
        return `<li>${blocksOf(node.content)}</li>`;
      case "taskList":
        return `<ul class="pkms-task-list">${blocksOf(node.content)}</ul>`;
      case "taskItem": {
        const checked = node.attrs?.checked ? " checked" : "";
        return `<li class="pkms-task-item"><input type="checkbox" disabled${checked}><div>${blocksOf(node.content)}</div></li>`;
      }
      case "blockquote":
        return `<blockquote>${blocksOf(node.content)}</blockquote>`;
      case "codeBlock": {
        const lang = str(node.attrs?.language);
        const cls = /^[\w+#.-]{1,40}$/.test(lang) ? ` class="language-${lang}"` : "";
        return `<pre><code${cls}>${escapeHtml(textOf(node))}</code></pre>`;
      }
      case "horizontalRule":
        return "<hr>";
      case "table":
        return tableHtml(node);
      case "callout": {
        const kind = CALLOUT_KINDS.includes(str(node.attrs?.kind)) ? str(node.attrs?.kind) : "note";
        const title = str(node.attrs?.title);
        const titleHtml = title ? `<div class="pkms-callout-title">${escapeHtml(title)}</div>` : "";
        return `<div class="pkms-callout" data-kind="${kind}">${titleHtml}${blocksOf(node.content)}</div>`;
      }
      case "toggleBlock": {
        const children = node.content ?? [];
        const summaryNode = children.find((c) => c.type === "toggleSummary");
        const bodyNode = children.find((c) => c.type === "toggleBody");
        const summary = summaryNode ? inlineChildren(summaryNode) : "Toggle";
        const open = node.attrs?.open === false ? "" : " open";
        return `<details${open} class="pkms-toggle" data-toggle-block><summary>${summary}</summary>${blocksOf(bodyNode?.content)}</details>`;
      }
      case "toggleSummary":
        return inlineChildren(node);
      case "toggleBody":
        return blocksOf(node.content);
      case "definition": {
        const term = escapeHtml(str(node.attrs?.term));
        return `<div class="pkms-definition" data-term="${term}"><div class="pkms-definition-term">${term}</div><div class="pkms-definition-body">${blocksOf(node.content)}</div></div>`;
      }
      case "footnoteDef": {
        const id = Math.round(num(node.attrs?.id));
        return `<div class="pkms-footnote-def" data-footnote-def="${id}"><sup>${id}</sup> ${blocksOf(node.content)}</div>`;
      }
      case "mermaid": {
        const code = str(node.attrs?.code);
        const svg = opts.mermaidSvg?.(code);
        if (svg) return `<figure class="pkms-mermaid">${svg}</figure>`;
        note(MERMAID_SOURCE_NOTE);
        return `<pre><code class="language-mermaid">${escapeHtml(code)}</code></pre>`;
      }
      case "blockMath":
      case "mathBlock":
        return `<div class="pkms-math-block">${mathHtml(str(node.attrs?.latex), true)}</div>`;
      case "image":
      case "pkmsImage":
        return imageHtml(node, true);
      case "fileAttachment":
        return `<p>${fileHtml(node)}</p>`;
      case "text":
        return `<p>${inlineHtml(node)}</p>`;
      default:
        return blocksOf(node.content);
    }
  };

  const textOf = (node: DocNode): string => node.text ?? (node.content ?? []).map(textOf).join("");

  const body = `<article class="pkms-doc">${blocksOf(doc.content)}</article>`;
  if (!opts.fullDocument) return { html: body, lossy };

  const title = escapeHtml(opts.title ?? "Document");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
  return { html, lossy };
}
