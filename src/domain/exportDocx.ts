import * as docx from "docx";
import type { DocNode } from "./types";
import { isSafeUrl } from "./validation";

export interface DocxAsset {
  data: Uint8Array;
  mime: string;
  width?: number;
  height?: number;
}

export interface DocxOptions {
  resolveAsset?: (assetId: string) => DocxAsset | undefined;
  title?: string;
}

export interface DocxResult {
  bytes: Uint8Array;
  lossy: string[];
}

type Run = docx.TextRun | docx.ExternalHyperlink | docx.ImageRun;
type Block = docx.Paragraph | docx.Table;
type Mark = NonNullable<DocNode["marks"]>[number];

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  font?: string;
  /** Half-points, as docx expects. */
  size?: number;
  highlight?: "yellow";
}

interface BlockCtx {
  /** Left indent in twips. */
  indent: number;
  italics: boolean;
  bold: boolean;
}

const MONO = "Courier New";
const LIST_STEP = 360;
const QUOTE_INDENT = 720;
const FOOTNOTE_NOTE = "Footnotes exported as plain text";
const MATH_NOTE = "Equations exported as LaTeX text";
const MERMAID_NOTE = "Mermaid diagram exported as source";

const HEADINGS = [
  docx.HeadingLevel.HEADING_1,
  docx.HeadingLevel.HEADING_2,
  docx.HeadingLevel.HEADING_3,
  docx.HeadingLevel.HEADING_4,
  docx.HeadingLevel.HEADING_5,
  docx.HeadingLevel.HEADING_6,
];

const CALLOUT_FILL: Record<string, { label: string; fill: string }> = {
  note: { label: "Note", fill: "DBEAFE" },
  warning: { label: "Warning", fill: "FEF3C7" },
  observation: { label: "Observation", fill: "D1FAE5" },
};

function imageType(mime: string): "png" | "jpg" | "gif" | "bmp" | null {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/bmp":
      return "bmp";
    default:
      return null; // WebP and others are not embeddable by docx.
  }
}

