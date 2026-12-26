import Dexie from "dexie";
import type { z } from "zod";
import { PkmsError } from "@/domain/errors";
import { contentHashOf } from "@/domain/hash";
import { newId } from "@/domain/id";
import { compactOrders, needsCompaction, orderForIndex, sortByOrder } from "@/domain/order";
import { assetRepoPath, buildNotebookFiles } from "@/domain/layout";
import { renderMarkdown } from "@/domain/markdown";
import { containsFolded, countWords, normalizeForSearch, normalizeTags, plainTextFromDoc } from "@/domain/text";
import { hasSearchTokens, parseSearchQuery } from "@/domain/searchQuery";
import { canMove, descendantIds, subtreeIds } from "@/domain/tree";
import type {
  CreateItemInput,
  DocNode,
  Item,
  ItemInput,
  Notebook,
  NotebookInput,
  NotebookSyncLink,
  OutboxEntry,
  OutboxOpType,
  PageDocRecord,
  Settings,
  Template,
} from "@/domain/types";
import { DEFAULT_SETTINGS } from "@/domain/types";
import {
  createItemSchema,
  createNotebookSchema,
  itemInputSchema,
  notebookInputSchema,
  validateDoc,
} from "@/domain/validation";
import type { PkmsDatabase } from "./db";
import { getDb } from "./db";
import { replaceSearchRows, searchItems, type SearchOptions } from "./searchIndex";
import {
  listBacklinks as listBacklinkRows,
  listOutbound as listOutboundRows,
  removeLinkRows,
  replaceLinkRows,
  type LinkRow,
} from "./links";
import type { SearchHit } from "@/domain/types";

export const EMPTY_DOC: DocNode = { type: "doc", content: [{ type: "paragraph" }] };
export const DEFAULT_COLOR = "#2563eb";

function parseWith<S extends z.ZodTypeAny>(schema: S, value: unknown, label: string): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path?.length ? ` (${first.path.join(".")})` : "";
    throw new PkmsError("VALIDATION", `${label}${where}: ${first?.message ?? "invalid input"}`);
  }
  return parsed.data as z.infer<S>;
}

/**
 * A repo link that changes (owner, repo, branch or path), is newly set, or is removed must be
 * confirmed again before a public publish: the confirmation belongs to the notebook+repo pair.
 */
function relinkedSync(previous: NotebookSyncLink | null, next: NotebookSyncLink | null): NotebookSyncLink | null {
  if (!next) return null;
  const same =
    previous !== null &&
    previous.owner === next.owner &&
    previous.repo === next.repo &&
    previous.branch === next.branch &&
    previous.path === next.path;
  return same ? next : { ...next, publicPublishConfirmed: false };
}

export class PkmsRepository {
  constructor(private readonly db: PkmsDatabase = getDb()) {}

  get database(): PkmsDatabase {
    return this.db;
  }

  /* ------------------------------------------------------------------ */
  /* Outbox helpers                                                      */
  /* ------------------------------------------------------------------ */

  private async appendOutbox(
    op: OutboxOpType,
    notebookId: string,
    itemId: string | null,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    const entry: OutboxEntry = {
      op,
      notebookId,
      itemId,
      payload,
      createdAt: Date.now(),
      attempts: 0,
    };
    await this.db.outbox.add(entry);
  }

  /* ------------------------------------------------------------------ */
  /* Notebooks                                                           */
  /* ------------------------------------------------------------------ */

  async listNotebooks(
    opts: { includeArchived?: boolean; includeTrashed?: boolean } = {},
  ): Promise<Notebook[]> {
    let rows = await this.db.notebooks.toArray();
    if (!opts.includeTrashed) rows = rows.filter((n) => n.trashedAt === null);
    if (!opts.includeArchived) rows = rows.filter((n) => n.archivedAt === null);
    return rows.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }

  async getNotebook(id: string): Promise<Notebook> {
    const nb = await this.db.notebooks.get(id);
    if (!nb) throw new PkmsError("NOT_FOUND", "Notebook not found");
    return nb;
  }

