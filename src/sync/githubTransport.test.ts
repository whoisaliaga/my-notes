import { describe, expect, it } from "vitest";
import { PkmsError } from "@/domain/errors";
import { FetchGitHubTransport, isSafeRepoPath, redactToken } from "./githubTransport";

const TOKEN = "ghu_secret_token_value";
const REF = { owner: "octocat", repo: "notes", branch: "main" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function transportWith(handler: (url: string, init: RequestInit) => Response): FetchGitHubTransport {
  return new FetchGitHubTransport({
    fetch: async (input, init) => handler(String(input), init ?? {}),
  });
}

describe("device flow", () => {
  it("maps authorization_pending and slow_down to polling signals", async () => {
    const pending = transportWith(() => jsonResponse({ error: "authorization_pending" }));
    await expect(pending.pollAccessToken("client", "dev")).resolves.toEqual({ error: "authorization_pending" });

    const slow = transportWith(() => jsonResponse({ error: "slow_down", interval: 10 }));
    await expect(slow.pollAccessToken("client", "dev")).resolves.toEqual({ error: "slow_down", interval: 10 });
  });

  it("treats expired_token and access_denied as terminal failures", async () => {
    const expired = transportWith(() => jsonResponse({ error: "expired_token" }));
    await expect(expired.pollAccessToken("client", "dev")).rejects.toMatchObject({ code: "FORBIDDEN_OPERATION" });

    const denied = transportWith(() => jsonResponse({ error: "access_denied" }));
    await expect(denied.pollAccessToken("client", "dev")).rejects.toMatchObject({ code: "FORBIDDEN_OPERATION" });
  });

  it("requests the minimal scope: public_repo unless private repos are explicitly included", async () => {
    const bodies: string[] = [];
    const transport = transportWith((_url, init) => {
      bodies.push(String(init.body));
      return jsonResponse({ device_code: "d", user_code: "U-1", verification_uri: "https://github.com/login/device", interval: 5, expires_in: 900 });
    });
    await transport.requestDeviceCode("client");
    await transport.requestDeviceCode("client", { includePrivate: true });
    expect(bodies[0]).toContain("scope=public_repo");
    expect(bodies[1]).toContain("scope=repo");
  });
});

describe("error handling", () => {
  it("never includes the token in thrown error messages", async () => {
    const transport = transportWith(() =>
      jsonResponse({ message: `upstream echoed ${TOKEN}` }, 500),
    );
    const error = await transport.getViewer(TOKEN).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect((error as PkmsError).message).not.toContain(TOKEN);
  });

  it("maps 409 on putFile to CONFLICT", async () => {
    const transport = transportWith(() => jsonResponse({ message: "does not match" }, 409));
    await expect(transport.putFile(TOKEN, REF, "linux/notebook.json", "e30=", "sync", "old-sha")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("maps 403 with exhausted rate limit to a rate-limit message", async () => {
    const transport = transportWith(
      () => new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
    );
    const error = await transport.getRepo(TOKEN, "octocat", "notes").catch((e: unknown) => e);
    expect((error as PkmsError).message).toMatch(/rate limit/i);
  });

  it("rejects unsafe repository paths before any request is sent", async () => {
    let calls = 0;
    const transport = transportWith(() => {
      calls += 1;
      return jsonResponse({});
    });
    await expect(transport.getFile(TOKEN, REF, "../secrets.json")).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(transport.deleteFile(TOKEN, REF, "/etc/x", "m", "s")).rejects.toMatchObject({ code: "VALIDATION" });
    expect(calls).toBe(0);
  });
});

describe("helpers", () => {
  it("redactToken removes every occurrence", () => {
    expect(redactToken(`a ${TOKEN} b ${TOKEN}`, TOKEN)).toBe("a [REDACTED] b [REDACTED]");
  });

  it("isSafeRepoPath rejects traversal, absolute, backslash and control characters", () => {
    expect(isSafeRepoPath("chapters/01-intro/apuntes.json")).toBe(true);
    for (const bad of ["../x", "a/../b", "/abs", "a\\b", "a\u0001b", "a//b", ""]) {
      expect(isSafeRepoPath(bad)).toBe(false);
    }
  });
});
