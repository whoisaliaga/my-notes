"use client";

import { useEffect, useState } from "react";
import { getDb } from "@/data/db";

/** Resolve an assetId to an object URL backed by the IndexedDB blob; revoked on change/unmount. */
export function useAssetUrl(assetId: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!assetId) {
      setUrl(null);
      return;
    }
    void (async () => {
      const asset = await getDb().assets.get(assetId);
      if (!asset || !active) return;
      const blob = new Blob([asset.data], { type: asset.mime });
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [assetId]);

  return url;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
