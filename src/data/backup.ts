import { z } from "zod";
import { PkmsError } from "@/domain/errors";
import { isSafeRepoPath } from "@/domain/validation";
import type { Asset, DocNode, Item, Notebook, PageDocRecord, Template } from "@/domain/types";
import type { PkmsDatabase } from "./db";
import { replaceSearchRows } from "./searchIndex";

export const BACKUP_SCHEMA_VERSION = 1;

export interface SerializedAsset {
  id: string;
  notebookId: string;
  name: string;
  mime: string;
  size: number;
  hash: string;
  createdAt: number;
  dataBase64: string;
}

export interface BackupArchive {
  schemaVersion: number;
  exportedAt: number;
  notebooks: Notebook[];
  items: Item[];
  docs: PageDocRecord[];
  assets: SerializedAsset[];
  templates: Template[];
  settings: { key: string; value: unknown }[];
}

export interface ImportReport {
  notebooks: number;
  items: number;
  docs: number;
  assets: number;
  templates: number;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

const notebookSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(200),
  description: z.string(),
  category: z.string().nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  coverAssetId: z.string().nullable(),
  logo: z.union([
    z.object({ type: z.literal("image"), assetId: z.string() }),
    z.object({ type: z.literal("emoji"), value: z.string() }),
    z.object({ type: z.literal("icon"), name: z.string() }),
  ]),
  tags: z.array(z.string()),
  favorite: z.boolean(),
  archivedAt: z.number().nullable(),
  trashedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  order: z.number(),
  sync: z.unknown().nullable(),
});

const itemSchema = z.object({
  id: z.string().min(1),
  notebookId: z.string().min(1),
  parentId: z.string().nullable(),
  kind: z.enum(["chapter", "page"]),
  title: z.string().max(200),
  icon: z.string().nullable(),
  tags: z.array(z.string()),
  favorite: z.boolean(),
  archivedAt: z.number().nullable(),
  trashedAt: z.number().nullable(),
  trashedFrom: z.object({ parentId: z.string().nullable(), order: z.number() }).nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  order: z.number(),
});

const docSchema = z.object({
  itemId: z.string().min(1),
  doc: z.object({ type: z.literal("doc"), content: z.array(z.unknown()).default([]) }),
  plainText: z.string(),
  wordCount: z.number(),
  contentHash: z.string(),
  revision: z.number(),
  updatedAt: z.number(),
});

const assetSchema = z.object({
  id: z.string().min(1),
  notebookId: z.string().min(1),
  name: z.string().max(255),
  mime: z.string(),
  size: z.number(),
  hash: z.string(),
  createdAt: z.number(),
  dataBase64: z.string(),
});

const templateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  doc: z.object({ type: z.literal("doc"), content: z.array(z.unknown()).default([]) }),
  updatedAt: z.number(),
});

const archiveSchema = z.object({
  schemaVersion: z.number().int(),
  exportedAt: z.number(),
  notebooks: z.array(notebookSchema),
  items: z.array(itemSchema),
  docs: z.array(docSchema),
  assets: z.array(assetSchema),
  templates: z.array(templateSchema),
  settings: z.array(z.object({ key: z.string(), value: z.unknown() })),
});

/** Validate an untrusted backup archive; rejects unknown schema versions and malformed data. */
export function validateBackup(json: unknown): BackupArchive {
  const parsed = archiveSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PkmsError("VALIDATION", `Invalid backup archive: ${issue?.message ?? "bad shape"}`);
  }
  const data = parsed.data;
  if (data.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new PkmsError("VALIDATION", `Unsupported backup schemaVersion ${data.schemaVersion}`);
  }
  for (const asset of data.assets) {
    if (!isSafeRepoPath(asset.name.replace(/\s/g, "-"))) {
      throw new PkmsError("VALIDATION", `Unsafe asset name in backup: ${asset.name}`);
    }
    try {
      atob(asset.dataBase64);
    } catch {
      throw new PkmsError("VALIDATION", `Asset "${asset.name}" has invalid base64 data`);
    }
  }
  return data as unknown as BackupArchive;
}

/** Export the whole library (metadata, documents, templates, settings, binary assets) as one archive. */
export async function exportBackup(db: PkmsDatabase): Promise<BackupArchive> {
  const [notebooks, items, docs, assetRows, templates, settings] = await Promise.all([
    db.notebooks.toArray(),
    db.items.toArray(),
    db.docs.toArray(),
    db.assets.toArray(),
    db.templates.toArray(),
    db.settings.toArray(),
  ]);
  const assets: SerializedAsset[] = assetRows.map((asset) => ({
    id: asset.id,
    notebookId: asset.notebookId,
    name: asset.name,
    mime: asset.mime,
    size: asset.size,
    hash: asset.hash,
    createdAt: asset.createdAt,
    dataBase64: bytesToBase64(new Uint8Array(asset.data)),
  }));
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: Date.now(),
    notebooks,
    items,
    docs: docs.map((d) => ({ ...d, doc: d.doc as DocNode })),
    assets,
    templates,
    settings,
  };
}

/**
 * Import an archive. `replace` wipes the library first; `merge` overwrites by id and keeps other
 * data. Rebuilds the search index for imported pages in the same transaction.
 */
export async function importBackup(
  db: PkmsDatabase,
  raw: unknown,
  opts: { mode: "replace" | "merge" },
): Promise<ImportReport> {
  const archive = validateBackup(raw);
  const assets: Asset[] = archive.assets.map((a) => ({
    id: a.id,
    notebookId: a.notebookId,
    name: a.name,
    mime: a.mime,
    size: a.size,
    hash: a.hash,
    createdAt: a.createdAt,
    data: base64ToBytes(a.dataBase64).slice().buffer as ArrayBuffer,
  }));

  await db.transaction(
    "rw",
    [db.notebooks, db.items, db.docs, db.assets, db.search, db.templates, db.settings, db.outbox, db.conflicts, db.syncState],
    async () => {
      if (opts.mode === "replace") {
        await Promise.all([
          db.notebooks.clear(),
          db.items.clear(),
          db.docs.clear(),
          db.assets.clear(),
          db.search.clear(),
          db.templates.clear(),
          db.settings.clear(),
          db.outbox.clear(),
          db.conflicts.clear(),
          db.syncState.clear(),
        ]);
      }
      await db.notebooks.bulkPut(archive.notebooks);
      await db.items.bulkPut(archive.items);
      await db.docs.bulkPut(archive.docs as PageDocRecord[]);
      await db.assets.bulkPut(assets);
      await db.templates.bulkPut(archive.templates);
      for (const row of archive.settings) await db.settings.put(row);

      const itemById = new Map(archive.items.map((it) => [it.id, it]));
      for (const doc of archive.docs) {
        const item = itemById.get(doc.itemId);
        if (!item) continue;
        await replaceSearchRows(
          db,
          doc.itemId,
          item.notebookId,
          item.title,
          item.tags,
          doc.plainText ?? "",
        );
      }
    },
  );

  return {
    notebooks: archive.notebooks.length,
    items: archive.items.length,
    docs: archive.docs.length,
    assets: archive.assets.length,
    templates: archive.templates.length,
  };
}
