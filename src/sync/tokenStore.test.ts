import { describe, expect, it } from "vitest";
import { MemoryTokenStore, createTokenStore, isTauriRuntime, KEYCHAIN_KEY, KEYCHAIN_SERVICE } from "./tokenStore";

const VALUE = { token: "ghu_roundtrip_token", login: "octocat" };

interface Call {
  cmd: string;
  args?: Record<string, unknown>;
}

/** Fake Tauri invoke backed by a Map, recording every command. */
function fakeKeychain(initial?: string) {
  const calls: Call[] = [];
  let stored: string | null = initial ?? null;
  const invoke = async <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "keychain_set":
        stored = String(args?.value);
        return undefined as T;
      case "keychain_get":
        return stored as T;
      case "keychain_delete":
        stored = null;
        return undefined as T;
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  };
  return { invoke, calls, peek: () => stored };
}

describe("MemoryTokenStore", () => {
  it("gets null before set, round-trips set/get, and clears on delete", async () => {
    const store = new MemoryTokenStore();
    expect(await store.get()).toBeNull();
    await store.set({ ...VALUE });
    expect(await store.get()).toEqual(VALUE);
    await store.delete();
    expect(await store.get()).toBeNull();
  });

  it("returns copies so callers cannot mutate stored state", async () => {
    const store = new MemoryTokenStore();
    await store.set({ ...VALUE });
    const first = await store.get();
    if (first) first.login = "mallory";
    expect(await store.get()).toEqual(VALUE);
  });
});

describe("createTokenStore", () => {
  it("returns a memory store when not running in Tauri and never touches storage APIs", async () => {
    const store = createTokenStore({ isTauri: () => false, invoke: async () => {
      throw new Error("invoke must not be called outside Tauri");
    } });
    expect(store).toBeInstanceOf(MemoryTokenStore);
    await store.set({ ...VALUE });
    expect(await store.get()).toEqual(VALUE);
  });

  it("in Tauri, records keychain commands with the service and key and round-trips JSON", async () => {
    const keychain = fakeKeychain();
    const store = createTokenStore({ isTauri: () => true, invoke: keychain.invoke });

    expect(await store.get()).toBeNull();
    await store.set({ ...VALUE });
    expect(keychain.peek()).toBe(JSON.stringify(VALUE));
    expect(await store.get()).toEqual(VALUE);
    await store.delete();
    expect(await store.get()).toBeNull();

    expect(keychain.calls.map((c) => c.cmd)).toEqual([
      "keychain_get",
      "keychain_set",
      "keychain_get",
      "keychain_delete",
      "keychain_get",
    ]);
    for (const call of keychain.calls) {
      expect(call.args).toMatchObject({ service: KEYCHAIN_SERVICE, key: KEYCHAIN_KEY });
    }
    expect(KEYCHAIN_SERVICE).toBe("dev.mynotes.pkms");
    expect(KEYCHAIN_KEY).toBe("github_token");
  });

  it("corrupted stored JSON reads as null without throwing", async () => {
    const keychain = fakeKeychain("{not json");
    const store = createTokenStore({ isTauri: () => true, invoke: keychain.invoke });
    await expect(store.get()).resolves.toBeNull();
  });

  it("stored JSON with the wrong shape reads as null", async () => {
    const keychain = fakeKeychain(JSON.stringify({ token: 42 }));
    const store = createTokenStore({ isTauri: () => true, invoke: keychain.invoke });
    await expect(store.get()).resolves.toBeNull();
  });
});

describe("isTauriRuntime", () => {
  it("is false in the test environment (no Tauri internals on window)", () => {
    expect(isTauriRuntime()).toBe(false);
  });
});
