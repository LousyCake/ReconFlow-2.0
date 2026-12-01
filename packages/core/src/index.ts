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
