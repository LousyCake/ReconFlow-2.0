# ReconFlow

**Local-first attack surface intelligence for authorized security assessments.**

ReconFlow discovers the internet-facing assets of domains you are authorized to assess,
inventories them over time, and reports evidence-backed exposures: misconfigured HTTP
services, exposed sensitive files, TLS problems, risky open ports and weak email
authentication. It runs entirely on your machine: no paid APIs, no cloud services, no telemetry.

> Status: **v0.1, pre-release.** Built and tested on Windows 11 (Node 22/24) and in Docker
> (Linux containers); see [Known limitations](#known-limitations).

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

### Option B: Docker Compose (PostgreSQL), recommended

Requires Docker Desktop (WSL 2 backend on Windows) or Docker Engine with Compose v2.
Verified on Docker Desktop 4.101 / Engine 29.10 / Compose 5.8.

1. Create `.env` with a random database password (the file is git-ignored):

   ```powershell
   # Windows PowerShell
   $pw = node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
   Copy-Item .env.example .env
   (Get-Content .env) -replace '^POSTGRES_PASSWORD=.*', "POSTGRES_PASSWORD=$pw" | Set-Content .env
   ```

   ```bash
   # macOS / Linux
   cp .env.example .env
   sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -base64 24 | tr '+/' '-_' | tr -d '=')/" .env
   ```

2. Build and start:

   ```bash
   docker compose up -d --build
   docker compose ps            # both services should report (healthy)
   ```

3. Open http://127.0.0.1:8787 (or the `RECONFLOW_PORT` you set) and create the operator account.

| Command | Effect |
|---|---|
| `docker compose logs -f app` | Structured JSON logs (cookies and CSRF headers redacted) |
| `docker compose restart` | Restart; sessions and data are kept |
| `docker compose down` | Stop and remove containers; **the `reconflow_db-data` volume is kept** |
| `docker compose up -d --build` | Upgrade after pulling new code; migrations run automatically |
| `docker compose down -v` | ⚠ Also deletes the database volume |

What the deployment guarantees (each item was checked on a running stack):

- The app is published on **127.0.0.1 only**; it is unreachable from the LAN.
- PostgreSQL has **no published port** and sits on an `internal` network with no internet access.
- The app container runs as `node` (UID 1000) with a read-only root filesystem, all Linux
  capabilities dropped, `no-new-privileges`, and memory, CPU and PID limits.
- No secrets are baked into the image; the database password comes only from `.env`.
- Scans run from the container with the same SSRF guard: a target name resolving to the
  database container's address is inventoried but never probed.

If port 8787 is already used (for example by a native instance), set `RECONFLOW_PORT=8788` in `.env`.
If scan notes report DNS failures, set `RECONFLOW_DNS_SERVERS=1.1.1.1` (or your resolver) in `.env`.

Backup and restore: see [operations](docs/operations.md#backup-and-recovery).

### Option C: single container (embedded database)

```bash
docker build -t reconflow:local .
docker run -d --name reconflow -p 127.0.0.1:8787:8787 \
  -e RECONFLOW_HOST=0.0.0.0 -e RECONFLOW_ALLOW_REMOTE=true \
  -v reconflow-data:/data --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges reconflow:local
```

`RECONFLOW_HOST=0.0.0.0` is needed *inside* the container so the published port works; exposure
is limited by `-p 127.0.0.1:…`. Never publish with `-p 8787:8787`, which binds every host interface.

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
- The Docker deployment was verified locally on Docker Desktop (Windows, WSL 2); other hosts are covered by CI.
- Passive discovery depends on crt.sh availability; failures are reported, not hidden.

## Responsible use

Only scan assets you own or are explicitly authorized in writing to assess. Each scope
requires an authorization statement that is stored with every report. ReconFlow enforces
the declared scope technically, but **you** are responsible for that scope being legitimate.

## License

[MIT](LICENSE)
