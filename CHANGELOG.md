# Changelog

## 0.1.0-rc.1 (release candidate)

First release candidate of ReconFlow 2.0, a local-first rebuild of the original hosted prototype.

### Features
- **Discovery:** Certificate Transparency, DNS wordlist, wildcard-DNS detection, CNAME following, DNS records, SPF/DMARC posture.
- **Exposure checks:** HTTP exposure checks with content-signature validation and catch-all baselines; security headers and cookie flags; verbose error detection.
- **TLS and ports:** TLS certificate and protocol inspection; opt-in TCP connect scan with passive banners.
- **Findings:** evidence-based fingerprinting; findings with severity, confidence, redacted evidence and remediation; cross-scan dedupe, auto-resolve, regression reopening and justified triage.
- **Scans:** PostgreSQL-backed job queue with leases, retries, cancellation, crash recovery and duplicate prevention; scan-to-scan diff.
- **Reports:** PDF, JSON and CSV.
- **UI and deployment:** React dashboard (overview, assets, findings, scans, scopes, reports, settings); Docker Compose and native deployment; backup/restore tooling.

### Security
- **Scanner containment:** scope enforcement; IP policy with hard-deny metadata ranges; pinned-DNS connections; redirect re-validation.
- **Web application:** scrypt, hashed sessions, CSRF tokens, Origin and Host-header checks, rate limiting, CSP, audit log.
- **Deployment:** loopback-only binding by default; hardened container and isolated database network.

### Fixed during RC hardening
- **Host header:** unrecognized Host headers are now rejected (DNS-rebinding protection for the UI/API).
- **Embedded-database lock:** honoured across containers sharing a volume (PID namespaces).
- **Scan diff:** no longer reports results of modules that ran in only one scan as fixed or disappeared.
- **Discovery:** resilient to an unreachable system resolver; SPF/DMARC are not reported when TXT lookups fail.
- **Static serving:** survives UI rebuilds without a restart.
- **Dependencies:** upgraded for published advisories (drizzle-orm, @fastify/static, vitest, happy-dom).
