import { PkmsError, isPkmsError } from "@/domain/errors";

/*
 * GitHub transport boundary (docs/api-contracts.md §2). The sync engine only talks to this
 * interface so tests can use InMemoryGitHubTransport and the app can use FetchGitHubTransport.
 * Tokens are passed per call, never stored here, and never appear in thrown messages.
 */

export const GITHUB_API_BASE = "https://api.github.com";
export const GITHUB_OAUTH_BASE = "https://github.com";

export interface RepoRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface RepoSummary {
  owner: string;
  repo: string;
  private: boolean;
  defaultBranch: string;
}

export interface RepoInfo {
  private: boolean;
  defaultBranch: string;
}

export interface DeviceCodeResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresIn: number;
}

export type DevicePollResult =
  | { accessToken: string; scope: string; tokenType: string }
  | { error: "authorization_pending" | "slow_down"; interval?: number };

export interface TreeEntry {
  /** Repository-root-relative path (full path, not relative to the requested directory). */
  path: string;
  sha: string;
  type: "blob" | "tree";
}

export interface CommitSummary {
  sha: string;
  message: string;
  date: string;
}

export interface PutFileResult {
  /** Commit created by this write (each PUT creates one commit). */
  commitSha: string;
  /** Blob sha of the content just written. */
  sha: string;
}

export interface DeleteFileResult {
  commitSha: string;
}

