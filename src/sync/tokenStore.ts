import type { GitHubToken } from "./auth";

/*
 * GitHub token storage (docs/sync-strategy.md Part A).
 *
 * The token is never written to IndexedDB, localStorage, sessionStorage, exports or logs.
 * - Desktop (Tauri): the OS keychain via the `keychain_*` Rust commands (src-tauri/src/keychain.rs).
 * - Web / dev: memory only. Web deployments are meant to use the FastAPI gateway session
 *   (ADR-5 / docs/api-contracts.md) instead of a browser-held token.
 */

export interface TokenStore {
  get(): Promise<GitHubToken | null>;
  set(value: GitHubToken): Promise<void>;
  delete(): Promise<void>;
}

export const KEYCHAIN_SERVICE = "dev.mynotes.pkms";
export const KEYCHAIN_KEY = "github_token";

export type InvokeFn = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export class MemoryTokenStore implements TokenStore {
  private value: GitHubToken | null = null;

  async get(): Promise<GitHubToken | null> {
    return this.value ? { ...this.value } : null;
  }

  async set(value: GitHubToken): Promise<void> {
    this.value = { token: value.token, login: value.login };
  }

  async delete(): Promise<void> {
    this.value = null;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Loads `invoke` lazily so non-Tauri imports (web, tests, SSR) never touch the Tauri package. */
const defaultInvoke: InvokeFn = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(cmd, args);
};

function parseStoredToken(raw: string): GitHubToken | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (
      value &&
      typeof value === "object" &&
      typeof (value as GitHubToken).token === "string" &&
      typeof (value as GitHubToken).login === "string"
    ) {
      const { token, login } = value as GitHubToken;
      return { token, login };
    }
    return null;
  } catch {
    return null;
  }
}

class KeychainTokenStore implements TokenStore {
  constructor(private readonly invoke: InvokeFn) {}

  async get(): Promise<GitHubToken | null> {
    const raw = await this.invoke<string | null>("keychain_get", {
      service: KEYCHAIN_SERVICE,
      key: KEYCHAIN_KEY,
    });
    if (typeof raw !== "string") return null;
    return parseStoredToken(raw);
  }

  async set(value: GitHubToken): Promise<void> {
    await this.invoke<void>("keychain_set", {
      service: KEYCHAIN_SERVICE,
      key: KEYCHAIN_KEY,
      value: JSON.stringify({ token: value.token, login: value.login }),
    });
  }

  async delete(): Promise<void> {
    await this.invoke<void>("keychain_delete", { service: KEYCHAIN_SERVICE, key: KEYCHAIN_KEY });
  }
}

export interface TokenStoreDeps {
  isTauri?: () => boolean;
  invoke?: InvokeFn;
}

export function createTokenStore(deps: TokenStoreDeps = {}): TokenStore {
  const isTauri = deps.isTauri ?? isTauriRuntime;
  if (!isTauri()) return new MemoryTokenStore();
  return new KeychainTokenStore(deps.invoke ?? defaultInvoke);
}
