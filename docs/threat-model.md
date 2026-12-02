# Threat Model

## System context

ReconFlow is a single-operator, local-first tool. The operator defines a **scope** (root
domains, exclusions, optional lab CIDRs, allowed HTTP ports) with an authorization statement,
and ReconFlow makes outbound DNS, HTTP, TLS and TCP connections to assets inside that scope.

**Trust boundaries:**
1. Browser ↔ API (localhost)
2. API/worker ↔ database
3. Worker ↔ internet targets and passive sources (untrusted responses)
4. Operator input (scopes, filters, triage notes)

## Assets to protect

| Asset | Why it matters |
|---|---|
| Operator's network position | A scanner is an SSRF engine by design; it must not pivot into the LAN, the host or cloud metadata. |
| Third parties outside scope | Scanning unauthorized targets is harmful and may be illegal. |
| Collected evidence | May contain target secrets; must be minimized and redacted. |
| Operator account and session | Controls what gets scanned. |
| Database | Inventory and findings are sensitive reconnaissance data. |

## Threats and mitigations

| # | Threat | Mitigation | Verified by |
|---|---|---|---|
| T1 | Target input such as `127.0.0.1`, `2130706433`, `0x7f.1`, `localhost` or `*.internal` reaches internal services | `parseDomain` accepts only bare domains; IP literals, numeric TLDs and special-use TLDs are rejected; scopes are validated server-side with the same code | `target-scope.test.ts`, `api-security.test.ts` |
| T2 | In-scope name resolves to a private, loopback or metadata address | Every resolved address must pass `checkAddress` (IANA special-purpose registries; IPv4-mapped, NAT64 and 6to4 are unwrapped); hosts with any blocked address are inventoried but never probed | `ip-policy.test.ts`, `scan-lifecycle.test.ts` |
| T3 | DNS rebinding between check and connect | Connections use a pinned `lookup` that returns the validated IP; one resolution per hop | `safe-fetch.test.ts` (resolver call count) |
| T4 | Redirect to an internal address, another scheme or port, embedded credentials, or an out-of-scope host | Manual redirect handling (max 5); every hop re-validated | `safe-fetch.test.ts` |
| T5 | Lab allowlist abused to reach metadata | Hard-deny ranges (169.254/16, fd00:ec2::254, 0/8, multicast, reserved) override the allowlist; allowlists broader than /16 (IPv4) or /48 (IPv6) are rejected | `ip-policy.test.ts`, `api-security.test.ts` |
| T6 | Huge or slow responses exhaust resources | Body cap (16–64 KiB per probe); chain timeout; concurrency, host count (≤5000) and port count (≤100) limits; request body limit 256 KiB; container memory/CPU/PID limits | `safe-fetch.test.ts`, `tls-ports.test.ts` |
| T7 | Scope confusion (`evilexample.com`, `example.com.evil.net`) | Label-boundary suffix match on normalized names | `target-scope.test.ts` |
| T8 | Unauthenticated or cross-user access (IDOR) | All `/api/*` except auth/health require a session; every query is filtered by `owner_id`; non-UUID ids return 404 | `api-security.test.ts` |
| T9 | CSRF / cross-origin actions | SameSite=Strict HttpOnly cookie, per-session CSRF token header on all state-changing requests, Origin check | `api-security.test.ts` |
| T10 | Credential attacks | scrypt (N=2^17, r=8, p=1); constant work for unknown users; login rate limit (10/min); 12-character minimum; sessions invalidated on password change | `api-security.test.ts` |
| T11 | Secrets in evidence or reports | `.env` exposure stores variable names only; `redactSecrets` masks JWTs, cloud keys, tokens, URL credentials and KEY=VALUE values; reports reuse stored, redacted evidence | `http-probe.test.ts`, `model.test.ts`, `scan-lifecycle.test.ts` |
| T12 | CSV formula injection in exports | Cells starting with `= + - @ \t \r` are prefixed with `'` | `reports.test.ts` |
| T13 | Service exposed to the LAN | Server refuses non-loopback bind by default; Compose publishes on 127.0.0.1 only; DB on an internal network | `config.ts`, `docker-compose.yml` |
| T14 | XSS in UI from hostile target data | React escaping, no `dangerouslySetInnerHTML`; CSP `script-src 'self'`; `frame-ancestors 'none'` | `api-security.test.ts` (headers) |
| T15 | Secrets committed to the repository | `.gitignore`, custom gitleaks rule, CI full-history scan | CI |
| T16 | Concurrent access corrupting the embedded DB | Data-directory lock shared by server and backup/restore CLI; records host + pid and is heartbeated, so it holds across containers sharing a volume (separate PID namespaces) | `config-lock.test.ts`; verified with two containers on one volume |
| T18 | DNS rebinding against the ReconFlow UI/API (a hostile page rebinds its domain to 127.0.0.1 and calls the API same-origin, e.g. to complete first-run setup) | Requests whose `Host` is not a loopback name or listed in `RECONFLOW_ALLOWED_HOSTS` are rejected with 421 before routing | `api-security.test.ts`; verified on native and Docker |
| T17 | Container breakout / lateral movement from the scanner | Non-root user, read-only rootfs, all capabilities dropped, no-new-privileges, resource limits; DB on an internal network with no published port; SSRF guard blocks the DB container's address | Verified on a running Compose stack |

## Residual risks and limitations

- Allowlisting `127.0.0.0/8` lets scans reach services on the ReconFlow host itself; the UI warns
  about allowlisted ranges, but the operator is trusted.
- Only the first validated address of a host is probed; other A/AAAA records are inventoried, not probed.
- TLS inspection disables verification **only** to read certificate details; trust decisions use the system store.
- The audit log is stored in the same database the operator controls; it is not tamper-proof.
- Single-user today: a second user would currently see anonymous audit entries (failed logins).
