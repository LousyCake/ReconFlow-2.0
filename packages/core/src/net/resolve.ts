import { lookup } from "node:dns/promises";
import { GuardError } from "./errors.js";
import { checkAddress, type AddressPolicy, type AddressVerdict } from "./ip-policy.js";

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

/** Injectable so tests can simulate DNS rebinding and wildcard behaviour. */
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemResolver: Resolver = async (hostname) => {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }));
};

export interface ValidatedResolution {
  hostname: string;
  addresses: ResolvedAddress[];
  verdicts: AddressVerdict[];
}

/**
 * Resolve a hostname and require EVERY returned address to pass the address policy.
 * Rejecting mixed answers (public + private) closes a common rebinding/round-robin trick.
 * Callers must connect only to the returned addresses (see safeFetch) and never re-resolve.
 */
export async function resolveAndValidate(
  hostname: string,
  policy: AddressPolicy,
  resolver: Resolver = systemResolver,
): Promise<ValidatedResolution> {
  let addresses: ResolvedAddress[];
  try {
    addresses = await resolver(hostname);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      throw new GuardError("DNS_NO_RECORDS", `No DNS records for ${hostname}`, { cause: err });
    }
    throw new GuardError("DNS_FAILURE", `DNS resolution failed for ${hostname}`, { cause: err });
  }
  if (addresses.length === 0) {
    throw new GuardError("DNS_NO_RECORDS", `No DNS records for ${hostname}`);
  }

  const verdicts = addresses.map((a) => checkAddress(a.address, policy));
  const blocked = verdicts.find((v) => !v.allowed);
  if (blocked) {
    throw new GuardError(
      "BLOCKED_ADDRESS",
      `${hostname} resolves to a disallowed address ${blocked.address}: ${blocked.reason}`,
    );
  }
  return { hostname, addresses, verdicts };
}
