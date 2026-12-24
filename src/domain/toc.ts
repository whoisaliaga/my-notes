import type { DocNode } from "./types";

export interface HeadingEntry {
  /** Index among heading nodes in document order. */
  index: number;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

/** Collect headings H1–H6 in document order for the automatic table of contents. */
export function extractHeadings(doc: DocNode): HeadingEntry[] {
  const out: HeadingEntry[] = [];
  let i = 0;
  const walk = (node: DocNode): void => {
    if (node.type === "heading") {
      const level = Number(node.attrs?.level ?? 1);
      const safeLevel = (level >= 1 && level <= 6 ? level : 1) as HeadingEntry["level"];
      const text = textOf(node).trim();
      out.push({ index: i++, level: safeLevel, text: text || "Untitled section" });
      return;
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return out;
}

function textOf(node: DocNode): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(textOf).join("");
}