  async createNotebook(input: NotebookInput): Promise<Notebook> {
    const data = parseWith(createNotebookSchema, input, "Notebook");
    const now = Date.now();
    return this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      const all = await this.db.notebooks.toArray();
      const maxOrder = all.reduce((m, n) => Math.max(m, n.order), 0);
      const notebook: Notebook = {
        id: newId(),
        title: data.title,
        description: data.description ?? "",
        category: data.category ?? null,
        color: data.color ?? DEFAULT_COLOR,
        coverAssetId: data.coverAssetId ?? null,
        logo: data.logo ?? { type: "icon", name: "book-open" },
        tags: normalizeTags(data.tags ?? []),
        favorite: data.favorite ?? false,
        archivedAt: null,
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
        order: data.order ?? maxOrder + 1,
        sync: null,
      };
      await this.db.notebooks.put(notebook);
      await this.appendOutbox("notebook.update", notebook.id, null, { created: true });
      return notebook;
    });
  }

  async updateNotebook(id: string, patch: Partial<NotebookInput>): Promise<Notebook> {
    const clean = parseWith(notebookInputSchema.partial(), patch, "Notebook");
    return this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      const existing = await this.db.notebooks.get(id);
      if (!existing) throw new PkmsError("NOT_FOUND", "Notebook not found");
      const updated: Notebook = {
        ...existing,
        ...("title" in clean && clean.title !== undefined ? { title: clean.title } : {}),
        ...("description" in clean && clean.description !== undefined ? { description: clean.description } : {}),
        ...("category" in clean ? { category: clean.category ?? null } : {}),
        ...("color" in clean && clean.color !== undefined ? { color: clean.color } : {}),
        ...("coverAssetId" in clean ? { coverAssetId: clean.coverAssetId ?? null } : {}),
        ...("logo" in clean && clean.logo !== undefined ? { logo: clean.logo } : {}),
        ...("tags" in clean && clean.tags !== undefined ? { tags: normalizeTags(clean.tags) } : {}),
        ...("favorite" in clean && clean.favorite !== undefined ? { favorite: clean.favorite } : {}),
        ...("order" in clean && clean.order !== undefined ? { order: clean.order } : {}),
        ...("sync" in clean && clean.sync !== undefined
          ? { sync: relinkedSync(existing.sync, clean.sync as NotebookSyncLink | null) }
          : {}),
        updatedAt: Date.now(),
      };
      await this.db.notebooks.put(updated);
      await this.appendOutbox("notebook.update", id, null, {});
      return updated;
    });
  }

  async setNotebookSync(id: string, link: NotebookSyncLink | null): Promise<Notebook> {
    return this.updateNotebook(id, { sync: link as unknown as NotebookInput["sync"] });
  }

  async setNotebookArchived(id: string, archived: boolean): Promise<Notebook> {
    return this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      const nb = await this.db.notebooks.get(id);
      if (!nb) throw new PkmsError("NOT_FOUND", "Notebook not found");
      const updated: Notebook = { ...nb, archivedAt: archived ? Date.now() : null, updatedAt: Date.now() };
      await this.db.notebooks.put(updated);
      await this.appendOutbox("notebook.update", id, null, {});
      return updated;
    });
  }

  async trashNotebook(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      const nb = await this.db.notebooks.get(id);
      if (!nb) throw new PkmsError("NOT_FOUND", "Notebook not found");
      await this.db.notebooks.put({ ...nb, trashedAt: Date.now(), updatedAt: Date.now() });
      await this.appendOutbox("notebook.trash", id, null, {});
    });
  }

  async restoreNotebook(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      const nb = await this.db.notebooks.get(id);
      if (!nb) throw new PkmsError("NOT_FOUND", "Notebook not found");
      await this.db.notebooks.put({ ...nb, trashedAt: null, updatedAt: Date.now() });
      await this.appendOutbox("notebook.update", id, null, {});
    });
  }

  async purgeNotebook(id: string): Promise<void> {
    await this.db.transaction(
      "rw",
      [this.db.notebooks, this.db.items, this.db.docs, this.db.search, this.db.assets, this.db.outbox, this.db.conflicts, this.db.syncState, this.db.links],
      async () => {
        const nb = await this.db.notebooks.get(id);
        if (!nb) throw new PkmsError("NOT_FOUND", "Notebook not found");
        const items = await this.db.items.where("notebookId").equals(id).toArray();
        const ids = items.map((i) => i.id);
        await this.db.docs.bulkDelete(ids);
        await this.db.search.where("notebookId").equals(id).delete();
        await removeLinkRows(this.db, ids);
        await this.db.links.where("notebookId").equals(id).delete();
        await this.db.items.bulkDelete(ids);
        await this.db.assets.where("notebookId").equals(id).delete();
        await this.db.outbox.where("notebookId").equals(id).delete();
        await this.db.conflicts.where("notebookId").equals(id).delete();
        await this.db.syncState.delete(id);
        await this.db.notebooks.delete(id);
      },
    );
  }

  async duplicateNotebook(id: string): Promise<Notebook> {
    return this.db.transaction(
      "rw",
      [this.db.notebooks, this.db.items, this.db.docs, this.db.search, this.db.assets, this.db.outbox, this.db.links],
      async () => {
        const source = await this.db.notebooks.get(id);
        if (!source) throw new PkmsError("NOT_FOUND", "Notebook not found");
        const all = await this.db.notebooks.toArray();
        const now = Date.now();
        const copy: Notebook = {
          ...source,
          id: newId(),
          title: `${source.title} (copy)`,
          favorite: false,
          archivedAt: null,
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: all.reduce((m, n) => Math.max(m, n.order), 0) + 1,
          sync: null,
        };
        await this.db.notebooks.put(copy);

        const items = await this.db.items.where("notebookId").equals(id).toArray();
        const idMap = new Map(items.map((it) => [it.id, newId()]));
        const assetMap = new Map<string, string>();

        // Assets are duplicated per notebook so purging the copy never touches the original.
        const assets = await this.db.assets.where("notebookId").equals(id).toArray();
        for (const asset of assets) {
          const newAssetId = newId();
          assetMap.set(asset.id, newAssetId);
          await this.db.assets.put({ ...asset, id: newAssetId, notebookId: copy.id, createdAt: now });
        }

        for (const it of sortByOrder(items)) {
          const newItemId = idMap.get(it.id) as string;
          const newItem: Item = {
            ...it,
            id: newItemId,
            notebookId: copy.id,
            parentId: it.parentId ? (idMap.get(it.parentId) ?? null) : null,
            trashedFrom: null,
            trashedAt: null,
            createdAt: now,
            updatedAt: now,
          };
          await this.db.items.put(newItem);
          if (it.kind === "page") {
            const docRow = await this.db.docs.get(it.id);
            if (docRow) {
              const remapped = remapWikiTargets(remapAssetIds(docRow.doc, assetMap), idMap);
              const plainText = plainTextFromDoc(remapped);
              const record: PageDocRecord = {
                itemId: newItemId,
                doc: remapped,
                plainText,
                wordCount: countWords(plainText),
                contentHash: await Dexie.waitFor(contentHashOf(remapped)),
                revision: 1,
                updatedAt: now,
              };
              await this.db.docs.put(record);
              await replaceSearchRows(this.db, newItemId, copy.id, newItem.title, newItem.tags, plainText);
              await replaceLinkRows(this.db, newItem, remapped);
            }
          }
        }
        await this.appendOutbox("notebook.update", copy.id, null, { created: true });
        return copy;
      },
    );
  }

  async reorderNotebooks(orderedIds: string[]): Promise<void> {
    await this.db.transaction("rw", [this.db.notebooks, this.db.outbox], async () => {
      for (let i = 0; i < orderedIds.length; i++) {
        const id = orderedIds[i];
        if (!id) continue;
        const nb = await this.db.notebooks.get(id);
        if (!nb) continue;
        await this.db.notebooks.put({ ...nb, order: i + 1, updatedAt: Date.now() });
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Items                                                               */
  /* ------------------------------------------------------------------ */

  async listItems(
    notebookId: string,
    opts: { includeArchived?: boolean; includeTrashed?: boolean; includeDescendantsInTrash?: boolean } = {},
  ): Promise<Item[]> {
    let rows = await this.db.items.where("notebookId").equals(notebookId).toArray();
    if (!opts.includeTrashed) rows = rows.filter((i) => i.trashedAt === null);
    if (!opts.includeArchived) rows = rows.filter((i) => i.archivedAt === null);
    return sortByOrder(rows);
  }

  async getItem(id: string): Promise<Item> {
    const item = await this.db.items.get(id);
    if (!item) throw new PkmsError("NOT_FOUND", "Item not found");
    return item;
  }

  async createItem(input: CreateItemInput): Promise<Item> {
    const data = parseWith(createItemSchema, input, "Item");
    return this.db.transaction("rw", [this.db.items, this.db.docs, this.db.search, this.db.outbox, this.db.notebooks], async () => {
      const notebook = await this.db.notebooks.get(data.notebookId);
      if (!notebook) throw new PkmsError("NOT_FOUND", "Notebook not found");
      const parentId = data.parentId ?? null;
      if (parentId !== null) {
        const parent = await this.db.items.get(parentId);
        if (!parent) throw new PkmsError("NOT_FOUND", "Parent item not found");
        if (parent.notebookId !== data.notebookId) {
          throw new PkmsError("VALIDATION", "Parent belongs to another notebook");
        }
        if (parent.kind !== "chapter") {
          throw new PkmsError("FORBIDDEN_OPERATION", "A page cannot contain chapters or pages");
        }
      }
      const siblings = await this.db.items
        .where("notebookId")
        .equals(data.notebookId)
        .toArray()
        .then((rows) =>
          rows.filter((r) => (r.parentId ?? null) === parentId && r.trashedAt === null),
        );
      const now = Date.now();
      const item: Item = {
        id: newId(),
        notebookId: data.notebookId,
        parentId,
        kind: data.kind,
        title: data.title,
        icon: data.icon ?? null,
        tags: normalizeTags(data.tags ?? []),
        favorite: false,
        archivedAt: null,
        trashedAt: null,
        trashedFrom: null,
        createdAt: now,
        updatedAt: now,
        order: orderForIndex(siblings, siblings.length),
      };
      await this.db.items.put(item);

      if (item.kind === "page") {
        const plainText = plainTextFromDoc(EMPTY_DOC);
        await this.db.docs.put({
          itemId: item.id,
          doc: EMPTY_DOC,
          plainText,
          wordCount: countWords(plainText),
          contentHash: await Dexie.waitFor(contentHashOf(EMPTY_DOC)),
          revision: 1,
          updatedAt: now,
        });
        await replaceSearchRows(this.db, item.id, item.notebookId, item.title, item.tags, plainText);
      }
      await this.db.notebooks.put({ ...notebook, updatedAt: now });
      await this.appendOutbox("item.create", item.notebookId, item.id, { kind: item.kind });
      return item;
    });
  }

  async updateItem(id: string, patch: ItemInput): Promise<Item> {
    const clean = parseWith(itemInputSchema, patch, "Item");
    return this.db.transaction("rw", [this.db.items, this.db.docs, this.db.search, this.db.outbox], async () => {
      const existing = await this.db.items.get(id);
      if (!existing) throw new PkmsError("NOT_FOUND", "Item not found");
      const tags = "tags" in clean && clean.tags !== undefined ? normalizeTags(clean.tags) : existing.tags;
      const updated: Item = {
        ...existing,
        ...("title" in clean && clean.title !== undefined ? { title: clean.title } : {}),
        ...("icon" in clean ? { icon: clean.icon ?? null } : {}),
        ...("tags" in clean ? { tags } : {}),
        ...("favorite" in clean && clean.favorite !== undefined ? { favorite: clean.favorite } : {}),
        ...("archivedAt" in clean ? { archivedAt: clean.archivedAt ?? null } : {}),
        updatedAt: Date.now(),
      };
      await this.db.items.put(updated);
      if (existing.kind === "page") {
        const docRow = await this.db.docs.get(id);
        await replaceSearchRows(this.db, id, updated.notebookId, updated.title, updated.tags, docRow?.plainText ?? "");
      }
      await this.appendOutbox("item.update", updated.notebookId, id, {});
      return updated;
    });
  }

  async setFavorite(id: string, favorite: boolean): Promise<Item> {
    return this.updateItem(id, { favorite });
  }

  async archiveItem(id: string, archived: boolean): Promise<Item> {
    return this.updateItem(id, { archivedAt: archived ? Date.now() : null });
  }

  /**
   * Move (re-parent) and/or reorder an item to `index` among the target parent's children
   * (after removing the item itself). Supports moving across notebooks with all descendants.
   */
  async moveItem(
    id: string,
    target: { notebookId?: string; parentId: string | null; index: number },
  ): Promise<Item> {
    return this.db.transaction("rw", [this.db.items, this.db.docs, this.db.search, this.db.outbox, this.db.notebooks, this.db.links], async () => {
      const item = await this.db.items.get(id);
      if (!item) throw new PkmsError("NOT_FOUND", "Item not found");
      const targetNotebook = target.notebookId ?? item.notebookId;
      const notebook = await this.db.notebooks.get(targetNotebook);
      if (!notebook) throw new PkmsError("NOT_FOUND", "Target notebook not found");

      // Cycle/type validation against the source notebook (within a notebook) or global parent check.
      const sourceItems = await this.db.items.where("notebookId").equals(item.notebookId).toArray();
      if (targetNotebook === item.notebookId) {
        const check = canMove(sourceItems, id, target.parentId);
        if (!check.ok) throw new PkmsError("FORBIDDEN_OPERATION", check.reason);
      } else {
        if (target.parentId === id) throw new PkmsError("FORBIDDEN_OPERATION", "An item cannot be moved into itself");
        const parent = target.parentId ? await this.db.items.get(target.parentId) : null;
        if (target.parentId !== null) {
          if (!parent) throw new PkmsError("NOT_FOUND", "Target parent not found");
          if (parent.notebookId !== targetNotebook) {
            throw new PkmsError("VALIDATION", "Target parent belongs to another notebook");
          }
          if (parent.kind !== "chapter") throw new PkmsError("FORBIDDEN_OPERATION", "A page cannot contain chapters or pages");
        }
      }

      const targetSiblings = await this.db.items
        .where("notebookId")
        .equals(targetNotebook)
        .toArray()
        .then((rows) =>
          rows
            .filter((r) => (r.parentId ?? null) === target.parentId && r.trashedAt === null && r.id !== id)
            .sort((a, b) => a.order - b.order),
        );
      const order = orderForIndex(targetSiblings, target.index);
      const now = Date.now();
      const updated: Item = {
        ...item,
        notebookId: targetNotebook,
        parentId: target.parentId,
        order,
        updatedAt: now,
      };
      await this.db.items.put(updated);

      // Cross-notebook move: descendants follow and their search rows are re-notebooked.
      if (targetNotebook !== item.notebookId) {
        const descendants = descendantIds(sourceItems, id);
        await this.db.links.where("fromItemId").anyOf([id, ...descendants]).modify({ notebookId: targetNotebook });
        for (const did of descendants) {
          const child = await this.db.items.get(did);
          if (!child) continue;
          await this.db.items.put({ ...child, notebookId: targetNotebook, updatedAt: now });
          if (child.kind === "page") {
            const docRow = await this.db.docs.get(did);
            await replaceSearchRows(this.db, did, targetNotebook, child.title, child.tags, docRow?.plainText ?? "");
          }
        }
      }

      // Compact sibling orders when the fractional gap collapsed.
      const siblingsAfter = await this.db.items
        .where("notebookId")
        .equals(targetNotebook)
        .toArray()
        .then((rows) => rows.filter((r) => (r.parentId ?? null) === target.parentId && r.trashedAt === null));
      if (needsCompaction(siblingsAfter)) {
        for (const { id: sid, order: newOrder } of compactOrders(siblingsAfter)) {
          const sib = await this.db.items.get(sid);
          if (sib) await this.db.items.put({ ...sib, order: newOrder });
        }
      }

      await this.appendOutbox("item.move", targetNotebook, id, { parentId: target.parentId, order });
      return updated;
    });
  }

  async reorderItem(id: string, target: { parentId: string | null; index: number }): Promise<Item> {
    const item = await this.getItem(id);
    return this.moveItem(id, { notebookId: item.notebookId, parentId: target.parentId, index: target.index });
  }

  async duplicateItem(id: string): Promise<Item> {
    return this.db.transaction(
      "rw",
      [this.db.items, this.db.docs, this.db.search, this.db.outbox, this.db.links],
      async () => {
        const root = await this.db.items.get(id);
        if (!root) throw new PkmsError("NOT_FOUND", "Item not found");
        const all = await this.db.items.where("notebookId").equals(root.notebookId).toArray();
        const subtree = subtreeIds(all, root.id);
        const idMap = new Map(subtree.map((oldId) => [oldId, newId()]));
        const now = Date.now();

        const siblings = all.filter(
          (it) => (it.parentId ?? null) === root.parentId && it.trashedAt === null,
        );
        const rootOrder = orderForIndex(siblings, siblings.length);

        for (const oldId of subtree) {
          const src = all.find((it) => it.id === oldId);
          if (!src) continue;
          const isRoot = oldId === root.id;
          const newItem: Item = {
            ...src,
            id: idMap.get(oldId) as string,
            parentId: isRoot ? root.parentId : (idMap.get(src.parentId ?? "") ?? root.parentId),
            title: isRoot ? `${src.title} (copy)` : src.title,
            order: isRoot ? rootOrder : src.order,
            favorite: false,
            trashedAt: null,
            trashedFrom: null,
            createdAt: now,
            updatedAt: now,
          };
          await this.db.items.put(newItem);
          if (src.kind === "page") {
            const docRow = await this.db.docs.get(src.id);
            if (docRow) {
              const remapped = remapWikiTargets(docRow.doc, idMap);
              await this.db.docs.put({
                itemId: newItem.id,
                doc: remapped,
                plainText: docRow.plainText,
                wordCount: docRow.wordCount,
                contentHash: await Dexie.waitFor(contentHashOf(remapped)),
                revision: 1,
                updatedAt: now,
              });
              await replaceSearchRows(this.db, newItem.id, newItem.notebookId, newItem.title, newItem.tags, docRow.plainText);
              await replaceLinkRows(this.db, newItem, remapped);
            }
          }
        }
        await this.appendOutbox("item.create", root.notebookId, idMap.get(root.id) as string, { kind: root.kind });
        return this.getItem(idMap.get(root.id) as string);
      },
    );
  }

  /** Soft-delete an item and its whole subtree. The root remembers where to be restored. */
  async trashItem(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.items, this.db.outbox], async () => {
      const root = await this.db.items.get(id);
      if (!root) throw new PkmsError("NOT_FOUND", "Item not found");
      const all = await this.db.items.where("notebookId").equals(root.notebookId).toArray();
      const ids = subtreeIds(all, id);
      const now = Date.now();
      for (const sid of ids) {
        const it = all.find((x) => x.id === sid);
        if (!it) continue;
        await this.db.items.put({
          ...it,
          trashedAt: now,
          updatedAt: now,
          trashedFrom: sid === id ? { parentId: root.parentId, order: root.order } : it.trashedFrom,
        });
      }
      await this.appendOutbox("item.trash", root.notebookId, id, {});
    });
  }

  async restoreItem(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.items, this.db.outbox], async () => {
      const root = await this.db.items.get(id);
      if (!root) throw new PkmsError("NOT_FOUND", "Item not found");
      const all = await this.db.items.where("notebookId").equals(root.notebookId).toArray();
      const ids = subtreeIds(all, id);
      const now = Date.now();

      let restoreParent = root.trashedFrom?.parentId ?? null;
      let restoreOrder = root.trashedFrom?.order ?? root.order;
      if (restoreParent !== null) {
        const parent = all.find((x) => x.id === restoreParent);
        if (!parent || parent.trashedAt !== null) {
          restoreParent = null;
          restoreOrder = orderForIndex(
            all.filter((x) => (x.parentId ?? null) === null && x.trashedAt === null),
            0,
          );
        }
      }

      for (const sid of ids) {
        const it = all.find((x) => x.id === sid);
        if (!it) continue;
        await this.db.items.put({
          ...it,
          trashedAt: null,
          trashedFrom: null,
          updatedAt: now,
          ...(sid === id ? { parentId: restoreParent, order: restoreOrder } : {}),
        });
      }
      await this.appendOutbox("item.update", root.notebookId, id, { restored: true });
    });
  }

  async purgeItem(id: string): Promise<void> {
    await this.db.transaction("rw", [this.db.items, this.db.docs, this.db.search, this.db.outbox, this.db.conflicts, this.db.links], async () => {
      const root = await this.db.items.get(id);
      if (!root) throw new PkmsError("NOT_FOUND", "Item not found");
      const all = await this.db.items.where("notebookId").equals(root.notebookId).toArray();
      const ids = subtreeIds(all, id);
      await this.db.docs.bulkDelete(ids);
      await this.db.search.where("itemId").anyOf(ids).delete();
      await this.db.items.bulkDelete(ids);
      await this.db.conflicts.where("itemId").anyOf(ids).delete();
      await removeLinkRows(this.db, ids);
      const outboxRows = await this.db.outbox.where("notebookId").equals(root.notebookId).toArray();
      const toDelete = outboxRows.filter((e) => e.itemId !== null && ids.includes(e.itemId)).map((e) => e.seq);
      await this.db.outbox.bulkDelete(toDelete.filter((s): s is number => typeof s === "number"));
      await this.appendOutbox("item.purge", root.notebookId, id, { ids });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Page documents                                                      */
  /* ------------------------------------------------------------------ */

  async getDoc(itemId: string): Promise<PageDocRecord | null> {
    return (await this.db.docs.get(itemId)) ?? null;
  }

  /** Save a page document: validates, hashes, bumps revision, reindexes and queues a sync op. */
  async saveDoc(itemId: string, doc: DocNode, opts: { touchRevision?: boolean } = {}): Promise<PageDocRecord> {
    const validDoc = validateDoc(doc);
    const plainText = plainTextFromDoc(validDoc);
    const contentHash = await contentHashOf(validDoc);
    return this.db.transaction("rw", [this.db.items, this.db.docs, this.db.search, this.db.outbox, this.db.links], async () => {
      const item = await this.db.items.get(itemId);
      if (!item) throw new PkmsError("NOT_FOUND", "Page not found");
      if (item.kind !== "page") throw new PkmsError("FORBIDDEN_OPERATION", "Only pages store documents");
      if (item.trashedAt !== null) throw new PkmsError("FORBIDDEN_OPERATION", "Cannot edit a trashed page");
      const lastRevision = await this.db.docs
        .where("itemId")
        .equals(itemId)
        .toArray()
        .then((rows) => rows[0]?.revision ?? 0);
      const now = Date.now();
      const record: PageDocRecord = {
        itemId,
        doc: validDoc,
        plainText,
        wordCount: countWords(plainText),
        contentHash,
        revision: opts.touchRevision === false ? Math.max(1, lastRevision) : lastRevision + 1,
        updatedAt: now,
      };
      await this.db.docs.put(record);
      await replaceSearchRows(this.db, itemId, item.notebookId, item.title, item.tags, plainText);
      await replaceLinkRows(this.db, item, validDoc, now);
      await this.appendOutbox("doc.update", item.notebookId, itemId, { contentHash, revision: record.revision });
      return record;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Wiki links (links index, docs/plan-options-1-4.md §2.2)            */
  /* ------------------------------------------------------------------ */

  /** Pages linking to `itemId`; links from trashed pages are hidden. */
  async listBacklinks(itemId: string): Promise<LinkRow[]> {
    const rows = await listBacklinkRows(this.db, itemId);
    const sources = await this.db.items.bulkGet(rows.map((r) => r.fromItemId));
    const live = new Set(sources.flatMap((s) => (s && s.trashedAt === null ? [s.id] : [])));
    return rows.filter((r) => live.has(r.fromItemId));
  }

  /** Links leaving `itemId`. */
  async listOutbound(itemId: string): Promise<LinkRow[]> {
    return listOutboundRows(this.db, itemId);
  }

  /** Live pages (not trashed, notebook not trashed) usable as wiki link targets, sorted by title. */
  async listWikiTargets(
    opts: { notebookId?: string } = {},
  ): Promise<{ itemId: string; title: string; notebookId: string; parentId: string | null }[]> {
    const trashedNotebooks = new Set(
      (await this.db.notebooks.toArray()).filter((n) => n.trashedAt !== null).map((n) => n.id),
    );
    const pages = await this.db.items.where("kind").equals("page").toArray();
    return pages
      .filter(
        (it) =>
          it.trashedAt === null &&
          !trashedNotebooks.has(it.notebookId) &&
          (!opts.notebookId || it.notebookId === opts.notebookId),
      )
      .map((it) => ({ itemId: it.id, title: it.title, notebookId: it.notebookId, parentId: it.parentId }))
      .sort((a, b) => a.title.localeCompare(b.title) || a.itemId.localeCompare(b.itemId));
  }

  /**
   * Resolve `[[title]]` to a page. Matching is case- and diacritic-insensitive on the whole title
   * (no fuzzy fallback, so a link never silently rebinds to a different page). Pages in
   * `notebookId` win over identical titles elsewhere.
   */
  async resolveWikiTargetByTitle(
    title: string,
    notebookId?: string,
  ): Promise<{ itemId: string; title: string; notebookId: string } | null> {
    const key = wikiTitleKey(title);
    if (!key) return null;
    const matches = (await this.listWikiTargets()).filter((t) => wikiTitleKey(t.title) === key);
    const best = matches.find((t) => notebookId !== undefined && t.notebookId === notebookId) ?? matches[0];
    return best ? { itemId: best.itemId, title: best.title, notebookId: best.notebookId } : null;
  }

  /* ------------------------------------------------------------------ */
  /* Export helpers                                                      */
  /* ------------------------------------------------------------------ */

  /** Markdown projection of one page with local asset paths resolved, plus its lossy report. */
  async renderPageMarkdown(itemId: string): Promise<{ markdown: string; lossy: string[] }> {
    const item = await this.getItem(itemId);
    if (item.kind !== "page") throw new PkmsError("VALIDATION", "Only pages can be exported as Markdown");
    const record = await this.getDoc(itemId);
    const doc = record?.doc ?? EMPTY_DOC;
    const assetPaths = new Map<string, string>();
    const resolveAsset = (assetId: string): string | undefined => {
      const cached = assetPaths.get(assetId);
      if (cached) return cached;
      return undefined;
    };
    // Collect referenced asset ids first, then resolve names from IndexedDB.
    const ids: string[] = [];
    const walk = (node: DocNode): void => {
      const aid = node.attrs?.assetId;
      if (typeof aid === "string" && !ids.includes(aid)) ids.push(aid);
      for (const child of node.content ?? []) walk(child);
    };
    walk(doc);
    for (const aid of ids) {
      const asset = await this.db.assets.get(aid);
      if (asset) assetPaths.set(aid, assetRepoPath(asset));
    }
    // Wiki links resolve to the repository-relative Markdown path of the target page.
    const notebook = await this.getNotebook(item.notebookId);
    const items = await this.db.items.where("notebookId").equals(item.notebookId).toArray();
    const docs = await this.db.docs.toArray();
    const docMap = new Map(docs.map((d) => [d.itemId, d]));
    const assets = await this.db.assets.where("notebookId").equals(item.notebookId).toArray();
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const layout = buildNotebookFiles({
      notebook,
      items,
      docs: (id) => docMap.get(id),
      assets: (id) => assetMap.get(id),
    });
    const rendered = renderMarkdown(doc, {
      resolveAsset,
      resolveWikiLink: (target, label) => {
        const path = target ? layout.pagePaths[target] : undefined;
        return path ? `${path}.md` : undefined;
      },
    });
    return { markdown: rendered.markdown, lossy: rendered.lossy };
  }

  /** Repository-layout files (notebook.json, README.md, chapter JSON + Markdown, asset paths) for export. */
  async buildNotebookBundle(notebookId: string) {
    const notebook = await this.getNotebook(notebookId);
    const items = await this.db.items.where("notebookId").equals(notebookId).toArray();
    const docs = await this.db.docs.toArray();
    const docMap = new Map(docs.map((d) => [d.itemId, d]));
    const assets = await this.db.assets.where("notebookId").equals(notebookId).toArray();
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    return buildNotebookFiles({
      notebook,
      items,
      docs: (id) => docMap.get(id),
      assets: (id) => assetMap.get(id),
    });
  }

  /* ------------------------------------------------------------------ */
  /* Search                                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Search with optional `tag:` / `notebook:` tokens (see `parseSearchQuery`). A notebook value
   * matches a notebook id exactly, otherwise every live notebook whose title contains it.
   */
  async search(query: string, opts: SearchOptions = {}): Promise<SearchHit[]> {
    if (!hasSearchTokens(query)) return searchItems(this.db, query, opts);
    const parsed = parseSearchQuery(query);
    let notebookIds: string[] | undefined;
    if (parsed.notebook !== undefined) {
      const byId = await this.db.notebooks.get(parsed.notebook);
      if (byId) {
        notebookIds = [byId.id];
      } else {
        const all = await this.db.notebooks.toArray();
        notebookIds = all
          .filter((n) => n.trashedAt === null && containsFolded(n.title, parsed.notebook!))
          .map((n) => n.id);
        if (notebookIds.length === 0) return [];
      }
    }
    return searchItems(this.db, parsed.text, { ...opts, tags: parsed.tags, notebookIds });
  }

  /**
   * Tags across live items and live notebooks, deduped case-insensitively (most common spelling
   * wins). `count` = number of live items and live notebooks carrying the tag.
   */
  async listAllTags(): Promise<{ tag: string; count: number }[]> {
    const notebooks = await this.db.notebooks.toArray();
    const liveNotebooks = new Set(notebooks.filter((n) => n.trashedAt === null).map((n) => n.id));
    const carriers: string[][] = [];
    // Tag counts reflect pages/chapters only (they are what `tag:` search returns).
    for (const item of await this.db.items.toArray()) {
      if (item.trashedAt === null && liveNotebooks.has(item.notebookId)) carriers.push(item.tags);
    }

    const groups = new Map<string, { count: number; spellings: Map<string, number> }>();
    for (const tags of carriers) {
      for (const tag of normalizeTags(tags)) {
        const key = normalizeForSearch(tag);
        const group = groups.get(key) ?? { count: 0, spellings: new Map<string, number>() };
        group.count += 1;
        group.spellings.set(tag, (group.spellings.get(tag) ?? 0) + 1);
        groups.set(key, group);
      }
    }
    return [...groups.values()]
      .map((group) => {
        const [tag] = [...group.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
        return { tag, count: group.count };
      })
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  /* ------------------------------------------------------------------ */
  /* Settings & templates                                                */
  /* ------------------------------------------------------------------ */

  async getSettings(): Promise<Settings> {
    const rows = await this.db.settings.toArray();
    const stored: Record<string, unknown> = {};
    for (const row of rows) stored[row.key] = row.value;
    return { ...DEFAULT_SETTINGS, ...(stored as Partial<Settings>) };
  }

  async setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    await this.db.settings.put({ key, value });
  }

  async resetSetting(key: keyof Settings): Promise<void> {
    await this.db.settings.delete(key);
  }

  async listTemplates(): Promise<Template[]> {
    return (await this.db.templates.toArray()).sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveTemplate(name: string, doc: DocNode): Promise<Template> {
    const trimmed = name.trim();
    if (!trimmed) throw new PkmsError("VALIDATION", "Template name is required");
    const validDoc = validateDoc(doc);
    const template: Template = {
      id: newId(),
      name: trimmed.slice(0, 120),
      doc: validDoc,
      updatedAt: Date.now(),
    };
    await this.db.templates.put(template);
    return template;
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.db.templates.delete(id);
  }

  /* ------------------------------------------------------------------ */
  /* Outbox / sync state helpers                                         */
  /* ------------------------------------------------------------------ */

  async listOutbox(notebookId?: string): Promise<OutboxEntry[]> {
    const rows = notebookId
      ? await this.db.outbox.where("notebookId").equals(notebookId).toArray()
      : await this.db.outbox.toArray();
    return rows.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  }

  async clearOutbox(seqs: number[]): Promise<void> {
    await this.db.outbox.bulkDelete(seqs);
  }
}

/** Deep-copy a doc replacing asset ids through `map` (used when duplicating notebooks). */
export function remapAssetIds(doc: DocNode, map: Map<string, string>): DocNode {
  const walk = (node: DocNode): DocNode => {
    const attrs = node.attrs ? { ...node.attrs } : undefined;
    if (attrs && typeof attrs.assetId === "string" && map.has(attrs.assetId)) {
      attrs.assetId = map.get(attrs.assetId) as string;
    }
    return {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(node.content ? { content: node.content.map(walk) } : {}),
    };
  };
  return walk(doc);
}

/** Deep-copy a doc pointing wiki links at remapped item ids; targets outside `map` are kept. */
export function remapWikiTargets(doc: DocNode, map: Map<string, string>): DocNode {
  const walk = (node: DocNode): DocNode => {
    const target = node.attrs?.targetItemId;
    const attrs =
      node.type === "wikiLink" && typeof target === "string" && map.has(target)
        ? { ...node.attrs, targetItemId: map.get(target) }
        : node.attrs;
    return {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(node.content ? { content: node.content.map(walk) } : {}),
    };
  };
  return walk(doc);
}

/** Case- and diacritic-insensitive key for wiki link title matching. */
function wikiTitleKey(title: string): string {
  return normalizeForSearch(title).replace(/\s+/g, " ").trim();
}
