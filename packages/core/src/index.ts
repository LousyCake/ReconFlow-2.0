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
export {
  createSystemDnsClient,
  queryAll,
  DnsQueryError,
  type DnsClient,
  type DnsHealth,
  type DnsRecordSet,
  type RecordType,
  type QueryResult,
} from "./discovery/dns.js";
export { detectWildcard, matchesWildcard, type WildcardProfile } from "./discovery/wildcard.js";
export { DEFAULT_WORDLIST, fetchCrtSh, parseCrtShJson, type SourceResult } from "./discovery/sources.js";
export { findingKey, exposureScore, highestSeverity, severityRank, dedupeFindings } from "./model/findings.js";
export { redactSecrets, excerpt } from "./model/redact.js";
export { analyzeHeaders, header } from "./http/headers.js";
export { fingerprint, type Technology } from "./http/fingerprint.js";
export { EXPOSURE_CHECKS, detectCatchAll, runExposureChecks, detectErrorDisclosure, type CatchAllProfile } from "./http/exposure.js";
export { probeHttp, type HttpProfile, type EndpointSummary, type ProbeOptions } from "./http/probe.js";
export { inspectTls, tlsFindings, describeCertificate, type CertificateInfo, type TlsResult, type TlsOptions } from "./tls/inspect.js";
export {
  DEFAULT_PORTS,
  MAX_PORTS_PER_HOST,
  tcpProbe,
  scanPorts,
  portFindings,
  identifyBanner,
  type PortResult,
  type PortScanOptions,
} from "./ports/tcp.js";
export {
  discoverAssets,
  emailSecurityFindings,
  type DiscoveryOptions,
  type DiscoveredHost,
  type DiscoveryResult,
} from "./discovery/discover.js";
