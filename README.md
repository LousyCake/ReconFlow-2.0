# ReconFlow

**Local-first attack surface intelligence for authorized security assessments.**

ReconFlow discovers the internet-facing assets of domains you are authorized to assess, tracks
them across scans, and reports evidence-backed exposures: misconfigured HTTP services, exposed
sensitive files, TLS problems, risky open ports and weak email authentication. It runs entirely
on your machine. It needs no paid APIs or cloud services and sends no telemetry.

> **Status: v0.1.0-rc.1.** Verified on Windows 11 (native, Node 22/24) and Docker Desktop
> (Linux containers). Not yet validated against a live third-party-hosted domain; see
> [Known limitations](#known-limitations).

![Overview: exposure posture, hosts by severity, recurring issues, scan-to-scan changes](docs/screenshots/overview.png)

## Contents

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) ·
[Architecture](#architecture) · [Security design](#security-design) · [Testing](#testing) ·
[Known limitations](#known-limitations) · [Responsible use](#responsible-use)

## Features

| Area | What it does |
|---|---|
| **Discovery** | Certificate Transparency (crt.sh), DNS wordlist (74 names), wildcard-DNS detection, CNAME following, A/AAAA/CNAME/MX/NS/TXT records, asset relationships |
| **Exposure checks** | Security headers, cookie flags, HTTP→HTTPS redirect and verbose error pages. Sensitive-file checks (`.git`, `.env`, SQL dumps, backup archives, phpinfo, Spring actuator, server-status, `.DS_Store`) require a **content signature**, not just HTTP 200, and are compared against a catch-all baseline |
| **TLS** | Expiry, chain trust, hostname match, key size, acceptance of TLS 1.0/1.1 |
| **Ports** | Opt-in TCP connect scan (≤ 100 ports) with passive banner identification and no payloads |
| **Email** | SPF and DMARC posture (skipped, not guessed, when DNS lookups fail) |
| **Fingerprinting** | ~30 evidence-based rules (headers, cookies, markup), each with confidence and the observed evidence |
| **Findings** | Severity + confidence, redacted evidence, remediation. Deduplicated across scans, auto-resolved when fixed, reopened on regression. Triage requires a justification |
| **Scans** | PostgreSQL-backed job queue, live progress, cancel, re-run, crash recovery, duplicate-scan prevention, scan-to-scan diff |
| **Reports** | PDF, JSON and CSV with scope, authorization statement, methodology, findings, assets and limitations |

## Screenshots

All screenshots come from the running application scanning a local lab target (`*.localtest.me`
resolves to 127.0.0.1). No mock data.

| Findings workspace with evidence and triage | Hierarchical asset inventory |
|---|---|
| ![Findings](docs/screenshots/findings.png) | ![Assets](docs/screenshots/assets.png) |
| **Scan detail: stage pipeline and changes** | **Scopes: explicit boundary and authorization record** |
| ![Scan detail](docs/screenshots/scan-detail.png) | ![Scopes](docs/screenshots/scopes.png) |
| **New scan: modules and the traffic each one sends** | **Reports as deliverables** |
| ![New scan](docs/screenshots/new-scan.png) | ![Reports](docs/screenshots/reports.png) |

## Quick start

### Option A: Docker Compose (recommended)

Requires Docker Desktop (WSL 2 backend on Windows) or Docker Engine with Compose v2.

```powershell
# Windows PowerShell: create .env with a random database password (.env is git-ignored)
$pw = node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
Copy-Item .env.example .env
(Get-Content .env) -replace '^POSTGRES_PASSWORD=.*', "POSTGRES_PASSWORD=$pw" | Set-Content .env

docker compose up -d --build
docker compose ps          # both services: (healthy)
```

```bash
# macOS / Linux
cp .env.example .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -base64 24 | tr '+/' '-_' | tr -d '=')/" .env
docker compose up -d --build
```

Open **http://127.0.0.1:8787** and create the operator account.

| Command | Effect |
|---|---|
| `docker compose logs -f app` | Structured JSON logs (cookies and CSRF headers redacted) |
| `docker compose restart` | Restart; sessions and data are kept |
| `docker compose down` | Remove containers; the `reconflow_db-data` volume is **kept** |
| `docker compose up -d --build` | Upgrade; migrations run automatically |
| `docker compose down -v` | ⚠ Also deletes the database volume |

If port 8787 is in use, set `RECONFLOW_PORT=8788` in `.env`.

### Option B: native (Windows, Linux, macOS)

Requires Node.js 22.12+. Uses an embedded PostgreSQL (PGlite) in `apps/server/data`.

```powershell
npm ci
npm run build      # build the web UI (served by the API server)
npm run dev        # API + scan worker on http://127.0.0.1:8787
```

If scan notes report DNS failures (common when a VPN client leaves `127.0.0.1` as the system
resolver), set a resolver first: `$env:RECONFLOW_DNS_SERVERS="1.1.1.1"` (PowerShell) or
`export RECONFLOW_DNS_SERVERS=1.1.1.1`.

A single-container mode, backups and every setting are covered in [docs/operations.md](docs/operations.md).

## Architecture

![System architecture](docs/diagrams/system-architecture.svg)

A single Node.js process runs the Fastify API, serves the React UI and runs the scan worker,
backed by PostgreSQL (Docker) or embedded PGlite (native). Every outbound connection from the
scanning engine passes the network guard.

| Diagram | |
|---|---|
| [Scan lifecycle](docs/diagrams/scan-lifecycle.svg) | Scope authorization → discovery → HTTP/TLS/ports → findings → scoring → persistence, including failure paths |
| [Network security flow](docs/diagrams/network-security-flow.svg) | SSRF and DNS-rebinding protections for every outbound request |
| [Deployment architecture](docs/diagrams/deployment-architecture.svg) | Native vs Docker: ports, networks, volumes, database isolation |
| [Data flow](docs/diagrams/data-flow.svg) | Inputs, stores, outputs and trust boundaries |

Details: [docs/architecture.md](docs/architecture.md). Editable Mermaid sources: [docs/diagrams](docs/diagrams).

## Security design

ReconFlow is an SSRF engine by design, so containment is the core of the architecture:

- **Scope enforcement.** Only declared root domains (and their subdomains) are contacted, minus exclusions. IP literals, special-use TLDs and numeric host tricks are rejected.
- **IP policy.**
  - A host is skipped if *any* resolved address is private, loopback, link-local, CGNAT, multicast, documentation or reserved. IPv4 embedded in IPv6 (mapped, NAT64, 6to4) is unwrapped before checking.
  - Cloud metadata ranges can never be allowlisted.
- **DNS-rebinding defence.** Connections go to the already-validated IP through a pinned lookup. Redirects are re-validated hop by hop (max 5).
- **Evidence minimization.** Bodies are capped, and evidence is redacted. Exposed `.env` files are recorded by variable name only.
- **Application security.**
  - Login: scrypt passwords, hashed session tokens, SameSite=Strict cookies, rate limiting.
  - Requests: per-session CSRF tokens, Origin checks, and a Host-header allowlist against DNS rebinding of the UI.
  - Data: owner-scoped queries, a strict CSP and an audit log.
- **Deployment.**
  - Native: loopback-only binding.
  - Docker: published on `127.0.0.1` only; non-root, read-only container with all capabilities dropped; the database is on an internal network with no published port.

Threats, mitigations and the tests that verify them: [docs/threat-model.md](docs/threat-model.md).
How severity and confidence are assigned: [docs/risk-model.md](docs/risk-model.md).

## Testing

```bash
npm run check                    # typecheck all packages + test suite
docker build --target test .     # the same on Linux
```

Results for this release candidate:

| Check | Result |
|---|---|
| Unit + integration tests (Windows and Linux) | **244 passed** across 12 files |
| Browser end-to-end checks (Playwright + Chrome, native and Docker) | **14/14** |
| Accessibility (axe-core, WCAG 2 A/AA + best practices, 1920/1600/1366) | **0 violations** |
| `npm audit` (all and production dependencies) | **0 vulnerabilities** |
| gitleaks (working tree and full history) | clean |

The tests exercise real behaviour against real components:
- **Servers:** local HTTP/TLS/TCP servers.
- **Database:** a real PostgreSQL engine (in-memory PGlite).
- **Coverage:**
  - SSRF encodings and redirects to cloud metadata
  - DNS rebinding (asserted by resolver call counts)
  - auth bypass, CSRF and cross-user access
  - Host-header rebinding of the UI
  - catch-all false positives and wildcard DNS
  - secret values never being persisted
  - duplicate jobs, cancellation and crash recovery
  - CSV formula injection and the cross-container data lock

## Known limitations

- Single operator account; the data model and authorization checks are already per-owner.
- No authenticated scanning, crawling, CVE matching or exploitation (by design).
- Port scanning is TCP connect with passive banners only.
- Validated against local lab targets only; the [external validation procedure](docs/external-validation.md) has not yet been run against a real domain.
- Passive discovery depends on crt.sh availability; failures are reported in scan notes.

## Responsible use

Only scan assets you own or are explicitly authorized in writing to assess. Every scope requires
an authorization statement, and that statement is printed on every report. ReconFlow enforces
the declared scope technically, but **you** are responsible for that scope being legitimate.
See [docs/responsible-use.md](docs/responsible-use.md).

## Documentation

| | |
|---|---|
| [Architecture](docs/architecture.md) | Components, data flow, deployment, data model |
| [Operations](docs/operations.md) | Configuration, backup and restore, upgrades, troubleshooting |
| [Threat model](docs/threat-model.md) | Threats, mitigations and the tests that verify them |
| [Risk model](docs/risk-model.md) | Severity, confidence, false-positive controls |
| [External validation](docs/external-validation.md) | Procedure for a first authorized real-world scan |
| [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) | |

## License

[MIT](LICENSE)
