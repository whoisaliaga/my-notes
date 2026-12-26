import { z } from "zod";
import { PkmsError } from "./errors";
import { MAX_TITLE_LENGTH, normalizeTag, normalizeTags } from "./text";
import type { AssetKind, AssetSpec, DocNode, Logo } from "./types";

/* ------------------------------------------------------------------ */
/* Zod schemas                                                         */
/* ------------------------------------------------------------------ */

export const logoSchema: z.ZodType<Logo> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("image"), assetId: z.string().min(1) }),
  z.object({ type: z.literal("emoji"), value: z.string().min(1).max(16) }),
  z.object({ type: z.literal("icon"), name: z.string().min(1).max(64) }),
]);

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a hex value like #2563eb");

export const notebookInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(MAX_TITLE_LENGTH),
  description: z.string().max(2000).optional(),
  category: z.string().trim().max(100).nullable().optional(),
  color: hexColorSchema.optional(),
  coverAssetId: z.string().min(1).nullable().optional(),
  logo: logoSchema.optional(),
  tags: z.array(z.string()).max(50).optional(),
  favorite: z.boolean().optional(),
  order: z.number().finite().optional(),
  sync: z.unknown().optional(),
});

export const itemInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(MAX_TITLE_LENGTH).optional(),
  icon: z.string().max(32).nullable().optional(),
  tags: z.array(z.string()).max(50).optional(),
  favorite: z.boolean().optional(),
  archivedAt: z.number().nullable().optional(),
  notebookId: z.string().min(1).optional(),
  parentId: z.string().min(1).nullable().optional(),
  order: z.number().finite().optional(),
});

export const createItemSchema = z.object({
  notebookId: z.string().min(1),
  parentId: z.string().min(1).nullable().optional(),
  kind: z.enum(["chapter", "page"]),
  title: z.string().trim().min(1, "Title is required").max(MAX_TITLE_LENGTH),
  icon: z.string().max(32).nullable().optional(),
  tags: z.array(z.string()).max(50).optional(),
});

export const createNotebookSchema = notebookInputSchema.extend({
  title: z.string().trim().min(1, "Title is required").max(MAX_TITLE_LENGTH),
});

/** Allowed node types of the rich-text document (sanitization allow-list). */
export const ALLOWED_DOC_NODES = new Set([
  "doc",
  "paragraph",
  "text",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "hardBreak",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "callout",
  "toggleBlock",
  "toggleSummary",
  "toggleBody",
  "definition",
  "footnoteRef",
  "footnoteDef",
  "image",
  "pkmsImage",
  "fileAttachment",
  "mathInline",
  "mathBlock",
  "inlineMath",
  "blockMath",
  "mermaid",
  "wikiLink",
]);

export const ALLOWED_MARKS = new Set([
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
  "textStyle",
  "highlight",
]);

const docNodeSchema: z.ZodType<DocNode> = z.lazy(() =>
  z.object({
    type: z.string().optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    content: z.array(docNodeSchema).optional(),
    marks: z
      .array(z.object({ type: z.string(), attrs: z.record(z.string(), z.unknown()).optional() }))
      .optional(),
    text: z.string().optional(),
  }),
);

export const docSchema = z.object({
  type: z.literal("doc"),
  content: z.array(docNodeSchema).default([]),
});

