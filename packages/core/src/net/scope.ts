import { GuardError } from "./errors.js";
import { parseCidrs } from "./ip-policy.js";
import { parseDomain } from "./target.js";

/**
 * The set of assets an operator is authorized to assess. Everything outside it is refused.
 */
export interface Scope {
  /** Apex domains; each also covers its subdomains. */
  rootDomains: readonly string[];
  /** Hostnames inside the root domains that must not be touched. */
  excludedHosts?: readonly string[];
  /** Private ranges explicitly authorized (lab networks). Empty by default. */
  allowedCidrs?: readonly string[];
  /** TCP ports HTTP probes may use. Defaults to 80 and 443. */
  allowedPorts?: readonly number[];
}

export interface NormalizedScope {
  rootDomains: string[];
  excludedHosts: Set<string>;
  allowedCidrs: string[];
  allowedPorts: Set<number>;
}

export function normalizeScope(scope: Scope): NormalizedScope {
  if (!scope.rootDomains?.length) {
    throw new GuardError("INVALID_TARGET", "Scope must contain at least one root domain");
  }
  const ports = scope.allowedPorts?.length ? scope.allowedPorts : [80, 443];
  for (const p of ports) {
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      throw new GuardError("INVALID_TARGET", `Invalid port in scope: ${p}`);
    }
  }
  const allowedCidrs = [...(scope.allowedCidrs ?? [])];
  parseCidrs(allowedCidrs); // validate eagerly
  return {
    rootDomains: [...new Set(scope.rootDomains.map(parseDomain))],
    excludedHosts: new Set((scope.excludedHosts ?? []).map(parseDomain)),
    allowedCidrs,
    allowedPorts: new Set(ports),
  };
}

/** True if `hostname` equals a root domain or is a subdomain of one (label-boundary match). */
export function isHostInScope(hostname: string, scope: NormalizedScope): boolean {
  let host: string;
  try {
    host = parseDomain(hostname);
  } catch {
    return false;
  }
  if (scope.excludedHosts.has(host)) return false;
  return scope.rootDomains.some((root) => host === root || host.endsWith(`.${root}`));
}

export function assertHostInScope(hostname: string, scope: NormalizedScope): string {
  if (!isHostInScope(hostname, scope)) {
    throw new GuardError("OUT_OF_SCOPE", `Host is outside the authorized scope: ${hostname}`);
  }
  return parseDomain(hostname);
}
