/**
 * Fractional ordering: items store a numeric `order`; inserting between neighbours
 * takes the midpoint so dragging never renumbers the whole sibling list.
 */

export const ORDER_GAP = 1;
export const MIN_ORDER_GAP = 1e-9;

export function sortByOrder<T extends { order: number; id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** Order value for inserting at `index` among `siblings` (already sorted or not). */
export function orderForIndex(siblings: { order: number }[], index: number): number {
  const sorted = [...siblings].sort((a, b) => a.order - b.order);
  const clamped = Math.max(0, Math.min(index, sorted.length));
  if (sorted.length === 0) return ORDER_GAP;

  const prev = clamped > 0 ? sorted[clamped - 1]?.order : undefined;
  const next = clamped < sorted.length ? sorted[clamped]?.order : undefined;

  if (prev === undefined && next !== undefined) return next - ORDER_GAP;
  if (next === undefined && prev !== undefined) return prev + ORDER_GAP;
  if (prev !== undefined && next !== undefined) {
    if (Math.abs(next - prev) < MIN_ORDER_GAP * 2) {
      return next + MIN_ORDER_GAP;
    }
    return (prev + next) / 2;
  }
  return ORDER_GAP;
}

/**
 * After a move, returns true when sibling gaps collapsed below the safety threshold,
 * signalling the caller to run a compaction pass (renumber 1..n).
 */
export function needsCompaction(siblings: { order: number }[]): boolean {
  const sorted = [...siblings].sort((a, b) => a.order - b.order);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev && cur && cur.order - prev.order < MIN_ORDER_GAP) return true;
  }
  return false;
}

/** Compact order values to 1..n preserving current order. */
export function compactOrders<T extends { id: string; order: number }>(siblings: T[]): { id: string; order: number }[] {
  return sortByOrder(siblings).map((item, index) => ({ id: item.id, order: index + 1 }));
}
