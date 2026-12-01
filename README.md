# ReconFlow

**Local-first attack surface intelligence for authorized security assessments.**

ReconFlow discovers the internet-facing assets of domains you are authorized to assess,
inventories them over time, and reports evidence-backed exposures: misconfigured HTTP
services, exposed sensitive files, TLS problems, risky open ports and weak email
authentication. It runs entirely on your machine: no paid APIs, no cloud services, no telemetry.

> Status: **v0.1, pre-release.** Built and tested on Windows 11 (Node 22/24). Docker Compose
> deployment is provided and built in CI; see [Known limitations](#known-limitations).

## Features

| Area | What it does |
|---|---|
| **Discovery** | Certificate Transparency (crt.sh), DNS wordlist, wildcard-DNS detection, CNAME following, A/AAAA/CNAME/MX/NS/TXT records, asset relationships |
| **Exposure checks** | Security headers, cookie flags, HTTPâ†’HTTPS redirect, verbose error pages, and sensitive-file checks (`.git`, `.env`, SQL dumps, backups, phpinfo, actuator, server-status) that require **content signatures**, not just HTTP 200 |
| **TLS** | Expiry, chain trust, hostname match, key size, TLS 1.0/1.1 acceptance |
| **Ports** | Opt-in TCP connect scan with passive banner identification (no payloads) |
| **Email** | SPF and DMARC posture |
| **Fingerprinting** | ~30 evidence-based rules (server headers, cookies, markup) with confidence and the observed evidence |
| **Findings** | Severity + confidence, redacted evidence, remediation, dedupe across scans, auto-resolve when fixed, reopen on regression, triage with mandatory justification |
| **Scans** | Postgres-backed job queue, live progress, cancel, re-run, crash recovery, duplicate-scan prevention, scan-to-scan diff |
| **Reports** | PDF, JSON and CSV with scope, authorization statement, methodology, findings, assets and limitations |
| **Security** | Scope enforcement, SSRF guard with DNS-rebinding protection, scrypt passwords, CSRF tokens, strict CSP, rate limiting, audit log, localhost-only binding |

## Quick start

### Option A: native (no Docker)

Requires Node.js 22.12+. Uses an embedded PostgreSQL (PGlite) stored in `apps/server/data`.

```bash
npm ci
npm run build      # builds the web UI (served automatically by the API server)
npm run dev        # API + worker on 127.0.0.1:8787
```

Open http://127.0.0.1:8787 and create the operator account.

For UI development with hot reload run `npm run dev` and `npm run dev:web` together, then open http://127.0.0.1:5173.

### Option B: Docker Compose (PostgreSQL)

```bash
cp .env.example .env                # set POSTGRES_PASSWORD
docker compose up -d --build
```

Open http://127.0.0.1:8787. The database has no published port and sits on an internal network.

## How it works

```mermaid
flowchart LR
  UI[React UI] -->|cookie session + CSRF| API[Fastify API]
  API --> DB[(PostgreSQL)]
  API -->|enqueue| Q[(jobs table)]
  W[Scan worker] -->|claim: FOR UPDATE SKIP LOCKED| Q
  W --> G{{"@reconflow/core\nscope + SSRF guard"}}
  G -->|DNS| R[Resolvers / crt.sh]
  G -->|HTTP / TLS / TCP| T[Authorized targets]
  W -->|assets, findings| DB
```

Every outbound connection goes through `@reconflow/core`. It validates the host against the
scope, resolves it, rejects the host if **any** address is private, loopback, link-local,
metadata or reserved, connects to the **already-validated IP** so there is no second DNS
lookup to rebind, and re-validates every redirect hop.

More detail: [architecture](docs/architecture.md) Â· [threat model](docs/threat-model.md) Â·
[risk model](docs/risk-model.md) Â· [operations](docs/operations.md) Â· [responsible use](docs/responsible-use.md)

## Testing

```bash
npm run check        # typecheck all packages + 232 tests
```

The tests run against real servers and a real PostgreSQL engine (in-memory PGlite), not mocks of the database:

- **SSRF:** encoded IPs, IPv4 embedded in IPv6, redirects to cloud metadata, DNS rebinding (verified by resolver call counts and pinned connections), out-of-scope hosts, blocked ports and schemes
- **Auth:** bypass attempts, forged sessions, CSRF, cross-origin requests, cross-user access to scopes, scans and findings, rate limiting
- **Scanning:** catch-all false positives, wildcard DNS, `.env` values never persisted, dedupe, auto-resolve, regression reopening
- **Jobs:** duplicate prevention, cancellation, crash recovery via expired leases, retry exhaustion
- **Reports:** CSV formula injection; JSON, CSV and PDF exports contain no secrets
- **UI:** every page renders API data; filters, triage, scope authorization and scan creation send correct requests

## Known limitations

- Single operator account today (the schema and authorization checks are already per-owner).
- No authenticated scanning, crawling, vulnerability-version matching or exploitation, by design.
- Port scanning is TCP connect only, with passive banners.
- The Docker image is built and smoke-tested in CI; the development machine did not have Docker available.
- Passive discovery depends on crt.sh availability; failures are reported, not hidden.

## Responsible use

Only scan assets you own or are explicitly authorized in writing to assess. Each scope
requires an authorization statement that is stored with every report. ReconFlow enforces
the declared scope technically, but **you** are responsible for that scope being legitimate.

## License

[MIT](LICENSE)
