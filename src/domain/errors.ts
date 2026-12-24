import type { PkmsErrorCode } from "./types";

export class PkmsError extends Error {
  readonly code: PkmsErrorCode;

  constructor(code: PkmsErrorCode, message: string) {
    super(message);
    this.name = "PkmsError";
    this.code = code;
  }
}

export function isPkmsError(error: unknown): error is PkmsError {
  return error instanceof PkmsError;
}
