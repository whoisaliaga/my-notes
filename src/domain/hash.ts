import { PkmsError } from "./errors";

/** Deterministic JSON serialization with sorted object keys (hash-stable across platforms). */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonicalStringify(v)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(",")}}`;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new PkmsError("IO", "Web Crypto API is unavailable in this environment");
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const buffer = new Uint8Array(bytes).buffer;
  const digest = await subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function contentHashOf(doc: unknown): Promise<string> {
  return sha256Hex(canonicalStringify(doc));
}
