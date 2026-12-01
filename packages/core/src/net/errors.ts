export type GuardErrorCode =
  | "INVALID_TARGET"
  | "OUT_OF_SCOPE"
  | "BLOCKED_ADDRESS"
  | "DNS_NO_RECORDS"
  | "DNS_FAILURE"
  | "BLOCKED_PORT"
  | "BLOCKED_SCHEME"
  | "REDIRECT_BLOCKED"
  | "TOO_MANY_REDIRECTS"
  | "TIMEOUT"
  | "CANCELLED";

/**
 * Raised whenever a network operation is refused for safety reasons.
 * Messages are safe to show to the operator and never contain credentials.
 */
export class GuardError extends Error {
  readonly code: GuardErrorCode;

  constructor(code: GuardErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "GuardError";
    this.code = code;
  }
}
