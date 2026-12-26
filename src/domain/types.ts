/** Domain types shared by persistence, sync, editor and UI. Pure, no framework imports. */

import type { RepoNotebookMeta } from "./layout";

export type ItemKind = "chapter" | "page";

export type Logo =
  | { type: "image"; assetId: string }
  | { type: "emoji"; value: string }
  | { type: "icon"; name: string };

export interface Notebook {
  id: string;
  title: string;
  description: string;
  category: string | null;
  color: string;
  coverAssetId: string | null;
  logo: Logo;
  tags: string[];
  favorite: boolean;
  archivedAt: number | null;
  trashedAt: number | null;
  createdAt: number;
  updatedAt: number;
  order: number;
  sync: NotebookSyncLink | null;
}

export interface NotebookSyncLink {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  /** User explicitly confirmed that publishing this notebook to a public repo is intended. */
  publicPublishConfirmed: boolean;
  lastSyncedAt: number | null;
  lastCommitSha: string | null;
}

export type NotebookInput = Partial<
  Pick<
    Notebook,
    | "title"
    | "description"
    | "category"
    | "color"
    | "coverAssetId"
    | "logo"
    | "tags"
    | "favorite"
    | "order"
    | "sync"
  >
> & { title: string };

export interface Item {
  id: string;
  notebookId: string;
  parentId: string | null;
  kind: ItemKind;
  title: string;
  icon: string | null;
  tags: string[];
  favorite: boolean;
  archivedAt: number | null;
  trashedAt: number | null;
  trashedFrom: { parentId: string | null; order: number } | null;
  createdAt: number;
  updatedAt: number;
  order: number;
}

export type ItemInput = Partial<
  Pick<Item, "title" | "icon" | "tags" | "favorite" | "archivedAt" | "notebookId" | "parentId" | "order">
>;

export type CreateItemInput = {
  notebookId: string;
  parentId?: string | null;
  kind: ItemKind;
  title: string;
  icon?: string | null;
  tags?: string[];
};

/** ProseMirror/Tiptap JSON node (structural, framework-free). */
export interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

export interface PageDocRecord {
  itemId: string;
  doc: DocNode;
  plainText: string;
  wordCount: number;
  contentHash: string;
  revision: number;
  updatedAt: number;
}

export interface Asset {
  id: string;
  notebookId: string;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  hash: string;
  /** Raw file bytes (ArrayBuffer clones reliably through IndexedDB, unlike Blob in some runtimes). */
  data: ArrayBuffer;
  createdAt: number;
}

export type AssetKind = "image" | "pdf";

export interface AssetSpec {
  kind: AssetKind;
  mime: string;
  extensions: string[];
  maxBytes: number;
}

export interface SearchHit {
  itemId: string;
  notebookId: string;
  title: string;
  parentId: string | null;
  snippet: string;
  matchedIn: ("title" | "tag" | "content")[];
  score: number;
}

export interface Template {
  id: string;
  name: string;
  doc: DocNode;
  updatedAt: number;
}

export type OutboxOpType =
  | "notebook.update"
  | "notebook.trash"
  | "notebook.purge"
  | "item.create"
  | "item.update"
  | "item.move"
  | "item.trash"
  | "item.purge"
  | "doc.update"
  | "asset.put";

export interface OutboxEntry {
  seq?: number;
  op: OutboxOpType;
  notebookId: string;
  itemId: string | null;
  payload: Record<string, unknown>;
  createdAt: number;
  lastError?: string | null;
  attempts: number;
}

export interface ConflictRecord {
  id: string;
  notebookId: string;
  itemId: string;
  localHash: string;
  remoteHash: string;
  baseHash: string | null;
  remoteDoc: PageDocRecord | null;
  remoteItem: Item | null;
  /** Notebook-metadata conflicts only (itemId "notebook"): the remote notebook.json as read at sync time. */
  remoteNotebook?: RepoNotebookMeta | null;
  createdAt: number;
}

export type ThemePreference = "system" | "light" | "dark";

export interface Settings {
  theme: ThemePreference;
  leftPanelWidth: number;
  rightPanelWidth: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  focusMode: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  leftPanelWidth: 280,
  rightPanelWidth: 300,
  leftCollapsed: false,
  rightCollapsed: false,
  focusMode: false,
};

export interface PkmsErrorShape {
  code: PkmsErrorCode;
  message: string;
}

export type PkmsErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN_OPERATION"
  | "QUOTA"
  | "SYNC_CONFLICT"
  | "IO";
