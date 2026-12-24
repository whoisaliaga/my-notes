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
