import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import { GuardError } from "./errors.js";

/** Special-use / non-public TLDs that must never be treated as internet targets. */
const BLOCKED_TLDS = new Set([
  "localhost",
  "local",
  "internal",
  "invalid",
  "test",
  "example",
  "onion",
  "alt",
  "arpa",
  "lan",
  "home",
  "corp",
  "intranet",
  "private",
]);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Normalize and validate a bare domain name supplied by the operator.
 *
 * Accepts: `Example.COM`, `example.com.`, `bücher.de` (converted to punycode).
 * Rejects: URLs, ports, paths, credentials, wildcards, IP literals and numeric
 * forms such as `2130706433` or `0x7f.1` that resolvers may interpret as IPs.
 */
export function parseDomain(input: string): string {
  if (typeof input !== "string") throw new GuardError("INVALID_TARGET", "Target must be a string");
  const raw = input.trim();
  if (raw.length === 0 || raw.length > 255) {
    throw new GuardError("INVALID_TARGET", "Target is empty or too long");
  }
  if (/[\s/\\:@?#*%[\]]/.test(raw)) {
    throw new GuardError(
      "INVALID_TARGET",
      "Enter a bare domain name (no scheme, port, path, credentials or wildcards)",
    );
  }
  if (isIP(raw) !== 0) {
    throw new GuardError("INVALID_TARGET", "IP addresses are not accepted as domain targets");
  }

  const ascii = domainToASCII(raw.toLowerCase().replace(/\.$/, ""));
  if (!ascii) throw new GuardError("INVALID_TARGET", "Invalid internationalized domain name");
  if (ascii.length > 253) throw new GuardError("INVALID_TARGET", "Domain exceeds 253 characters");

  const labels = ascii.split(".");
  if (labels.length < 2) {
    throw new GuardError("INVALID_TARGET", "Domain must contain at least one dot (e.g. example.com)");
  }
  for (const label of labels) {
    if (!LABEL.test(label)) {
      throw new GuardError("INVALID_TARGET", `Invalid DNS label: "${label}"`);
    }
  }

  const tld = labels[labels.length - 1]!;
  if (/^[0-9]+$/.test(tld) || /^0x[0-9a-f]*$/.test(tld)) {
    throw new GuardError("INVALID_TARGET", "Numeric top-level labels are not valid domains");
  }
  if (BLOCKED_TLDS.has(tld)) {
    throw new GuardError("INVALID_TARGET", `".${tld}" is a special-use or non-public TLD`);
  }
  return ascii;
}
