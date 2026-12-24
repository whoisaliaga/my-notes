import { sortByOrder } from "./order";
import type { Item } from "./types";

export interface TreeNode {
  item: Item;
  children: TreeNode[];
}

export const PAGE_CANNOT_HAVE_CHILDREN = "A page cannot contain chapters or pages";

/** Direct children of (notebookId, parentId), sorted by fractional order, respecting filters already applied. */
export function childrenOf(items: Item[], notebookId: string, parentId: string | null): Item[] {
  return sortByOrder(
    items.filter((it) => it.notebookId === notebookId && (it.parentId ?? null) === parentId),
  );
}

export function buildTree(items: Item[], notebookId: string, parentId: string | null = null): TreeNode[] {
  return childrenOf(items, notebookId, parentId).map((item) => ({
    item,
    children: item.kind === "chapter" ? buildTree(items, notebookId, item.id) : [],
  }));
}

/** All descendant ids (excluding the root id itself). */
export function descendantIds(items: Item[], rootId: string): string[] {
  const out: string[] = [];
  const byParent = new Map<string | null, Item[]>();
  for (const it of items) {
    const arr = byParent.get(it.parentId) ?? [];
    arr.push(it);
    byParent.set(it.parentId, arr);
  }
  const stack = [rootId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const child of byParent.get(current) ?? []) {
      out.push(child.id);
      stack.push(child.id);
    }
  }
  return out;
}

export function subtreeIds(items: Item[], rootId: string): string[] {
  return [rootId, ...descendantIds(items, rootId)];
}

/** Validate a move/re-parent target before persistence. */
export function canMove(
  items: Item[],
  id: string,
  targetParentId: string | null,
): { ok: true } | { ok: false; reason: string } {
  const item = items.find((it) => it.id === id);
  if (!item) return { ok: false, reason: "Item not found" };
  if (targetParentId === id) return { ok: false, reason: "An item cannot be moved into itself" };
  if (targetParentId === null) return { ok: true };
  const parent = items.find((it) => it.id === targetParentId);
  if (!parent) return { ok: false, reason: "Target parent not found" };
  if (parent.notebookId !== item.notebookId) return { ok: false, reason: "Target is in another notebook" };
  if (parent.kind === "page") return { ok: false, reason: PAGE_CANNOT_HAVE_CHILDREN };
  if (descendantIds(items, id).includes(targetParentId)) {
    return { ok: false, reason: "An item cannot be moved into its own descendant" };
  }
  return { ok: true };
}

/** Ordered list of ids after removing `id` from its sibling list and inserting at `index`. */
export function reorderIds(siblingIds: string[], id: string, index: number): string[] {
  const without = siblingIds.filter((sid) => sid !== id);
  const clamped = Math.max(0, Math.min(index, without.length));
  return [...without.slice(0, clamped), id, ...without.slice(clamped)];
}

/** Path from root to item (chapter titles), for breadcrumbs. */
export function ancestorChain(items: Item[], id: string): Item[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const chain: Item[] = [];
  let current = byId.get(id);
  const guard = new Set<string>();
  while (current) {
    chain.unshift(current);
    if (current.parentId === null || guard.has(current.id)) break;
    guard.add(current.id);
    current = byId.get(current.parentId);
  }
  return chain;
}
