import { PkmsError } from "@/domain/errors";
import { sha256Hex } from "@/domain/hash";
import { newId } from "@/domain/id";
import type { Asset, DocNode } from "@/domain/types";
import { validateAsset } from "@/domain/validation";
import type { PkmsDatabase } from "./db";
import { getDb } from "./db";

export interface PutAssetInput {
  notebookId: string;
  file: Blob;
  name: string;
}

export function docReferencesAsset(doc: DocNode, assetId: string): boolean {
  if (doc.attrs && doc.attrs.assetId === assetId) return true;
  return (doc.content ?? []).some((child) => docReferencesAsset(child, assetId));
}

/** Extract the asset ids referenced by a document (image + file attachment nodes). */
export function collectAssetIds(doc: DocNode): string[] {
  const out = new Set<string>();
  const walk = (node: DocNode): void => {
    const aid = node.attrs?.assetId;
    if (typeof aid === "string" && aid) out.add(aid);
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return [...out];
}

export class AssetRepository {
  constructor(private readonly db: PkmsDatabase = getDb()) {}

  /**
   * Validate, hash and store a file (image or PDF) in IndexedDB, content-addressed per notebook.
   * Invalid type/size throws AssetValidationError and stores nothing.
   */
  async putAsset(input: PutAssetInput): Promise<Asset> {
    const notebook = await this.db.notebooks.get(input.notebookId);
    if (!notebook) throw new PkmsError("NOT_FOUND", "Notebook not found");
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    const validated = validateAsset({ name: input.name, declaredMime: input.file.type, bytes });
    const hash = await sha256Hex(bytes);
    const existing = await this.db.assets
      .where("[notebookId+hash]")
      .equals([input.notebookId, hash])
      .first();
    if (existing) return existing;

    const now = Date.now();
    const asset: Asset = {
      id: newId(),
      notebookId: input.notebookId,
      name: input.name.slice(0, 200),
      mime: validated.mime,
      size: validated.size,
      hash,
      data: bytes.slice().buffer,
      createdAt: now,
    };
    await this.db.transaction("rw", [this.db.assets, this.db.outbox], async () => {
      await this.db.assets.put(asset);
      await this.db.outbox.add({
        op: "asset.put",
        notebookId: input.notebookId,
        itemId: null,
        payload: { assetId: asset.id, hash, name: asset.name, mime: asset.mime },
        createdAt: now,
        attempts: 0,
      });
    });
    return asset;
  }

  async getAsset(id: string): Promise<Asset | null> {
    return (await this.db.assets.get(id)) ?? null;
  }

  async getAssetBlob(id: string): Promise<Blob | null> {
    const asset = await this.db.assets.get(id);
    if (!asset) return null;
    return new Blob([asset.data], { type: asset.mime });
  }

  async listAssets(notebookId: string): Promise<Asset[]> {
    return this.db.assets.where("notebookId").equals(notebookId).toArray();
  }

  async assetUsage(assetId: string): Promise<string[]> {
    const asset = await this.db.assets.get(assetId);
    if (!asset) return [];
    const docs = await this.db.docs.toArray();
    return docs.filter((row) => docReferencesAsset(row.doc, assetId)).map((row) => row.itemId);
  }

  /** Delete an asset; refuses when a page still references it unless `force` is set. */
  async deleteAsset(id: string, opts: { force?: boolean } = {}): Promise<void> {
    const asset = await this.db.assets.get(id);
    if (!asset) throw new PkmsError("NOT_FOUND", "Asset not found");
    if (!opts.force) {
      const used = await this.assetUsage(id);
      if (used.length > 0) {
        throw new PkmsError("FORBIDDEN_OPERATION", "Asset is still referenced by a page");
      }
    }
    await this.db.assets.delete(id);
  }

  /** Assets of a notebook that no page, cover or logo references. */
  async orphanAssets(notebookId: string): Promise<Asset[]> {
    const assets = await this.listAssets(notebookId);
    const notebook = await this.db.notebooks.get(notebookId);
    const referenced = new Set<string>();
    if (notebook?.coverAssetId) referenced.add(notebook.coverAssetId);
    if (notebook?.logo.type === "image") referenced.add(notebook.logo.assetId);
    const items = await this.db.items.where("notebookId").equals(notebookId).toArray();
    for (const item of items) {
      if (item.kind !== "page") continue;
      const doc = await this.db.docs.get(item.id);
      if (doc) for (const aid of collectAssetIds(doc.doc)) referenced.add(aid);
    }
    return assets.filter((a) => !referenced.has(a.id));
  }
}
