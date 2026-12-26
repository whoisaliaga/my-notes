import { containsFolded, makeSnippet, normalizeForSearch, normalizeTag, tokenize } from "@/domain/text";
import type { SearchHit } from "@/domain/types";
import type { PkmsDatabase } from "./db";

/** Tokens indexed for an item: title, tags and body content. */
export function tokensForItem(title: string, tags: string[], plainText: string): Set<string> {
  const tokens = new Set<string>();
  for (const t of tokenize(title)) tokens.add(t);
  for (const tag of tags) {
    for (const t of tokenize(tag)) tokens.add(t);
    const whole = normalizeForSearch(tag.replace(/\s+/g, ""));
    if (whole.length >= 2) tokens.add(whole);
  }
  for (const t of tokenize(plainText)) tokens.add(t);
  return tokens;
}

export function searchRowId(token: string, itemId: string): string {
  return `${token}|${itemId}`;
}

/** Replace all index rows of an item (call inside a transaction that includes the `search` table). */
export async function replaceSearchRows(
  db: PkmsDatabase,
  itemId: string,
  notebookId: string,
  title: string,
  tags: string[],
  plainText: string,
): Promise<void> {
  await db.search.where("itemId").equals(itemId).delete();
  const tokens = tokensForItem(title, tags, plainText);
  if (tokens.size === 0) return;
  const rows = [...tokens].map((token) => ({
    id: searchRowId(token, itemId),
    token,
    itemId,
    notebookId,
  }));
  await db.search.bulkPut(rows);
}

export interface SearchOptions {
  notebookId?: string;
  /** Restrict to these notebook ids (combined with `notebookId` when both are set). */
  notebookIds?: string[];
  /** AND filter: every tag must equal one of the item's tags (case/diacritic-insensitive). */
  tags?: string[];
  limit?: number;
}

/** Folded form used for tag equality checks. */
function tagKey(tag: string): string {
  return normalizeForSearch(normalizeTag(tag));
}

/**
 * Global search across titles, tags and content using the precomputed token index,
 * with diacritic/case folding and prefix matching on tokens.
 *
 * Browse mode: an empty text query with `tags` or `notebookIds` lists the live items that
 * satisfy those filters (ordered by title). An empty query without filters returns nothing.
 */
export async function searchItems(
  db: PkmsDatabase,
  query: string,
  opts: SearchOptions = {},
): Promise<SearchHit[]> {
  const trimmed = query.trim();
  const tagKeys = [...new Set((opts.tags ?? []).map(tagKey).filter((k) => k.length > 0))];
  const browse = !trimmed && (tagKeys.length > 0 || opts.notebookIds !== undefined);
  if (!trimmed && !browse) return [];
  const tokens = tokenize(trimmed);
  const foldedQuery = normalizeForSearch(trimmed);
  const limit = opts.limit ?? 50;
  const inScope = (notebookId: string): boolean =>
    (!opts.notebookId || notebookId === opts.notebookId) &&
    (!opts.notebookIds || opts.notebookIds.includes(notebookId));
  const hasAllTags = (tags: string[]): boolean =>
    tagKeys.every((key) => tags.some((tag) => tagKey(tag) === key));

  // ---------- candidate retrieval ----------
  const candidateWeight = new Map<string, number>();
  let candidateIds: string[] = [];
  if (browse) {
    candidateIds = (await db.items.toArray())
      .filter((it) => it.trashedAt === null && inScope(it.notebookId))
      .map((it) => it.id);
  } else {
    for (const token of tokens) {
      const rows = (await db.search.where("token").startsWith(token).toArray()).filter((r) =>
        inScope(r.notebookId),
      );
      for (const row of rows) {
        const weight = row.token === token ? 2 : 1;
        candidateWeight.set(row.itemId, (candidateWeight.get(row.itemId) ?? 0) + weight);
      }
    }

    // Titles/tags may match the full phrase even when tokens are single characters; also scan
    // titles/tags cheaply if the query has no indexable tokens.
    candidateIds = [...candidateWeight.keys()];
    if (candidateIds.length === 0 && foldedQuery.length > 0) {
      const allItems = opts.notebookId
        ? await db.items.where("notebookId").equals(opts.notebookId).toArray()
        : await db.items.toArray();
      candidateIds = allItems
        .filter(
          (it) =>
            it.trashedAt === null &&
            inScope(it.notebookId) &&
            (containsFolded(it.title, foldedQuery) ||
              it.tags.some((tag) => containsFolded(tag, foldedQuery))),
        )
        .map((it) => it.id);
    }
  }
  if (candidateIds.length === 0) return [];

  const items = await db.items.bulkGet(candidateIds);
  const liveItems = items.filter(
    (it): it is NonNullable<typeof it> =>
      Boolean(it) && it!.trashedAt === null && inScope(it!.notebookId) && hasAllTags(it!.tags),
  );
  if (liveItems.length === 0) return [];

  const notebookRows = await db.notebooks.bulkGet([...new Set(liveItems.map((i) => i.notebookId))]);
  const trashedNotebooks = new Set(
    notebookRows.filter((n) => n && n.trashedAt !== null).map((n) => n!.id),
  );
  const eligible = liveItems.filter((it) => !trashedNotebooks.has(it.notebookId));

  // ---------- scoring ----------
  const hits: SearchHit[] = [];
  for (const item of eligible) {
    if (browse) {
      hits.push({
        itemId: item.id,
        notebookId: item.notebookId,
        title: item.title,
        parentId: item.parentId,
        snippet: tagKeys.length > 0 ? item.tags.join(", ") : "",
        matchedIn: tagKeys.length > 0 ? ["tag"] : [],
        score: 0,
      });
      continue;
    }
    const docRow = item.kind === "page" ? await db.docs.get(item.id) : undefined;
    const plainText = docRow?.plainText ?? "";
    const matchedIn: SearchHit["matchedIn"] = [];
    let score = candidateWeight.get(item.id) ?? 0;

    if (containsFolded(item.title, foldedQuery)) {
      score += 100;
      matchedIn.push("title");
    }
    if (item.tags.some((tag) => containsFolded(tag, foldedQuery))) {
      score += 50;
      matchedIn.push("tag");
    }
    if (plainText && containsFolded(plainText, foldedQuery)) {
      score += 30;
      matchedIn.push("content");
    }
    // Multi-token query: every token present in the index counts, even if not contiguous.
    if (matchedIn.length === 0 && tokens.length > 0) {
      if (tokens.every((t) => containsFolded(item.title, t))) matchedIn.push("title");
      else if (tokens.every((t) => containsFolded(plainText, t))) matchedIn.push("content");
      else continue;
    }
    if (matchedIn.length === 0) continue;

    hits.push({
      itemId: item.id,
      notebookId: item.notebookId,
      title: item.title,
      parentId: item.parentId,
      snippet:
        matchedIn.includes("content") && plainText
          ? makeSnippet(plainText, trimmed)
          : matchedIn.includes("tag")
            ? item.tags.join(", ")
            : "",
      matchedIn,
      score,
    });
  }

  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return hits.slice(0, limit);
}