export interface GitHubTransport {
  requestDeviceCode(clientId: string, opts?: { includePrivate?: boolean }): Promise<DeviceCodeResponse>;
  pollAccessToken(clientId: string, deviceCode: string): Promise<DevicePollResult>;
  getViewer(token: string): Promise<{ login: string; id: number }>;
  listRepos(token: string, opts?: { visibility?: "all" | "public" | "private" }): Promise<RepoSummary[]>;
  createRepo(
    token: string,
    input: { name: string; private: boolean; description?: string; autoInit: boolean },
  ): Promise<RepoSummary>;
  /** Visibility and default branch of an existing repository (used by the public-publish guard). */
  getRepo(token: string, owner: string, repo: string): Promise<RepoInfo>;
  getRef(token: string, ref: RepoRef): Promise<{ sha: string }>;
  /** Blob entries whose path is under `path` ("" = whole repository). */
  getTree(token: string, ref: RepoRef, path: string): Promise<{ entries: TreeEntry[] }>;
  getFile(token: string, ref: RepoRef, path: string): Promise<{ sha: string; contentBase64: string }>;
  /** Creates or updates a file. `sha` is required when the file already exists; mismatch → CONFLICT. */
  putFile(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult>;
  /**
   * Same contract as putFile, for payloads above the Contents API limit (~1 MB): uses the Git Data API
   * (blob → tree → commit → ref update). Optional so transports may omit it; the engine then uses putFile.
   * `sha` (current blob sha) guards updates exactly like putFile; mismatch → CONFLICT.
   */
  putLargeFile?(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult>;
  /** `sha` must match the current file; mismatch → CONFLICT. */
  deleteFile(token: string, ref: RepoRef, path: string, message: string, sha: string): Promise<DeleteFileResult>;
  listCommits(token: string, ref: RepoRef, path: string, perPage: number): Promise<CommitSummary[]>;
}

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/** Rejects `..`, absolute paths, backslashes, control chars and empty segments. */
export function isSafeRepoPath(path: string): boolean {
  if (!path || path.startsWith("/") || path.includes("\\") || /[\u0000-\u001f\u007f]/.test(path)) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** Removes every occurrence of the token from a message. */
export function redactToken(message: string, token: string): string {
  return token ? message.split(token).join("[REDACTED]") : message;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function textToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function base64ToText(base64: string): string {
  return new TextDecoder().decode(base64ToBytes(base64));
}

/* ------------------------------------------------------------------ */
/* fetch implementation                                                */
/* ------------------------------------------------------------------ */

interface ApiRepo {
  name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function repoBase(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function toSummary(repo: ApiRepo): RepoSummary {
  return { owner: repo.owner.login, repo: repo.name, private: repo.private, defaultBranch: repo.default_branch };
}

async function httpError(res: Response, method: string, token: string): Promise<PkmsError> {
  let detail = "";
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body.message === "string") detail = body.message;
  } catch {
    // Body is not JSON; status alone is enough.
  }
  let code: PkmsError["code"] = "IO";
  let message: string;
  if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) {
    message = "GitHub rate limit reached. Try again later.";
  } else if (res.status === 401) {
    code = "FORBIDDEN_OPERATION";
    message = "GitHub rejected the stored credentials. Reconnect GitHub.";
  } else if (res.status === 403) {
    code = "FORBIDDEN_OPERATION";
    message = "GitHub denied access to this resource.";
  } else if (res.status === 404) {
    code = "NOT_FOUND";
    message = "GitHub resource not found.";
  } else if (res.status === 409) {
    code = "CONFLICT";
    message = "The remote file changed since it was read (sha mismatch).";
  } else {
    message = `GitHub ${method} failed with status ${res.status}${detail ? `: ${detail}` : ""}`;
  }
  return new PkmsError(code, redactToken(message, token));
}

async function readJsonObject(res: Response): Promise<Record<string, unknown>> {
  try {
    const value = (await res.json()) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export interface FetchGitHubTransportOptions {
  fetch?: typeof fetch;
}

export class FetchGitHubTransport implements GitHubTransport {
  private readonly fetchImpl: typeof fetch;

  constructor(options: FetchGitHubTransportOptions = {}) {
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  /* ---------------- device flow ---------------- */

  async requestDeviceCode(clientId: string, opts: { includePrivate?: boolean } = {}): Promise<DeviceCodeResponse> {
    // Minimal scope: public_repo unless the user explicitly opts into private repositories.
    const scope = opts.includePrivate ? "repo" : "public_repo";
    const data = await this.oauthPost(`${GITHUB_OAUTH_BASE}/login/device/code`, { client_id: clientId, scope });
    if (
      typeof data.device_code !== "string" ||
      typeof data.user_code !== "string" ||
      typeof data.verification_uri !== "string"
    ) {
      throw new PkmsError("IO", "GitHub returned an unexpected device code response");
    }
    return {
      deviceCode: data.device_code,
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      interval: typeof data.interval === "number" ? data.interval : 5,
      expiresIn: typeof data.expires_in === "number" ? data.expires_in : 900,
    };
  }

  async pollAccessToken(clientId: string, deviceCode: string): Promise<DevicePollResult> {
    const data = await this.oauthPost(`${GITHUB_OAUTH_BASE}/login/oauth/access_token`, {
      client_id: clientId,
      device_code: deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    const error = typeof data.error === "string" ? data.error : null;
    if (error === "authorization_pending") return { error };
    if (error === "slow_down") {
      return { error, ...(typeof data.interval === "number" ? { interval: data.interval } : {}) };
    }
    if (error === "expired_token") {
      throw new PkmsError("FORBIDDEN_OPERATION", "The GitHub device code expired. Start the connection again.");
    }
    if (error === "access_denied") throw new PkmsError("FORBIDDEN_OPERATION", "GitHub access was denied.");
    if (error) throw new PkmsError("IO", `GitHub device flow failed: ${error}`);
    if (typeof data.access_token !== "string" || !data.access_token) {
      throw new PkmsError("IO", "GitHub did not return an access token");
    }
    return {
      accessToken: data.access_token,
      scope: typeof data.scope === "string" ? data.scope : "",
      tokenType: typeof data.token_type === "string" ? data.token_type : "bearer",
    };
  }

  /* ---------------- account & repositories ---------------- */

  async getViewer(token: string): Promise<{ login: string; id: number }> {
    const data = await this.api<{ login: string; id: number }>(token, "GET", "/user");
    return { login: data.login, id: data.id };
  }

  async listRepos(
    token: string,
    opts: { visibility?: "all" | "public" | "private" } = {},
  ): Promise<RepoSummary[]> {
    const out: RepoSummary[] = [];
    for (let page = 1; page <= 20; page++) {
      const query = new URLSearchParams({
        visibility: opts.visibility ?? "all",
        per_page: "100",
        page: String(page),
        sort: "updated",
      });
      const batch = await this.api<ApiRepo[]>(token, "GET", `/user/repos?${query.toString()}`);
      out.push(...batch.map(toSummary));
      if (batch.length < 100) break;
    }
    return out;
  }

  async createRepo(
    token: string,
    input: { name: string; private: boolean; description?: string; autoInit: boolean },
  ): Promise<RepoSummary> {
    const created = await this.api<ApiRepo>(token, "POST", "/user/repos", {
      name: input.name,
      private: input.private,
      description: input.description ?? "",
      auto_init: input.autoInit,
    });
    return toSummary(created);
  }

  async getRepo(token: string, owner: string, repo: string): Promise<RepoInfo> {
    const data = await this.api<ApiRepo>(token, "GET", repoBase(owner, repo));
    return { private: data.private, defaultBranch: data.default_branch };
  }

  /* ---------------- git data & contents ---------------- */

  async getRef(token: string, ref: RepoRef): Promise<{ sha: string }> {
    const data = await this.api<{ object: { sha: string } }>(
      token,
      "GET",
      `${repoBase(ref.owner, ref.repo)}/git/ref/heads/${encodePath(ref.branch)}`,
    );
    return { sha: data.object.sha };
  }

  async getTree(token: string, ref: RepoRef, path: string): Promise<{ entries: TreeEntry[] }> {
    if (path !== "" && !isSafeRepoPath(path)) throw new PkmsError("VALIDATION", "Unsafe repository path");
    const data = await this.api<{ tree: { path: string; type: string; sha: string }[]; truncated?: boolean }>(
      token,
      "GET",
      `${repoBase(ref.owner, ref.repo)}/git/trees/${encodePath(ref.branch)}?recursive=1`,
    );
    if (data.truncated) throw new PkmsError("IO", "The repository tree is too large to sync in one pass");
    const prefix = path ? `${path}/` : "";
    const entries: TreeEntry[] = data.tree
      .filter((e) => e.type === "blob" && e.path.startsWith(prefix))
      .map((e) => ({ path: e.path, sha: e.sha, type: "blob" as const }));
    return { entries };
  }

  async getFile(token: string, ref: RepoRef, path: string): Promise<{ sha: string; contentBase64: string }> {
    assertSafe(path);
    const data = await this.api<{ sha: string; content?: string; encoding?: string }>(
      token,
      "GET",
      `${repoBase(ref.owner, ref.repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref.branch)}`,
    );
    if (typeof data.content !== "string" || data.encoding !== "base64") {
      throw new PkmsError("IO", `GitHub returned no inline content for ${path}`);
    }
    return { sha: data.sha, contentBase64: data.content.replace(/\s+/g, "") };
  }

  async putFile(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult> {
    assertSafe(path);
    const data = await this.api<{ content: { sha: string }; commit: { sha: string } }>(
      token,
      "PUT",
      `${repoBase(ref.owner, ref.repo)}/contents/${encodePath(path)}`,
      { message, content: contentBase64, branch: ref.branch, ...(sha ? { sha } : {}) },
    );
    return { commitSha: data.commit.sha, sha: data.content.sha };
  }

  async putLargeFile(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult> {
    assertSafe(path);
    const current = await this.currentFileSha(token, ref, path);
    if (sha !== undefined && current !== sha) throw new PkmsError("CONFLICT", "The remote file changed since it was read (sha mismatch).");
    if (sha === undefined && current !== null) throw new PkmsError("CONFLICT", "File exists remotely; sha is required to update it");

    const base = repoBase(ref.owner, ref.repo);
    const branchRef = `${base}/git/ref/heads/${encodePath(ref.branch)}`;
    const head = await this.api<{ object: { sha: string } }>(token, "GET", branchRef);
    const headCommitSha = head.object.sha;
    const blob = await this.api<{ sha: string }>(token, "POST", `${base}/git/blobs`, {
      content: contentBase64,
      encoding: "base64",
    });
    const headCommit = await this.api<{ tree: { sha: string } }>(token, "GET", `${base}/git/commits/${headCommitSha}`);
    const tree = await this.api<{ sha: string }>(token, "POST", `${base}/git/trees`, {
      base_tree: headCommit.tree.sha,
      tree: [{ path, mode: "100644", type: "blob", sha: blob.sha }],
    });
    const commit = await this.api<{ sha: string }>(token, "POST", `${base}/git/commits`, {
      message,
      tree: tree.sha,
      parents: [headCommitSha],
    });
    await this.api(token, "PATCH", `${base}/git/refs/heads/${encodePath(ref.branch)}`, {
      sha: commit.sha,
      force: false,
    });
    return { commitSha: commit.sha, sha: blob.sha };
  }

  /** Blob sha of the file at the branch head, or null when it does not exist. */
  private async currentFileSha(token: string, ref: RepoRef, path: string): Promise<string | null> {
    try {
      const data = await this.api<{ sha?: unknown }>(
        token,
        "GET",
        `${repoBase(ref.owner, ref.repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref.branch)}`,
      );
      return typeof data.sha === "string" ? data.sha : null;
    } catch (error) {
      if (isPkmsError(error) && error.code === "NOT_FOUND") return null;
      throw error;
    }
  }

  async deleteFile(token: string, ref: RepoRef, path: string, message: string, sha: string): Promise<DeleteFileResult> {
    assertSafe(path);
    const data = await this.api<{ commit: { sha: string } }>(
      token,
      "DELETE",
      `${repoBase(ref.owner, ref.repo)}/contents/${encodePath(path)}`,
      { message, sha, branch: ref.branch },
    );
    return { commitSha: data.commit.sha };
  }

  async listCommits(token: string, ref: RepoRef, path: string, perPage: number): Promise<CommitSummary[]> {
    const query = new URLSearchParams({ sha: ref.branch, per_page: String(perPage) });
    if (path) {
      assertSafe(path);
      query.set("path", path);
    }
    const data = await this.api<
      { sha: string; commit: { message: string; author?: { date?: string } | null } }[]
    >(token, "GET", `${repoBase(ref.owner, ref.repo)}/commits?${query.toString()}`);
    return data.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      date: c.commit.author?.date ?? "",
    }));
  }

  /* ---------------- transport plumbing ---------------- */

  private async api<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
    const url = `${GITHUB_API_BASE}${path}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new PkmsError("IO", redactToken("Network error while contacting GitHub", token));
    }
    if (!res.ok) throw await httpError(res, method, token);
    return (await res.json()) as T;
  }

  private async oauthPost(url: string, form: Record<string, string>): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form).toString(),
      });
    } catch {
      throw new PkmsError("IO", "Network error while contacting GitHub");
    }
    const data = await readJsonObject(res);
    if (!res.ok && typeof data.error !== "string") {
      throw new PkmsError("IO", `GitHub OAuth request failed with status ${res.status}`);
    }
    return data;
  }
}

function assertSafe(path: string): void {
  if (!isSafeRepoPath(path)) throw new PkmsError("VALIDATION", "Unsafe repository path");
}
