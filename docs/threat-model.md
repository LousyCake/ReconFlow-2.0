# Threat Model

Status: living document. Covers what is implemented; planned components are marked.

## System context

ReconFlow is a single-operator, local-first tool. The operator defines a **scope** (root
domains, optional lab CIDRs, allowed ports) and ReconFlow makes outbound DNS and HTTP
requests to assets inside that scope.

```
Operator ──(browser, 127.0.0.1)──> Web UI / API ──> Job queue ──> Worker ──> Internet targets
                                       │                             │
                                       └──────── PostgreSQL ─────────┘
```
(API, queue, worker and database are planned; the network guard below is implemented.)

## Assets to protect

| Asset | Why it matters |
|---|---|
| The operator's network position | A scanner is an SSRF engine by design; it must not become a pivot into the operator's LAN, the host itself or cloud metadata services. |
| Third parties outside scope | Scanning unauthorized targets is harmful and may be illegal. |
| Collected evidence | May contain sensitive data from targets; must be minimized and redacted. |
| Operator credentials/session | Access to the UI controls what gets scanned. |

## Trust boundaries and key threats

| # | Threat | Mitigation | Status |
|---|---|---|---|
| T1 | Target input like `127.0.0.1`, `2130706433`, `0x7f.1`, `localhost`, `*.local` reaches internal services | `parseDomain` accepts only bare public-style domain names; IP literals and special-use TLDs rejected | Implemented + tested |
| T2 | In-scope hostname resolves to a private/loopback/metadata address | `resolveAndValidate` requires **every** resolved address to pass `checkAddress` (IANA special-purpose ranges; IPv4 embedded in IPv6 is unwrapped) | Implemented + tested |
| T3 | DNS rebinding: validated at check time, different IP at connect time | `safeFetch` connects through a pinned `lookup` returning the already-validated IP; no second resolution per hop | Implemented + tested |
| T4 | Open redirect to internal address, other scheme, other port or out-of-scope host | Redirects followed manually (max 5); every hop re-validated for scheme, credentials, port, scope and address | Implemented + tested |
| T5 | Lab allowlist abused to reach metadata endpoints | Hard-deny list (169.254.0.0/16, fd00:ec2::254, multicast, 0.0.0.0/8, ...) cannot be overridden | Implemented + tested |
| T6 | Huge or slow responses exhaust memory/time | Body capped (default 64 KiB) and discarded beyond cap; overall timeout per request chain | Implemented + tested |
| T7 | Scope confusion (`evilexample.com`, `example.com.evil.net`) | Label-boundary suffix match on normalized names | Implemented + tested |
| T8 | Unauthenticated access to API / cross-user data | Planned: local auth (Argon2id), sessions, CSRF protection, per-owner authorization checks | Planned |
| T9 | Services exposed to LAN | Planned: Compose binds all ports to 127.0.0.1 | Planned |
| T10 | Secrets committed to the repo | `.gitignore`, custom gitleaks rule, CI full-history scan | Implemented |

## Known limitations

- The operator allowlist can intentionally permit private ranges (for lab work). Allowlisting
  `127.0.0.0/8` permits scanning services on the ReconFlow host itself; the UI must warn about this.
- Only the first validated address is used for connection; dual-stack fallback is not attempted.
- TLS certificate validation uses Node defaults; scanning hosts with invalid certificates will
  fail until a dedicated TLS-inspection probe is implemented.
