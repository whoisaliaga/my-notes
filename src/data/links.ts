import type { DocNode } from "@/domain/types";
import type { PkmsDatabase } from "./db";

/** One directed wiki link from a page to another page (stored in the `links` table, Dexie v2). */
export interface LinkRow {
  /** `${fromItemId}|${toItemId}|${kind}` */
  id: string;
  notebookId: string;
  fromItemId: string;
  toItemId: string;
  kind: "wiki";
  label: string;
  createdAt: number;
}

/**
 * Wiki link targets of a document, in document order, deduplicated by target id (first label wins).
 * Pure and synchronous so it can run inside a Dexie upgrade.
 */
export function extractLinksFromDoc(doc: DocNode): { toItemId: string; label: string }[] {
  const out: { toItemId: string; label: string }[] = [];
  const seen = new Set<string>();
  const walk = (node: DocNode): void => {
    if (node.type === "wikiLink") {
      const target = node.attrs?.targetItemId;
      if (typeof target === "string" && target.length > 0 && !seen.has(target)) {
        seen.add(target);
        const label = typeof node.attrs?.label === "string" ? node.attrs.label : "";
        out.push({ toItemId: target, label });
      }
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return out;
}

export function linkRowId(fromItemId: string, toItemId: string, kind: string = "wiki"): string {
  return `${fromItemId}|${toItemId}|${kind}`;
}

/**
 * Replace every outgoing link row of `item` with the links found in `doc`.
 * Call inside a transaction that includes the `links` table. Returns the number of rows written.
 */
export async function replaceLinkRows(
  db: PkmsDatabase,
  item: { id: string; notebookId: string },
  doc: DocNode,
  now: number = Date.now(),
): Promise<number> {
  await db.links.where("fromItemId").equals(item.id).delete();
  const rows: LinkRow[] = extractLinksFromDoc(doc).map((link) => ({
    id: linkRowId(item.id, link.toItemId, "wiki"),
    notebookId: item.notebookId,
    fromItemId: item.id,
    toItemId: link.toItemId,
    kind: "wiki",
    label: link.label,
    createdAt: now,
  }));
  if (rows.length > 0) await db.links.bulkPut(rows);
  return rows.length;
}

/** Delete every link row that starts or ends at one of `itemIds`. */
export async function removeLinkRows(db: PkmsDatabase, itemIds: string[]): Promise<void> {
  if (itemIds.length === 0) return;
  await db.links.where("fromItemId").anyOf(itemIds).delete();
  await db.links.where("toItemId").anyOf(itemIds).delete();
}

/** Links pointing at `itemId` (pages that link to it). */
export async function listBacklinks(db: PkmsDatabase, itemId: string): Promise<LinkRow[]> {
  return db.links.where("toItemId").equals(itemId).toArray();
}

/** Links leaving `itemId`. */
export async function listOutbound(db: PkmsDatabase, itemId: string): Promise<LinkRow[]> {
  return db.links.where("fromItemId").equals(itemId).toArray();
}
