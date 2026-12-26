import { githubClientId } from "./auth";
import { FetchGitHubTransport, type GitHubTransport } from "./githubTransport";
import { createTokenStore, type TokenStore } from "./tokenStore";

/*
 * App-wide sync dependencies (transport, token store, OAuth client id, clock, sleep).
 * Production code gets lazily created singletons; tests inject fakes via setSyncDepsForTests.
 * A `null` field means "no override" for that dependency.
 */

export interface SyncDepsOverrides {
  transport?: GitHubTransport | null;
  tokenStore?: TokenStore | null;
  clientId?: string | null;
  now?: (() => number) | null;
  sleep?: ((ms: number) => Promise<void>) | null;
}

let overrides: SyncDepsOverrides = {};
let transportSingleton: GitHubTransport | null = null;
let tokenStoreSingleton: TokenStore | null = null;

/** Test seam: pass `null` to clear every override. */
export function setSyncDepsForTests(deps: SyncDepsOverrides | null): void {
  overrides = deps ? { ...overrides, ...deps } : {};
}

export function getSyncTransport(): GitHubTransport {
  if (overrides.transport) return overrides.transport;
  if (!transportSingleton) transportSingleton = new FetchGitHubTransport();
  return transportSingleton;
}

export function getTokenStore(): TokenStore {
  if (overrides.tokenStore) return overrides.tokenStore;
  if (!tokenStoreSingleton) tokenStoreSingleton = createTokenStore();
  return tokenStoreSingleton;
}

export function resolveClientId(): string {
  return overrides.clientId ?? githubClientId();
}

export function resolveNow(): () => number {
  return overrides.now ?? Date.now;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function resolveSleep(): (ms: number) => Promise<void> {
  return overrides.sleep ?? defaultSleep;
}
