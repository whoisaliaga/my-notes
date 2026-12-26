import { normalizeTag, normalizeTags } from "./text";

export interface ParsedSearchQuery {
  /** Free text left after removing `tag:` / `notebook:` tokens (trimmed, single spaces). */
  text: string;
  /** Unique tags (normalized, case-insensitive dedupe), in input order. */
  tags: string[];
  /** Raw notebook filter (id or title fragment); the first non-empty `notebook:` wins. */
  notebook?: string;
}

/** `tag:foo`, `tag:"multi word"`, `notebook:bar`, `notebook:"Other book"` (value may be empty). */
const TOKEN_RE = /(^|\s)(tag|notebook):("([^"]*)"|\S*)/gi;
const TOKEN_TEST_RE = /(^|\s)(tag|notebook):/i;

/** True when the raw query carries a `tag:` or `notebook:` token (even an incomplete one). */
export function hasSearchTokens(input: string): boolean {
  return TOKEN_TEST_RE.test(input);
}

export function parseSearchQuery(input: string): ParsedSearchQuery {
  const rawTags: string[] = [];
  let notebook: string | undefined;

  const text = input
    .replace(TOKEN_RE, (_match, lead: string, kind: string, raw: string, quoted: string | undefined) => {
      const value = quoted !== undefined ? quoted : raw.replace(/^"+|"+$/g, "");
      if (kind.toLowerCase() === "tag") {
        const tag = normalizeTag(value);
        if (tag) rawTags.push(tag);
      } else {
        const name = value.trim().replace(/\s+/g, " ");
        if (name && notebook === undefined) notebook = name;
      }
      return lead ? " " : "";
    })
    .replace(/\s+/g, " ")
    .trim();

  const parsed: ParsedSearchQuery = { text, tags: normalizeTags(rawTags) };
  if (notebook !== undefined) parsed.notebook = notebook;
  return parsed;
}
