const PATTERNS: [RegExp, string][] = [
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, "$1****************"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[REDACTED_PRIVATE_KEY]"],
  [/\b(gh[pousr]_|github_pat_|xox[abpr]-|sk_live_|sk_test_|AIza)[A-Za-z0-9_-]{10,}/g, "$1[REDACTED]"],
  [/\b([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s]+@/gi, "$1[REDACTED]@"],
];

/**
 * Redact credentials from text that may be stored as evidence.
 * KEY=VALUE / KEY: VALUE lines keep the key name and lose the value.
 */
export function redactSecrets(text: string): string {
  let out = text;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  out = out.replace(
    /^(\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*(?:=|:(?!\/\/))\s*)(.+)$/gm,
    (_m, key: string, value: string) => (value.trim() ? `${key}[REDACTED]` : `${key}`),
  );
  return out;
}

/** Make a short, printable, redacted excerpt suitable for evidence storage. */
export function excerpt(buf: Buffer | string, maxChars = 300): string {
  const text = (typeof buf === "string" ? buf : buf.toString("utf8"))
    .replace(/[^\x09\x0a\x0d\x20-\x7e]/g, ".")
    .slice(0, maxChars * 2);
  const red = redactSecrets(text);
  return red.length > maxChars ? `${red.slice(0, maxChars)}…` : red;
}
