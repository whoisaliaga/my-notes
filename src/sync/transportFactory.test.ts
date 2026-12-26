import { afterEach, describe, expect, it } from "vitest";
import { FetchGitHubTransport } from "./githubTransport";
import { InMemoryGitHubTransport } from "./memoryTransport";
import { MemoryTokenStore } from "./tokenStore";
import { getSyncTransport, getTokenStore, resolveClientId, setSyncDepsForTests } from "./transportFactory";

afterEach(() => {
  setSyncDepsForTests(null);
  delete process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID;
});

describe("sync transport factory", () => {
  it("returns a lazily created FetchGitHubTransport singleton", () => {
    const first = getSyncTransport();
    expect(first).toBeInstanceOf(FetchGitHubTransport);
    expect(getSyncTransport()).toBe(first);
  });

  it("uses injected transport and token store, then falls back to the defaults after reset", () => {
    const fake = new InMemoryGitHubTransport();
    const store = new MemoryTokenStore();
    setSyncDepsForTests({ transport: fake, tokenStore: store });
    expect(getSyncTransport()).toBe(fake);
    expect(getTokenStore()).toBe(store);

    setSyncDepsForTests(null);
    expect(getSyncTransport()).toBeInstanceOf(FetchGitHubTransport);
    expect(getTokenStore()).toBeInstanceOf(MemoryTokenStore);
  });

  it("resolves the client id from the injected value, else NEXT_PUBLIC_GITHUB_CLIENT_ID", () => {
    process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID = "env-client";
    expect(resolveClientId()).toBe("env-client");

    setSyncDepsForTests({ clientId: "test-client" });
    expect(resolveClientId()).toBe("test-client");

    setSyncDepsForTests({ clientId: null });
    expect(resolveClientId()).toBe("env-client");
  });
});
