import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { GuardError } from "./errors.js";

type Addr = ipaddr.IPv4 | ipaddr.IPv6;
type Cidr = [Addr, number];

interface Range {
  cidr: string;
  label: string;
}

/**
 * Never reachable, even if the operator allowlists a covering range.
 * Cloud metadata endpoints are the classic SSRF prize, so they are pinned here.
 */
const HARD_DENY: Range[] = [
  { cidr: "0.0.0.0/8", label: "this-network" },
  { cidr: "169.254.0.0/16", label: "link-local (incl. cloud metadata)" },
  { cidr: "224.0.0.0/4", label: "multicast" },
  { cidr: "240.0.0.0/4", label: "reserved/broadcast" },
  { cidr: "::/128", label: "unspecified" },
  { cidr: "fe80::/10", label: "link-local" },
  { cidr: "ff00::/8", label: "multicast" },
  { cidr: "fd00:ec2::254/128", label: "AWS IMDS (IPv6)" },
];

/** Denied by default; an operator may explicitly allowlist (e.g. a private lab network). */
const DEFAULT_DENY: Range[] = [
  { cidr: "10.0.0.0/8", label: "private" },
  { cidr: "100.64.0.0/10", label: "carrier-grade NAT" },
  { cidr: "127.0.0.0/8", label: "loopback" },
  { cidr: "172.16.0.0/12", label: "private" },
  { cidr: "192.0.0.0/24", label: "IETF protocol assignments" },
  { cidr: "192.0.2.0/24", label: "documentation (TEST-NET-1)" },
  { cidr: "192.88.99.0/24", label: "6to4 relay anycast" },
  { cidr: "192.168.0.0/16", label: "private" },
  { cidr: "198.18.0.0/15", label: "benchmarking" },
  { cidr: "198.51.100.0/24", label: "documentation (TEST-NET-2)" },
  { cidr: "203.0.113.0/24", label: "documentation (TEST-NET-3)" },
  { cidr: "::1/128", label: "loopback" },
  { cidr: "::/96", label: "IPv4-compatible (deprecated)" },
  { cidr: "64:ff9b:1::/48", label: "local-use NAT64" },
  { cidr: "100::/64", label: "discard-only" },
  { cidr: "2001::/23", label: "IETF protocol assignments (incl. Teredo)" },
  { cidr: "2001:db8::/32", label: "documentation" },
  { cidr: "3fff::/20", label: "documentation" },
  { cidr: "5f00::/16", label: "SRv6 SIDs" },
  { cidr: "fc00::/7", label: "unique local" },
  { cidr: "fec0::/10", label: "site-local (deprecated)" },
];

const GLOBAL_UNICAST_V6 = ipaddr.parseCIDR("2000::/3");

const compile = (ranges: Range[]) =>
  ranges.map((r) => ({ ...r, parsed: ipaddr.parseCIDR(r.cidr) as Cidr }));

const HARD = compile(HARD_DENY);
const SOFT = compile(DEFAULT_DENY);

export interface AddressPolicy {
  /** CIDRs the operator has explicitly authorized (e.g. "192.168.56.0/24" for a lab). */
  allowedCidrs?: readonly string[];
}

export interface AddressVerdict {
  allowed: boolean;
  address: string;
  /** The address actually evaluated (differs when an IPv4 address is embedded in IPv6). */
  effectiveAddress: string;
  /** True only when the address was permitted because of the operator allowlist. */
  matchedAllowlist: boolean;
  reason: string;
}

function inRange(addr: Addr, cidr: Cidr): boolean {
  return addr.kind() === cidr[0].kind() && addr.match(cidr);
}

/**
 * IPv6 forms that carry an IPv4 address are judged by that IPv4 address,
 * otherwise `::ffff:127.0.0.1` or `64:ff9b::7f00:1` would bypass the IPv4 rules.
 */
function unwrapEmbeddedIPv4(addr: Addr): Addr {
  if (addr.kind() !== "ipv6") return addr;
  const v6 = addr as ipaddr.IPv6;
  if (v6.isIPv4MappedAddress()) return v6.toIPv4Address();
  const p = v6.parts;
  const word = (hi: number, lo: number) =>
    new ipaddr.IPv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
  // NAT64 well-known prefix 64:ff9b::/96
  if (inRange(v6, ipaddr.parseCIDR("64:ff9b::/96") as Cidr)) return word(p[6]!, p[7]!);
  // 6to4 2002:V4HI:V4LO::/48
  if (inRange(v6, ipaddr.parseCIDR("2002::/16") as Cidr)) return word(p[1]!, p[2]!);
  return addr;
}

/** Parse operator-supplied CIDRs once; invalid entries are rejected loudly. */
export function parseCidrs(cidrs: readonly string[] = []): Cidr[] {
  return cidrs.map((c) => {
    try {
      return ipaddr.parseCIDR(c.trim()) as Cidr;
    } catch {
      throw new GuardError("INVALID_TARGET", `Invalid CIDR in allowlist: ${c}`);
    }
  });
}

/**
 * Decide whether a connection to `address` is permitted.
 * Only canonical IP literals are accepted (as returned by DNS); anything else is denied.
 */
export function checkAddress(address: string, policy: AddressPolicy = {}): AddressVerdict {
  const deny = (effective: string, reason: string): AddressVerdict => ({
    allowed: false,
    address,
    effectiveAddress: effective,
    matchedAllowlist: false,
    reason,
  });

  if (isIP(address) === 0) return deny(address, "not a valid IP address");
  const parsed = ipaddr.parse(address);
  const effective = unwrapEmbeddedIPv4(parsed);
  const effStr = effective.toString();
  const candidates = effective === parsed ? [parsed] : [parsed, effective];

  for (const c of candidates) {
    const hard = HARD.find((r) => inRange(c, r.parsed));
    if (hard) return deny(effStr, `blocked range: ${hard.label} (${hard.cidr})`);
  }

  const allow = parseCidrs(policy.allowedCidrs);
  if (allow.some((cidr) => inRange(effective, cidr))) {
    return {
      allowed: true,
      address,
      effectiveAddress: effStr,
      matchedAllowlist: true,
      reason: "operator allowlist",
    };
  }

  for (const c of candidates) {
    const soft = SOFT.find((r) => inRange(c, r.parsed));
    if (soft) return deny(effStr, `blocked range: ${soft.label} (${soft.cidr})`);
  }

  if (effective.kind() === "ipv6" && !inRange(effective, GLOBAL_UNICAST_V6 as Cidr)) {
    return deny(effStr, "IPv6 address outside global unicast 2000::/3");
  }

  return {
    allowed: true,
    address,
    effectiveAddress: effStr,
    matchedAllowlist: false,
    reason: "public address",
  };
}
