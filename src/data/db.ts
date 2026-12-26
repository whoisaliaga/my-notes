import Dexie, { type Table } from "dexie";
import type { SyncBase } from "@/domain/sync";
import type {
  Asset,
  ConflictRecord,
  Item,
  Notebook,
  OutboxEntry,
  PageDocRecord,
  Template,
} from "@/domain/types";
import { extractLinksFromDoc, linkRowId, type LinkRow } from "./links";

export interface SearchRow {
  /** `${token}|${itemId}` */
  id: string;
  token: string;
  itemId: string;
  notebookId: string;
}

export interface TemplateRow extends Template {}

export interface SettingRow {
  key: string;
  value: unknown;
}

export interface SyncStateRow {
  notebookId: string;
  base: SyncBase;
  updatedAt: number;
}

export class PkmsDatabase extends Dexie {
  notebooks!: Table<Notebook, string>;
  items!: Table<Item, string>;
  docs!: Table<PageDocRecord, string>;
  assets!: Table<Asset, string>;
  search!: Table<SearchRow, string>;
  outbox!: Table<OutboxEntry, number>;
  conflicts!: Table<ConflictRecord, string>;
  settings!: Table<SettingRow, string>;
  templates!: Table<Template, string>;
  syncState!: Table<SyncStateRow, string>;
  links!: Table<LinkRow, string>;

  constructor(name = "pkms") {
    super(name);
    // v1 — see docs/data-model.md §1.6
    this.version(1).stores({
      notebooks: "id, updatedAt, order, favorite, archivedAt, trashedAt, *tags",
      items:
        "id, notebookId, parentId, kind, updatedAt, order, *tags, [notebookId+parentId+order], [notebookId+kind]",
      docs: "itemId, updatedAt, contentHash",
      assets: "id, notebookId, hash, [notebookId+hash]",
      search: "id, token, itemId, notebookId, [token+notebookId]",
      outbox: "++seq, notebookId, itemId, createdAt",
      conflicts: "id, notebookId, itemId, createdAt",
      settings: "key",
      templates: "id, updatedAt",
      syncState: "notebookId",
    });
    // v2 — wiki links index (docs/plan-options-1-4.md §2.2). Existing v1 data is reindexed in place.
    this.version(2)
      .stores({
        links: "id, notebookId, fromItemId, toItemId, kind",
      })
      .upgrade(async (tx) => {
        const items = await tx.table("items").toArray();
        const itemById = new Map<string, { id: string; notebookId: string }>(
          items.map((it: { id: string; notebookId: string }) => [it.id, it]),
        );
        const docs = await tx.table("docs").toArray();
        const now = Date.now();
        const rows: LinkRow[] = [];
        for (const record of docs as { itemId: string; doc: Parameters<typeof extractLinksFromDoc>[0] }[]) {
          const item = itemById.get(record.itemId);
          if (!item) continue;
          for (const link of extractLinksFromDoc(record.doc)) {
            rows.push({
              id: linkRowId(item.id, link.toItemId, "wiki"),
              notebookId: item.notebookId,
              fromItemId: item.id,
              toItemId: link.toItemId,
              kind: "wiki",
              label: link.label,
              createdAt: now,
            });
          }
        }
        if (rows.length > 0) await tx.table("links").bulkPut(rows);
      });
  }
}

export function createDatabase(name: string): PkmsDatabase {
  return new PkmsDatabase(name);
}

let singleton: PkmsDatabase | null = null;

/** App-wide database instance (lazy so unit tests can create isolated databases). */
export function getDb(): PkmsDatabase {
  if (!singleton) singleton = new PkmsDatabase();
  return singleton;
}