/** CSS-like font size ("14px", "11pt", "1.2em") to docx half-points. */
function halfPointsFrom(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(px|pt|em|rem)$/.exec(value.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  const points = match[2] === "px" ? amount * 0.75 : match[2] === "pt" ? amount : amount * 12;
  return Math.round(points * 2);
}

function textOf(node: DocNode): string {
  return node.text ?? (node.content ?? []).map(textOf).join("");
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Convert the document to a DOCX file. Unsupported constructs are reported in `lossy`. */
export async function renderDocx(doc: DocNode, opts: DocxOptions = {}): Promise<DocxResult> {
  const lossy: string[] = [];
  const note = (message: string): void => {
    if (!lossy.includes(message)) lossy.push(message);
  };
  const footnotes = new Map<number, string>();

  const styleFromMarks = (base: RunStyle, marks: Mark[] | undefined): { style: RunStyle; link?: string } => {
    const style: RunStyle = { ...base };
    let link: string | undefined;
    for (const mark of marks ?? []) {
      switch (mark.type) {
        case "bold":
          style.bold = true;
          break;
        case "italic":
          style.italics = true;
          break;
        case "underline":
          style.underline = true;
          break;
        case "strike":
          style.strike = true;
          break;
        case "code":
          style.font = MONO;
          break;
        case "highlight":
          style.highlight = "yellow";
          break;
        case "link": {
          const href = str(mark.attrs?.href);
          if (href && isSafeUrl(href)) link = href;
          else note("Unsafe link was dropped from the DOCX export");
          break;
        }
        case "textStyle": {
          const color = str(mark.attrs?.color);
          if (color) {
            if (/^#?[0-9a-fA-F]{6}$/.test(color)) style.color = color.replace("#", "").toUpperCase();
            else note("Unsupported text colour was dropped from the DOCX export");
          }
          const family = str(mark.attrs?.fontFamily).split(",")[0]?.replace(/["']/g, "").trim() ?? "";
          if (family && /^[\w\s-]+$/.test(family)) style.font = family;
          const size = halfPointsFrom(str(mark.attrs?.fontSize));
          if (size) style.size = size;
          break;
        }
        default:
          break;
      }
    }
    return { style, link };
  };

  const runOptions = (value: string, style: RunStyle) => ({
    text: value,
    ...(style.bold ? { bold: true } : {}),
    ...(style.italics ? { italics: true } : {}),
    ...(style.underline ? { underline: { type: docx.UnderlineType.SINGLE } } : {}),
    ...(style.strike ? { strike: true } : {}),
    ...(style.color ? { color: style.color } : {}),
    ...(style.font ? { font: style.font } : {}),
    ...(style.size ? { size: style.size } : {}),
    ...(style.highlight ? { highlight: style.highlight } : {}),
  });

  const imageRun = (node: DocNode): Run => {
    const attrs = node.attrs ?? {};
    const alt = str(attrs.alt) || str(attrs.caption) || "image";
    const assetId = str(attrs.assetId);
    const asset = assetId ? opts.resolveAsset?.(assetId) : undefined;
    if (!asset) {
      note(`Image "${alt}" was not available for DOCX export`);
      return new docx.TextRun({ text: `[Image: ${alt}]`, italics: true });
    }
    const type = imageType(asset.mime);
    if (!type) {
      note(`Image "${alt}" format ${asset.mime} is not supported in DOCX export`);
      return new docx.TextRun({ text: `[Image: ${alt}]`, italics: true });
    }
    const requested = typeof attrs.width === "number" && attrs.width > 0 ? attrs.width : 420;
    const width = Math.min(Math.round(requested), 600);
    const height =
      asset.width && asset.height ? Math.round((width * asset.height) / asset.width) : 300;
    return new docx.ImageRun({
      type,
      data: asset.data,
      transformation: { width, height },
      altText: { name: alt, title: alt, description: alt },
    });
  };

  const runsOf = (nodes: DocNode[] | undefined, base: RunStyle): Run[] => {
    const out: Run[] = [];
    for (const node of nodes ?? []) {
      if (node.type === "text" || (node.type === undefined && node.text !== undefined)) {
        const value = node.text ?? "";
        if (!value) continue;
        const { style, link } = styleFromMarks(base, node.marks);
        if (link) {
          out.push(
            new docx.ExternalHyperlink({
              link,
              children: [new docx.TextRun(runOptions(value, { ...style, underline: true, color: "0563C1" }))],
            }),
          );
        } else {
          out.push(new docx.TextRun(runOptions(value, style)));
        }
        continue;
      }
      switch (node.type) {
        case "hardBreak":
          out.push(new docx.TextRun({ break: 1 }));
          break;
        case "mathInline":
        case "inlineMath":
          note(MATH_NOTE);
          out.push(new docx.TextRun({ text: `$${str(node.attrs?.latex)}$`, font: MONO }));
          break;
        case "footnoteRef":
          note(FOOTNOTE_NOTE);
          out.push(new docx.TextRun({ text: `[${Math.round(Number(node.attrs?.id ?? 0))}]`, superScript: true }));
          break;
        case "image":
        case "pkmsImage":
          out.push(imageRun(node));
          break;
        case "fileAttachment":
          out.push(new docx.TextRun({ text: fileLabel(node) }));
          break;
        default:
          out.push(...runsOf(node.content, base));
      }
    }
    return out;
  };

  const fileLabel = (node: DocNode): string => {
    const size = Number(node.attrs?.size ?? 0);
    const name = str(node.attrs?.name) || "attachment";
    return `📎 ${name}${size > 0 ? ` (${Math.max(1, Math.round(size / 1024))} KB)` : ""}`;
  };

  const paragraph = (children: Run[], indent?: { left: number; hanging?: number }): docx.Paragraph =>
    new docx.Paragraph({
      children,
      spacing: { after: 120 },
      ...(indent ? { indent } : {}),
    });

  const codeLines = (code: string, indent: number): docx.Paragraph[] =>
    code.split("\n").map(
      (line) =>
        new docx.Paragraph({
          children: [new docx.TextRun({ text: line, font: MONO, size: 20 })],
          shading: { type: docx.ShadingType.CLEAR, color: "auto", fill: "F3F4F6" },
          spacing: { after: 0 },
          ...(indent ? { indent: { left: indent } } : {}),
        }),
    );

  const listBlocks = (list: DocNode, ctx: BlockCtx): Block[] => {
    const out: Block[] = [];
    (list.content ?? []).forEach((item, index) => {
      const marker =
        list.type === "orderedList"
          ? `${index + 1}. `
          : list.type === "taskList"
            ? item.attrs?.checked
              ? "☑ "
              : "☐ "
            : "• ";
      out.push(...listItemBlocks(item, ctx, marker));
    });
    return out;
  };

  const isList = (node: DocNode): boolean =>
    node.type === "bulletList" || node.type === "orderedList" || node.type === "taskList";

  const listItemBlocks = (item: DocNode, ctx: BlockCtx, marker: string): Block[] => {
    const out: Block[] = [];
    const childIndent = ctx.indent + LIST_STEP;
    let first = true;
    for (const child of item.content ?? []) {
      if (isList(child)) {
        if (first) {
          out.push(paragraph([new docx.TextRun({ text: marker })], { left: childIndent, hanging: LIST_STEP }));
          first = false;
        }
        out.push(...listBlocks(child, { ...ctx, indent: childIndent }));
      } else if (child.type === "paragraph" || child.type === "text") {
        const runs = runsOf(child.type === "text" ? [child] : child.content, { italics: ctx.italics, bold: ctx.bold });
        const children = first ? [new docx.TextRun({ text: marker }), ...runs] : runs;
        out.push(paragraph(children, first ? { left: childIndent, hanging: LIST_STEP } : { left: childIndent }));
        first = false;
      } else {
        out.push(...blocksOf([child], { ...ctx, indent: childIndent }));
        first = false;
      }
    }
    if (out.length === 0) out.push(paragraph([new docx.TextRun({ text: marker })], { left: childIndent, hanging: LIST_STEP }));
    return out;
  };

  const tableBlock = (node: DocNode, ctx: BlockCtx): docx.Table | null => {
    const rows = (node.content ?? []).filter((row) => row.type === "tableRow");
    if (rows.length === 0) return null;
    return new docx.Table({
      width: { size: 100, type: docx.WidthType.PERCENTAGE },
      rows: rows.map((row, rowIndex) => {
        const cells = row.content ?? [];
        const isHeader = rowIndex === 0 && cells.some((cell) => cell.type === "tableHeader");
        return new docx.TableRow({
          tableHeader: isHeader,
          children: cells.map((cell) => {
            const children = blocksOf(cell.content, {
              indent: 0,
              italics: ctx.italics,
              bold: isHeader || cell.type === "tableHeader",
            });
            return new docx.TableCell({
              ...(isHeader
                ? { shading: { type: docx.ShadingType.CLEAR, color: "auto", fill: "E5E7EB" } }
                : {}),
              children: children.length > 0 ? children : [paragraph([])],
            });
          }),
        });
      }),
    });
  };

  const blocksOf = (nodes: DocNode[] | undefined, ctx: BlockCtx): Block[] => {
    const out: Block[] = [];
    const base = { italics: ctx.italics, bold: ctx.bold };
    for (const node of nodes ?? []) {
      switch (node.type) {
        case "paragraph":
          out.push(paragraph(runsOf(node.content, base), ctx.indent ? { left: ctx.indent } : undefined));
          break;
        case "heading": {
          const level = Math.min(6, Math.max(1, Math.round(Number(node.attrs?.level ?? 1)) || 1));
          out.push(new docx.Paragraph({ heading: HEADINGS[level - 1], children: runsOf(node.content, base) }));
          break;
        }
        case "bulletList":
        case "orderedList":
        case "taskList":
          out.push(...listBlocks(node, ctx));
          break;
        case "blockquote":
          out.push(...blocksOf(node.content, { indent: ctx.indent + QUOTE_INDENT, italics: true, bold: ctx.bold }));
          break;
        case "codeBlock":
          out.push(...codeLines(textOf(node), ctx.indent));
          break;
        case "mermaid":
          note(MERMAID_NOTE);
          out.push(...codeLines(str(node.attrs?.code), ctx.indent));
          break;
        case "blockMath":
        case "mathBlock":
          note(MATH_NOTE);
          out.push(paragraph([new docx.TextRun({ text: `$$${str(node.attrs?.latex)}$$`, font: MONO })], ctx.indent ? { left: ctx.indent } : undefined));
          break;
        case "horizontalRule":
          out.push(
            new docx.Paragraph({
              border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } },
              spacing: { after: 120 },
            }),
          );
          break;
        case "table": {
          const table = tableBlock(node, ctx);
          if (table) out.push(table);
          break;
        }
        case "callout": {
          const kind = CALLOUT_FILL[str(node.attrs?.kind)] ? str(node.attrs?.kind) : "note";
          const spec = CALLOUT_FILL[kind] ?? { label: "Note", fill: "DBEAFE" };
          const title = str(node.attrs?.title);
          out.push(
            new docx.Paragraph({
              children: [new docx.TextRun({ text: title ? `${spec.label}: ${title}` : spec.label, bold: true })],
              shading: { type: docx.ShadingType.CLEAR, color: "auto", fill: spec.fill },
              spacing: { after: 0 },
            }),
          );
          out.push(...blocksOf(node.content, ctx));
          break;
        }
        case "definition":
          out.push(
            new docx.Paragraph({
              children: [new docx.TextRun({ text: str(node.attrs?.term), bold: true })],
              spacing: { after: 60 },
            }),
          );
          out.push(...blocksOf(node.content, ctx));
          break;
        case "footnoteDef":
          note(FOOTNOTE_NOTE);
          footnotes.set(Math.round(Number(node.attrs?.id ?? 0)), textOf(node).replace(/\s+/g, " ").trim());
          break;
        case "image":
        case "pkmsImage":
          out.push(paragraph([imageRun(node)], ctx.indent ? { left: ctx.indent } : undefined));
          break;
        case "fileAttachment":
          out.push(paragraph([new docx.TextRun({ text: fileLabel(node) })], ctx.indent ? { left: ctx.indent } : undefined));
          break;
        case "text":
          out.push(paragraph(runsOf([node], base)));
          break;
        default:
          if (node.content) out.push(...blocksOf(node.content, ctx));
      }
    }
    return out;
  };

  const children: Block[] = [];
  if (opts.title) {
    children.push(new docx.Paragraph({ heading: docx.HeadingLevel.TITLE, children: [new docx.TextRun({ text: opts.title })] }));
  }
  children.push(...blocksOf(doc.content, { indent: 0, italics: false, bold: false }));
  if (footnotes.size > 0) {
    children.push(new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_4, children: [new docx.TextRun({ text: "Footnotes" })] }));
    for (const [id, body] of [...footnotes.entries()].sort((a, b) => a[0] - b[0])) {
      children.push(paragraph([new docx.TextRun({ text: `[${id}] ${body}` })]));
    }
  }
  if (children.length === 0) children.push(new docx.Paragraph({}));

  const document = new docx.Document({
    title: opts.title ?? "",
    sections: [{ children }],
  });
  const buffer = await docx.Packer.toBuffer(document);
  return { bytes: new Uint8Array(buffer), lossy: [...lossy] };
}
