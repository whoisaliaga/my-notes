import { PkmsError } from "@/domain/errors";
import { sha256Hex } from "@/domain/hash";
import {
  base64ToBytes,
  bytesToBase64,
  isSafeRepoPath,
  type CommitSummary,
  type DeleteFileResult,
  type DevicePollResult,
  type DeviceCodeResponse,
  type GitHubTransport,
  type PutFileResult,
  type RepoInfo,
  type RepoRef,
  type RepoSummary,
  type TreeEntry,
} from "./githubTransport";

/*
 * In-memory model of GitHub repositories for tests. Shas are sha-256 of the content bytes; every
 * write creates one commit that records the paths it touched, so listCommits can filter by path.
 */

interface StoredFile {
  sha: string;
  contentBase64: string;
}

interface StoredCommit {
  sha: string;
  message: string;
  date: string;
  path: string[];
  /** Full file snapshot after this commit, so getFile can read any commit sha (restore-from-commit). */
  files: Map<string, StoredFile>;
}

interface StoredBranch {
  files: Map<string, StoredFile>;
  commits: StoredCommit[];
}

interface StoredRepo {
  owner: string;
  repo: string;
  private: boolean;
  defaultBranch: string;
  branches: Map<string, StoredBranch>;
}

export interface SeedRepoInput {
  owner: string;
  repo: string;
  private: boolean;
  branch?: string;
}

export interface SeedFileInput {
  owner: string;
  repo: string;
  branch?: string;
  path: string;
  content: string | Uint8Array;
  message: string;
}

export interface RemoteDeleteInput {
  owner: string;
  repo: string;
  branch?: string;
  path: string;
  message: string;
}

