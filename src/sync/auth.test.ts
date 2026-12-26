import { describe, expect, it } from "vitest";
import { PkmsError } from "@/domain/errors";
import {
  connectGitHub,
  pollDeviceFlow,
  startDeviceFlow,
  type ConnectGitHubArgs,
} from "./auth";
import type {
  DeviceCodeResponse,
  DevicePollResult,
  GitHubTransport,
} from "./githubTransport";
import { MemoryTokenStore, type TokenStore } from "./tokenStore";

const SECRET = "ghu_secret_token_value_123";
const CLIENT_ID = "client-abc";

/** Transport whose poll results are scripted; a `throw` entry makes the poll reject. */
function fakeTransport(script: Array<DevicePollResult | { throw: string }>, opts: { expiresIn?: number; interval?: number } = {}) {
  const calls = { requestDeviceCode: [] as Array<{ clientId: string; opts?: unknown }>, pollAccessToken: 0, getViewer: [] as string[] };
  const queue = [...script];
  const device: DeviceCodeResponse = {
    deviceCode: "device-code-xyz",
    userCode: "ABCD-1234",
    verificationUri: "https://github.com/login/device",
    interval: opts.interval ?? 5,
    expiresIn: opts.expiresIn ?? 900,
  };
  const transport: Partial<GitHubTransport> = {
    async requestDeviceCode(clientId, o) {
      calls.requestDeviceCode.push({ clientId, opts: o });
      return device;
    },
    async pollAccessToken() {
      calls.pollAccessToken++;
      const next = queue.shift();
      if (!next) throw new Error("script exhausted");
      if ("throw" in next) throw new Error(next.throw);
      return next;
    },
    async getViewer(token) {
      calls.getViewer.push(token);
      return { login: "octocat", id: 1 };
    },
  };
  return { transport: transport as GitHubTransport, calls };
}

/** Fake clock: `sleep` advances time and records each delay. */
function fakeClock() {
  let t = 1_000_000;
  const delays: number[] = [];
  return {
    delays,
    now: () => t,
    sleep: async (ms: number) => {
      delays.push(ms);
      t += ms;
    },
  };
}

function spyStore(): TokenStore & { sets: Array<{ token: string; login: string }> } {
  const inner = new MemoryTokenStore();
  const sets: Array<{ token: string; login: string }> = [];
  return {
    sets,
    get: () => inner.get(),
    delete: () => inner.delete(),
    async set(value) {
      sets.push({ ...value });
      await inner.set(value);
    },
  };
}

function args(overrides: Partial<ConnectGitHubArgs> & { transport: GitHubTransport }): ConnectGitHubArgs {
  const clock = fakeClock();
  return {
    store: new MemoryTokenStore(),
    clientId: CLIENT_ID,
    onCode: () => {},
    sleep: clock.sleep,
    now: clock.now,
    ...overrides,
  };
}

describe("startDeviceFlow", () => {
  it("maps the device code response and forwards the private-scope option", async () => {
    const { transport, calls } = fakeTransport([]);
    const start = await startDeviceFlow(transport, CLIENT_ID, { includePrivate: true });
    expect(start).toEqual({
      userCode: "ABCD-1234",
      verificationUri: "https://github.com/login/device",
      deviceCode: "device-code-xyz",
      expiresInSec: 900,
      intervalSec: 5,
    });
    expect(calls.requestDeviceCode).toEqual([{ clientId: CLIENT_ID, opts: { includePrivate: true } }]);
  });
});

describe("pollDeviceFlow", () => {
  it("maps transport results to poll outcomes", async () => {
    const { transport } = fakeTransport([
      { error: "authorization_pending" },
      { error: "slow_down" },
      { accessToken: SECRET, scope: "public_repo", tokenType: "bearer" },
      { throw: "The GitHub device code expired. Start the connection again." },
      { throw: "GitHub access was denied." },
      { throw: "network down" },
    ]);
    const poll = () => pollDeviceFlow(transport, CLIENT_ID, "DC-1");
    expect(await poll()).toEqual({ status: "pending" });
    expect(await poll()).toEqual({ status: "slow_down" });
    expect(await poll()).toEqual({ status: "authorized", token: SECRET });
    expect(await poll()).toEqual({ status: "expired" });
    expect(await poll()).toEqual({ status: "denied" });
    expect(await poll()).toEqual({ status: "error", message: "network down" });
  });
});