/** Validate document shape and node/mark allow-list. Returns the doc or throws PkmsError('VALIDATION'). */
export function validateDoc(doc: unknown): DocNode {
  const parsed = docSchema.safeParse(doc);
  if (!parsed.success) {
    throw new PkmsError("VALIDATION", `Invalid document: ${parsed.error.issues[0]?.message ?? "bad shape"}`);
  }
  const walk = (node: DocNode): void => {
    if (node.type && !ALLOWED_DOC_NODES.has(node.type)) {
      throw new PkmsError("VALIDATION", `Unsupported block/node type: ${node.type}`);
    }
    for (const mark of node.marks ?? []) {
      if (!ALLOWED_MARKS.has(mark.type)) {
        throw new PkmsError("VALIDATION", `Unsupported mark: ${mark.type}`);
      }
      if (mark.type === "link") {
        const href = mark.attrs?.href;
        if (typeof href !== "string" || !isSafeUrl(href)) {
          throw new PkmsError("VALIDATION", "Link URL is not allowed");
        }
      }
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(parsed.data as DocNode);
  return parsed.data as DocNode;
}

export function isSafeUrl(href: string): boolean {
  const trimmed = href.trim();
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  try {
    const url = new URL(trimmed);
    return ["http:", "https:", "mailto:"].includes(url.protocol);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Asset validation                                                    */
/* ------------------------------------------------------------------ */

export const ASSET_SPECS: Record<AssetKind, AssetSpec> = {
  image: {
    kind: "image",
    mime: "image/*",
    extensions: ["png", "jpg", "jpeg", "webp", "gif"],
    maxBytes: 10 * 1024 * 1024,
  },
  pdf: { kind: "pdf", mime: "application/pdf", extensions: ["pdf"], maxBytes: 25 * 1024 * 1024 },
};

export class AssetValidationError extends PkmsError {
  constructor(message: string) {
    super("VALIDATION", message);
    this.name = "AssetValidationError";
  }
}

function startsWith(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  return sig.every((b, i) => bytes[offset + i] === b);
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  return [...text].every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
}

/** Sniff the real MIME type from magic bytes. Returns null when unknown/unsupported. */
export function sniffMime(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a")) return "image/gif";
  if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) return "image/webp";
  if (asciiAt(bytes, 0, "%PDF-")) return "application/pdf";
  return null;
}

export function kindOfMime(mime: string): AssetKind | null {
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return null;
}

export interface AssetCandidate {
  name: string;
  declaredMime: string;
  bytes: Uint8Array;
}

export interface ValidatedAsset {
  kind: AssetKind;
  mime: string;
  size: number;
  extension: string;
}

/**
 * Validate an uploaded/pasted/dropped file: size limit, allowed kind, magic bytes must be a
 * supported format and must agree with the declared MIME (when the declared type is specific).
 */
export function validateAsset(candidate: AssetCandidate): ValidatedAsset {
  const { name, declaredMime, bytes } = candidate;
  const size = bytes.byteLength;

  const sniffed = sniffMime(bytes);
  if (!sniffed) {
    throw new AssetValidationError(
      `Unsupported file type for "${name}": content is not a PNG, JPEG, WebP, GIF or PDF`,
    );
  }
  const declaredKind = kindOfMime(declaredMime || "");
  const sniffedKind = kindOfMime(sniffed);
  if (!sniffedKind) {
    throw new AssetValidationError(`Unsupported file type for "${name}"`);
  }
  if (declaredMime && declaredMime !== "application/octet-stream" && declaredKind && declaredKind !== sniffedKind) {
    throw new AssetValidationError(
      `File type mismatch for "${name}": declared ${declaredMime} but content is ${sniffed}`,
    );
  }
  if (declaredKind && declaredKind !== sniffedKind) {
    throw new AssetValidationError(`File type mismatch for "${name}": declared ${declaredMime} but content is ${sniffed}`);
  }
  const spec = ASSET_SPECS[sniffedKind];
  if (size > spec.maxBytes) {
    const mb = (spec.maxBytes / (1024 * 1024)).toFixed(0);
    throw new AssetValidationError(`"${name}" is too large (${(size / (1024 * 1024)).toFixed(1)} MB; maximum ${mb} MB)`);
  }
  if (size === 0) throw new AssetValidationError(`"${name}" is empty`);
  const ext = extensionForMime(sniffed);
  return { kind: sniffedKind, mime: sniffed, size, extension: ext };
}

export function extensionForMime(mime: string): string {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "application/pdf":
      return "pdf";
    default:
      return "bin";
  }
}

/** Path-segment / repo-path validation (no traversal, no absolute paths). */
export function isSafeRepoPath(path: string): boolean {
  if (!path) return false;
  if (path.startsWith("/") || path.startsWith("\\") || path.includes("..") || path.includes("\\")) return false;
  if (/[\u0000-\u001f]/.test(path)) return false;
  return /^[A-Za-z0-9._\-/]+$/.test(path);
}

export function assertValidTags(tags: string[]): string[] {
  if (tags.length > 50) throw new PkmsError("VALIDATION", "At most 50 tags per item");
  const normalized = normalizeTags(tags);
  if (normalized.some((t) => t.length > 64)) throw new PkmsError("VALIDATION", "Tag too long");
  return normalized;
}

export const normalizeTagChecked = normalizeTag;