function keyOf(owner: string, repo: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

function bytesOf(content: string | Uint8Array): Uint8Array {
  return typeof content === "string" ? new TextEncoder().encode(content) : content;
}

export class InMemoryGitHubTransport implements GitHubTransport {
  private readonly repos = new Map<string, StoredRepo>();
  private readonly logins = new Map<string, string>();
  private commitCounter = 0;

  /** Registers a token as valid; unknown tokens are rejected like a 401 from GitHub. */
  authorize(token: string, login = "octocat"): void {
    this.logins.set(token, login);
  }

  /* ---------------- GitHubTransport ---------------- */

  async requestDeviceCode(clientId: string): Promise<DeviceCodeResponse> {
    return {
      deviceCode: `device-${clientId}`,
      userCode: "ABCD-1234",
      verificationUri: "https://github.com/login/device",
      interval: 5,
      expiresIn: 900,
    };
  }

  async pollAccessToken(_clientId: string, deviceCode: string): Promise<DevicePollResult> {
    return { accessToken: `token-for-${deviceCode}`, scope: "public_repo", tokenType: "bearer" };
  }

  async getViewer(token: string): Promise<{ login: string; id: number }> {
    return { login: this.loginOf(token), id: 1 };
  }

  async listRepos(token: string, opts: { visibility?: "all" | "public" | "private" } = {}): Promise<RepoSummary[]> {
    this.loginOf(token);
    const visibility = opts.visibility ?? "all";
    return [...this.repos.values()]
      .filter((r) => visibility === "all" || (visibility === "private") === r.private)
      .map((r) => this.summaryOf(r))
      .sort((a, b) => a.repo.localeCompare(b.repo));
  }

  async createRepo(
    token: string,
    input: { name: string; private: boolean; description?: string; autoInit: boolean },
  ): Promise<RepoSummary> {
    const owner = this.loginOf(token);
    if (this.repos.has(keyOf(owner, input.name))) {
      throw new PkmsError("CONFLICT", "A repository with this name already exists");
    }
    await this.seedRepo({ owner, repo: input.name, private: input.private });
    return this.summaryOf(this.repoOf(owner, input.name));
  }

  async getRepo(token: string, owner: string, repo: string): Promise<RepoInfo> {
    this.loginOf(token);
    const stored = this.repoOf(owner, repo);
    return { private: stored.private, defaultBranch: stored.defaultBranch };
  }

  async getRef(token: string, ref: RepoRef): Promise<{ sha: string }> {
    this.loginOf(token);
    const branch = this.branchOf(ref);
    const head = branch.commits[branch.commits.length - 1];
    if (!head) throw new PkmsError("NOT_FOUND", "Branch has no commits");
    return { sha: head.sha };
  }

  async getTree(token: string, ref: RepoRef, path: string): Promise<{ entries: TreeEntry[] }> {
    this.loginOf(token);
    const branch = this.branchOf(ref);
    const prefix = path ? `${path}/` : "";
    const entries: TreeEntry[] = [...branch.files.entries()]
      .filter(([filePath]) => filePath.startsWith(prefix))
      .map(([filePath, file]) => ({ path: filePath, sha: file.sha, type: "blob" as const }))
      .sort((a, b) => a.path.localeCompare(b.path));
    return { entries };
  }

  async getFile(token: string, ref: RepoRef, path: string): Promise<{ sha: string; contentBase64: string }> {
    this.loginOf(token);
    const file = this.filesAt(ref).get(path);
    if (!file) throw new PkmsError("NOT_FOUND", `GitHub resource not found: ${path}`);
    return { sha: file.sha, contentBase64: file.contentBase64 };
  }

  async putFile(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult> {
    this.loginOf(token);
    this.assertPath(path);
    const branch = this.branchOf(ref);
    const existing = branch.files.get(path);
    if (existing && sha !== existing.sha) throw new PkmsError("CONFLICT", "The remote file changed since it was read (sha mismatch).");
    if (!existing && sha !== undefined) throw new PkmsError("CONFLICT", "File does not exist remotely; sha must be omitted");
    const newSha = await sha256Hex(base64ToBytes(contentBase64));
    branch.files.set(path, { sha: newSha, contentBase64 });
    const commitSha = await this.commit(branch, message, [path]);
    return { commitSha, sha: newSha };
  }

  async deleteFile(token: string, ref: RepoRef, path: string, message: string, sha: string): Promise<DeleteFileResult> {
    this.loginOf(token);
    const branch = this.branchOf(ref);
    const existing = branch.files.get(path);
    if (!existing) throw new PkmsError("NOT_FOUND", `GitHub resource not found: ${path}`);
    if (existing.sha !== sha) throw new PkmsError("CONFLICT", "The remote file changed since it was read (sha mismatch).");
    branch.files.delete(path);
    const commitSha = await this.commit(branch, message, [path]);
    return { commitSha };
  }

  async putLargeFile(
    token: string,
    ref: RepoRef,
    path: string,
    contentBase64: string,
    message: string,
    sha?: string,
  ): Promise<PutFileResult> {
    // In memory there is no size limit, so the Git Data path behaves exactly like a Contents write.
    return this.putFile(token, ref, path, contentBase64, message, sha);
  }

  async listCommits(token: string, ref: RepoRef, path: string, perPage: number): Promise<CommitSummary[]> {
    this.loginOf(token);
    const branch = this.branchOf(ref);
    return [...branch.commits]
      .reverse()
      .filter((c) => !path || c.path.some((p) => p === path || p.startsWith(`${path}/`)))
      .slice(0, perPage)
      .map((c) => ({ sha: c.sha, message: c.message, date: c.date }));
  }

  /* ---------------- test helpers ---------------- */

  async seedRepo(input: SeedRepoInput): Promise<void> {
    const branchName = input.branch ?? "main";
    const repo: StoredRepo = {
      owner: input.owner,
      repo: input.repo,
      private: input.private,
      defaultBranch: branchName,
      branches: new Map(),
    };
    this.repos.set(keyOf(input.owner, input.repo), repo);
    repo.branches.set(branchName, { files: new Map(), commits: [] });
    const branch = repo.branches.get(branchName) as StoredBranch;
    await this.commit(branch, "Initial commit", []);
  }

  async seedFile(input: SeedFileInput): Promise<string> {
    return this.writeFile(input.owner, input.repo, input.branch ?? "main", input.path, input.content, input.message);
  }

  /** Simulates another device pushing a change to an existing file. Returns the new commit sha. */
  async remoteEdit(input: SeedFileInput): Promise<string> {
    const branch = this.branchOf({ owner: input.owner, repo: input.repo, branch: input.branch ?? "main" });
    if (!branch.files.has(input.path)) throw new Error(`remoteEdit: ${input.path} does not exist`);
    return this.writeFile(input.owner, input.repo, input.branch ?? "main", input.path, input.content, input.message);
  }

  async remoteDelete(input: RemoteDeleteInput): Promise<string> {
    const branch = this.branchOf({ owner: input.owner, repo: input.repo, branch: input.branch ?? "main" });
    if (!branch.files.has(input.path)) throw new Error(`remoteDelete: ${input.path} does not exist`);
    branch.files.delete(input.path);
    return this.commit(branch, input.message, [input.path]);
  }

  listAllFiles(owner: string, repo: string, branch = "main"): string[] {
    return [...this.branchOf({ owner, repo, branch }).files.keys()].sort();
  }

  readText(owner: string, repo: string, branch: string, path: string): string | null {
    const file = this.branchOf({ owner, repo, branch }).files.get(path);
    if (!file) return null;
    return new TextDecoder().decode(base64ToBytes(file.contentBase64));
  }

  fileSha(owner: string, repo: string, branch: string, path: string): string | null {
    return this.branchOf({ owner, repo, branch }).files.get(path)?.sha ?? null;
  }

  commitCount(owner: string, repo: string, branch = "main"): number {
    return this.branchOf({ owner, repo, branch }).commits.length;
  }

  /* ---------------- internals ---------------- */

  private async writeFile(
    owner: string,
    repo: string,
    branchName: string,
    path: string,
    content: string | Uint8Array,
    message: string,
  ): Promise<string> {
    this.assertPath(path);
    const branch = this.branchOf({ owner, repo, branch: branchName });
    const bytes = bytesOf(content);
    const sha = await sha256Hex(bytes);
    branch.files.set(path, { sha, contentBase64: bytesToBase64(bytes) });
    return this.commit(branch, message, [path]);
  }

  private async commit(branch: StoredBranch, message: string, paths: string[]): Promise<string> {
    this.commitCounter += 1;
    const date = new Date(Date.UTC(2024, 0, 1) + this.commitCounter * 60_000).toISOString();
    const sha = (await sha256Hex(`${this.commitCounter}|${message}|${date}|${paths.join(",")}`)).slice(0, 40);
    branch.commits.push({ sha, message, date, path: paths, files: new Map(branch.files) });
    return sha;
  }

  private assertPath(path: string): void {
    if (!isSafeRepoPath(path)) throw new PkmsError("VALIDATION", "Unsafe repository path");
  }

  private loginOf(token: string): string {
    const login = this.logins.get(token);
    if (!login) throw new PkmsError("FORBIDDEN_OPERATION", "GitHub rejected the stored credentials. Reconnect GitHub.");
    return login;
  }

  private repoOf(owner: string, repo: string): StoredRepo {
    const found = this.repos.get(keyOf(owner, repo));
    if (!found) throw new PkmsError("NOT_FOUND", "GitHub resource not found");
    return found;
  }

  /** Files visible at a branch name or at a commit sha (the latter is a read-only snapshot). */
  private filesAt(ref: RepoRef): Map<string, StoredFile> {
    const repo = this.repoOf(ref.owner, ref.repo);
    const branch = repo.branches.get(ref.branch);
    if (branch) return branch.files;
    for (const candidate of repo.branches.values()) {
      const commit = candidate.commits.find((c) => c.sha === ref.branch);
      if (commit) return commit.files;
    }
    throw new PkmsError("NOT_FOUND", `Branch or commit ${ref.branch} not found`);
  }

  private branchOf(ref: RepoRef): StoredBranch {
    const branch = this.repoOf(ref.owner, ref.repo).branches.get(ref.branch);
    if (!branch) throw new PkmsError("NOT_FOUND", `Branch ${ref.branch} not found`);
    return branch;
  }

  private summaryOf(r: StoredRepo): RepoSummary {
    return { owner: r.owner, repo: r.repo, private: r.private, defaultBranch: r.defaultBranch };
  }
}