describe("connectGitHub", () => {
  it("happy path: pending then authorized stores the record once and reports the code", async () => {
    const { transport, calls } = fakeTransport([
      { error: "authorization_pending" },
      { accessToken: SECRET, scope: "public_repo", tokenType: "bearer" },
    ]);
    const store = spyStore();
    const clock = fakeClock();
    const codes: unknown[] = [];

    const result = await connectGitHub({
      transport,
      store,
      clientId: CLIENT_ID,
      onCode: (info) => codes.push(info),
      sleep: clock.sleep,
      now: clock.now,
    });

    expect(result).toEqual({ token: SECRET, login: "octocat" });
    expect(codes).toEqual([
      { userCode: "ABCD-1234", verificationUri: "https://github.com/login/device", expiresInSec: 900 },
    ]);
    expect(calls.pollAccessToken).toBe(2);
    expect(calls.getViewer).toEqual([SECRET]);
    expect(store.sets).toEqual([{ token: SECRET, login: "octocat" }]);
    expect(await store.get()).toEqual({ token: SECRET, login: "octocat" });
    expect(clock.delays).toEqual([5_000, 5_000]);
  });

  it("passes includePrivate through to requestDeviceCode", async () => {
    const { transport, calls } = fakeTransport([{ accessToken: SECRET, scope: "repo", tokenType: "bearer" }]);
    await connectGitHub(args({ transport, includePrivate: true }));
    expect(calls.requestDeviceCode).toEqual([{ clientId: CLIENT_ID, opts: { includePrivate: true } }]);
  });

  it("slow_down increases the polling interval by 5 seconds", async () => {
    const { transport } = fakeTransport(
      [
        { error: "slow_down" },
        { error: "authorization_pending" },
        { error: "slow_down" },
        { accessToken: SECRET, scope: "", tokenType: "bearer" },
      ],
      { interval: 5 },
    );
    const clock = fakeClock();
    await connectGitHub({ transport, store: new MemoryTokenStore(), clientId: CLIENT_ID, onCode: () => {}, sleep: clock.sleep, now: clock.now });
    // Initial interval 5 s; after the first slow_down 10 s; after the second slow_down 15 s.
    expect(clock.delays).toEqual([5_000, 10_000, 10_000, 15_000]);
  });

  it("expired → rejects with PkmsError and leaves the store untouched", async () => {
    const { transport } = fakeTransport([
      { error: "authorization_pending" },
      { throw: "The GitHub device code expired. Start the connection again." },
    ]);
    const store = spyStore();
    const error = await connectGitHub(args({ transport, store })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect((error as PkmsError).code).toBe("FORBIDDEN_OPERATION");
    expect(store.sets).toHaveLength(0);
    expect(await store.get()).toBeNull();
  });

  it("local deadline reached without authorization → rejects with PkmsError", async () => {
    const { transport } = fakeTransport([{ error: "authorization_pending" }, { error: "authorization_pending" }], {
      expiresIn: 7,
      interval: 5,
    });
    const store = spyStore();
    const error = await connectGitHub(args({ transport, store })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect(store.sets).toHaveLength(0);
  });

  it("denied → rejects with PkmsError and leaves the store untouched", async () => {
    const { transport, calls } = fakeTransport([{ throw: "GitHub access was denied." }]);
    const store = spyStore();
    const error = await connectGitHub(args({ transport, store })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect((error as PkmsError).code).toBe("FORBIDDEN_OPERATION");
    expect(error).toMatchObject({ message: "GitHub access was denied." });
    expect(calls.getViewer).toHaveLength(0);
    expect(store.sets).toHaveLength(0);
  });

  it("missing clientId is rejected before any transport call", async () => {
    const { transport, calls } = fakeTransport([]);
    for (const clientId of ["", "   "]) {
      const error = await connectGitHub(args({ transport, clientId })).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PkmsError);
      expect((error as PkmsError).code).toBe("VALIDATION");
      expect((error as PkmsError).message).toBe(
        "GitHub client id not configured (set NEXT_PUBLIC_GITHUB_CLIENT_ID)",
      );
    }
    expect(calls.requestDeviceCode).toHaveLength(0);
    expect(calls.pollAccessToken).toBe(0);
  });

  it("transport poll failure surfaces as an error with the device code redacted", async () => {
    const { transport } = fakeTransport([{ throw: "boom while polling device-code-xyz" }]);
    const store = spyStore();
    const error = await connectGitHub(args({ transport, store })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect((error as PkmsError).message).toBe("boom while polling [REDACTED]");
    expect(store.sets).toHaveLength(0);
  });

  it("token never appears in thrown messages when getViewer fails", async () => {
    const transport: GitHubTransport = {
      ...fakeTransport([{ accessToken: SECRET, scope: "", tokenType: "bearer" }]).transport,
      async getViewer(token: string) {
        throw new Error(`viewer failed for ${token}`);
      },
    } as GitHubTransport;
    const store = spyStore();
    const error = await connectGitHub(args({ transport, store })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PkmsError);
    expect((error as PkmsError).message).toContain("[REDACTED]");
    expect((error as PkmsError).message).not.toContain(SECRET);
    expect(store.sets).toHaveLength(0);
  });
});
