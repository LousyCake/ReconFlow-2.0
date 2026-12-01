export { GuardError, type GuardErrorCode } from "./net/errors.js";
export { checkAddress, parseCidrs, type AddressPolicy, type AddressVerdict } from "./net/ip-policy.js";
export { parseDomain } from "./net/target.js";
export {
  normalizeScope,
  isHostInScope,
  assertHostInScope,
  type Scope,
  type NormalizedScope,
} from "./net/scope.js";
export {
  resolveAndValidate,
  systemResolver,
  type Resolver,
  type ResolvedAddress,
  type ValidatedResolution,
} from "./net/resolve.js";
export { safeFetch, type SafeFetchOptions, type SafeFetchResult, type RedirectHop } from "./net/safe-fetch.js";
export * from "./model/types.js";
export { mapLimit, throwIfCancelled, sleep } from "./util/concurrency.js";
export { createSystemDnsClient, queryAll, type DnsClient, type DnsRecordSet, type RecordType } from "./discovery/dns.js";
export { detectWildcard, matchesWildcard, type WildcardProfile } from "./discovery/wildcard.js";
export { DEFAULT_WORDLIST, fetchCrtSh, parseCrtShJson, type SourceResult } from "./discovery/sources.js";
export {
  discoverAssets,
  emailSecurityFindings,
  type DiscoveryOptions,
  type DiscoveredHost,
  type DiscoveryResult,
} from "./discovery/discover.js";
