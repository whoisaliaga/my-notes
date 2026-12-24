"use client";

import { AssetRepository } from "./assets";
import { getDb } from "./db";
import { PkmsRepository } from "./repository";

let repository: PkmsRepository | null = null;
let assetRepository: AssetRepository | null = null;

/** Lazy client-side singletons (never constructed during SSR). */
export function getRepository(): PkmsRepository {
  if (!repository) repository = new PkmsRepository(getDb());
  return repository;
}

export function getAssetRepository(): AssetRepository {
  if (!assetRepository) assetRepository = new AssetRepository(getDb());
  return assetRepository;
}

/** Test seam: swap the repository used by the UI store. */
export function setRepositoryForTests(repo: PkmsRepository | null): void {
  repository = repo;
}

export function setAssetRepositoryForTests(repo: AssetRepository | null): void {
  assetRepository = repo;
}
