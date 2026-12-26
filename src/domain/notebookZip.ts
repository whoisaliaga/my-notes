import { strToU8, zipSync, type Zippable } from "fflate";
import { buildNotebookFiles, type AssetLike } from "./layout";
import type { Asset, Item, Notebook, PageDocRecord } from "./types";

export interface NotebookZipInput {
  notebook: Notebook;
  items: Item[];
  docs: (itemId: string) => PageDocRecord | undefined;
  assets: (assetId: string) => Asset | undefined;
}

export interface NotebookZipResult {
  bytes: Uint8Array;
  lossy: string[];
  fileCount: number;
  paths: string[];
}

/** Fixed entry timestamp so the same notebook always produces identical archive bytes. */
const ZIP_MTIME = new Date(Date.UTC(2000, 0, 1));

/** Build the notebook repository layout (see `buildNotebookFiles`) as a deterministic ZIP archive. */
export function buildNotebookZip(input: NotebookZipInput): NotebookZipResult {
  const build = buildNotebookFiles({
    notebook: input.notebook,
    items: input.items,
    docs: input.docs,
    assets: (assetId): AssetLike | undefined => input.assets(assetId),
  });

  const lossy = [...build.lossy];
  const entries = new Map<string, Uint8Array>();
  for (const file of build.files) entries.set(file.path, strToU8(file.text));
  for (const { assetId, path } of build.assets) {
    const asset = input.assets(assetId);
    if (!asset) {
      lossy.push(`Asset "${assetId}" was missing and is not included in the archive`);
      continue;
    }
    entries.set(path, new Uint8Array(asset.data));
  }

  const archive: Zippable = {};
  for (const path of [...entries.keys()].sort()) {
    archive[path] = [entries.get(path) as Uint8Array, { level: 6, mtime: ZIP_MTIME }];
  }
  const bytes = zipSync(archive);
  const paths = Object.keys(archive).sort();
  return { bytes, lossy, fileCount: paths.length, paths };
}
