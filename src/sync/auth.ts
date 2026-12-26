import { PkmsError } from "@/domain/errors";
import { redactToken, type GitHubTransport } from "./githubTransport";
import type { TokenStore } from "./tokenStore";

/*
 * GitHub device-flow orchestration (docs/api-contracts.md §2, docs/sync-strategy.md Part A).
 * Pure and transport-injected: no fetch, no Tauri, no timers unless the caller injects them.
 * The access token only flows into the TokenStore and the return value; it never appears in
 * callback payloads or thrown messages.
 */

export interface GitHubToken {
  token: string;
  login: string;
}

export interface DeviceFlowStart {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  expiresInSec: number;
  intervalSec: number;
}

export interface DeviceFlowOptions {
  includePrivate?: boolean;
}

export type PollOutcome =
  | { status: "pending" }
  | { status: "slow_down" }
  | { status: "authorized"; token: string }
  | { status: "expired" }
  | { status: "denied" }
  | { status: "error"; message: string };

/** GitHub spec: each `slow_down` response increases the polling interval by 5 seconds. */
const SLOW_DOWN_STEP_MS = 5_000;
const DEFAULT_INTERVAL_MS = 5_000;

export const CLIENT_ID_MISSING_MESSAGE = "GitHub client id not configured (set NEXT_PUBLIC_GITHUB_CLIENT_ID)";

export function githubClientId(): string {
  return process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID ?? "";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function startDeviceFlow(
  transport: GitHubTransport,
  clientId: string,
  opts: DeviceFlowOptions = {},
): Promise<DeviceFlowStart> {
  const response = await transport.requestDeviceCode(clientId, { includePrivate: opts.includePrivate === true });
  return {
    userCode: response.userCode,
    verificationUri: response.verificationUri,
    deviceCode: response.deviceCode,
    expiresInSec: response.expiresIn,
    intervalSec: response.interval,
  };
}

export async function pollDeviceFlow(
  transport: GitHubTransport,
  clientId: string,
  deviceCode: string,
): Promise<PollOutcome> {
  let result;
  try {
    result = await transport.pollAccessToken(clientId, deviceCode);
  } catch (error) {
    // The transport reports terminal device-flow states by throwing (see FetchGitHubTransport).
    const message = errorText(error);
    if (/expired/i.test(message)) return { status: "expired" };
    if (/denied/i.test(message)) return { status: "denied" };
    return { status: "error", message: redactToken(message, deviceCode) };
  }
  if ("accessToken" in result) return { status: "authorized", token: result.accessToken };
  if (result.error === "slow_down") return { status: "slow_down" };
  return { status: "pending" };
}

export interface ConnectGitHubArgs {
  transport: GitHubTransport;
  store: TokenStore;
  clientId: string;
  includePrivate?: boolean;
  onCode: (info: { userCode: string; verificationUri: string; expiresInSec: number }) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function connectGitHub(args: ConnectGitHubArgs): Promise<GitHubToken> {
  const { transport, store, clientId } = args;
  if (!clientId || !clientId.trim()) throw new PkmsError("VALIDATION", CLIENT_ID_MISSING_MESSAGE);

  const sleep = args.sleep ?? defaultSleep;
  const now = args.now ?? Date.now;

  const start = await startDeviceFlow(transport, clientId, { includePrivate: args.includePrivate });
  args.onCode({
    userCode: start.userCode,
    verificationUri: start.verificationUri,
    expiresInSec: start.expiresInSec,
  });

  const deadline = now() + start.expiresInSec * 1000;
  let intervalMs = start.intervalSec > 0 ? start.intervalSec * 1000 : DEFAULT_INTERVAL_MS;

  for (;;) {
    if (now() >= deadline) {
      throw new PkmsError("FORBIDDEN_OPERATION", "The GitHub device code expired. Start the connection again.");
    }
    await sleep(intervalMs);
    const outcome = await pollDeviceFlow(transport, clientId, start.deviceCode);

    switch (outcome.status) {
      case "pending":
        continue;
      case "slow_down":
        intervalMs += SLOW_DOWN_STEP_MS;
        continue;
      case "expired":
        throw new PkmsError("FORBIDDEN_OPERATION", "The GitHub device code expired. Start the connection again.");
      case "denied":
        throw new PkmsError("FORBIDDEN_OPERATION", "GitHub access was denied.");
      case "error":
        throw new PkmsError("IO", redactToken(outcome.message, start.deviceCode));
      case "authorized": {
        let login: string;
        try {
          const viewer = await transport.getViewer(outcome.token);
          login = viewer.login;
        } catch (error) {
          const message = redactToken(errorText(error), outcome.token);
          throw new PkmsError(error instanceof PkmsError ? error.code : "IO", message);
        }
        const record: GitHubToken = { token: outcome.token, login };
        await store.set(record);
        return record;
      }
    }
  }
}
