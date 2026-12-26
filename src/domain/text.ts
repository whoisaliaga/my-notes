import type { DocNode } from "./types";

export const MAX_TAG_LENGTH = 64;
export const MAX_TITLE_LENGTH = 200;

export function foldDiacritics(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function normalizeForSearch(input: string): string {
  return foldDiacritics(input).toLowerCase();
}

/** Tags: trimmed, diacritics preserved, dedup case-insensitively; empty entries dropped. */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_TAG_LENGTH);
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = normalizeTag(raw);
    if (!tag) continue;
    const key = normalizeForSearch(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export function slugify(input: string, fallback = "untitled"): string {
  const folded = foldDiacritics(input).toLowerCase();
  const slug = folded
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug.length > 0 ? slug : fallback;
}

/** 2-digit zero-padded chapter prefix for repository paths. */
export function chapterPrefix(index: number): string {
  return String(Math.max(1, index + 1)).padStart(2, "0");
}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeForSearch(text).split(/[^a-z0-9\u4e00-\u9fff]+/)) {
    if (raw.length >= 2) out.push(raw);
  }
  return out;
}

/** Deterministic plain-text extraction used for search, word count and snippets. */
export function plainTextFromDoc(doc: DocNode): string {
  const chunks: string[] = [];
  const walk = (node: DocNode): void => {
    if (node.type === "text") {
      if (node.text) chunks.push(node.text);
      return;
    }
    if (node.type === "wikiLink") {
      const label = typeof node.attrs?.label === "string" ? node.attrs.label : "";
      if (label) chunks.push(label);
      return;
    }
    const isBlock = [
      "paragraph",
      "heading",
      "blockquote",
      "codeBlock",
      "listItem",
      "taskItem",
      "tableRow",
      "tableCell",
      "tableHeader",
      "callout",
      "toggleBlock",
      "toggleSummary",
      "toggleBody",
      "definition",
      "footnoteDef",
      "mathBlock",
      "blockMath",
      "mermaid",
      "horizontalRule",
      "image",
      "pkmsImage",
      "fileAttachment",
    ].includes(node.type ?? "");
    if (isBlock && chunks.length > 0) chunks.push("\n");
    if (node.type === "hardBreak") chunks.push("\n");
    if (node.type === "image" || node.type === "pkmsImage") {
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      if (alt) chunks.push(alt);
    }
    if (node.type === "fileAttachment") {
      const name = typeof node.attrs?.name === "string" ? node.attrs.name : "";
      if (name) chunks.push(name);
    }
    if (node.type === "taskItem" && node.attrs?.checked) chunks.push("[x] ");
    for (const child of node.content ?? []) walk(child);
    if (isBlock) chunks.push("\n");
  };
  walk(doc);
  return chunks
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function countWords(plainText: string): number {
  const matches = plainText.match(/[\p{L}\p{N}]+/gu);
  return matches ? matches.length : 0;
}

/** Case/diacritic-insensitive snippet around the first match of `query`. */
export function makeSnippet(plainText: string, query: string, radius = 70): string {
  const folded = normalizeForSearch(plainText);
  const needle = normalizeForSearch(query.trim());
  if (!needle) return plainText.slice(0, radius * 2).trim();
  const idx = folded.indexOf(needle);
  if (idx < 0) return plainText.slice(0, radius * 2).trim();
  const start = Math.max(0, idx - radius);
  const end = Math.min(plainText.length, idx + needle.length + radius);
  return `${start > 0 ? "…" : ""}${plainText.slice(start, end).trim()}${end < plainText.length ? "…" : ""}`;
}

export function containsFolded(haystack: string, needle: string): boolean {
  return normalizeForSearch(haystack).includes(normalizeForSearch(needle.trim()));
}
