<p align="center">
  <img src="docs/assets/header.svg" alt="ReconFlow: local-first attack surface intelligence for authorized security assessments" width="100%">
</p>

<p align="center">
  <a href="https://github.com/LousyCake/ReconFlow-2.0/releases/tag/v0.1.0-rc.1"><img alt="Release" src="https://img.shields.io/badge/release-v0.1.0--rc.1-35d0b0?style=flat-square"></a>
  <a href="https://github.com/LousyCake/ReconFlow-2.0/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/LousyCake/ReconFlow-2.0/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-8d95a1?style=flat-square"></a>
  <img alt="Node.js 22+" src="https://img.shields.io/badge/node-%E2%89%A522.12-8d95a1?style=flat-square">
</p>

<p align="center">
  <a href="#what-reconflow-is">Overview</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#features-in-depth">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#security-engineering">Security</a> ·
  <a href="#how-reconflow-compares">Comparison</a> ·
  <a href="#testing-and-quality">Quality</a> ·
  <a href="#documentation">Docs</a>
</p>

---

> [!IMPORTANT]
> **Only assess domains and infrastructure you own or are explicitly authorized in writing to test.**
> ReconFlow enforces the scope you declare, but you are responsible for that scope being legitimate.

## What ReconFlow is

**Attack surface management (ASM)** is the practice of continuously answering three questions
about an organization's internet-facing footprint: *what do we expose, what is wrong with it,
and what changed?* Forgotten subdomains, staging hosts, expiring certificates, exposed `.git`
directories and internet-facing databases are a common way into an environment, and they are
usually found by attackers before they show up in an asset register.

ReconFlow is a **self-hosted, local-first** tool for that job, scaled for one analyst or a
small team working on domains they are authorized to assess:

1. **Discovery.** It finds hosts under the authorized domains, using Certificate Transparency and a DNS wordlist.
2. **Verification.** It checks what those hosts expose, across HTTP, TLS, DNS mail policy and, optionally, TCP ports.
3. **Evidence.** It records each issue as a finding with severity, confidence, redacted evidence and remediation advice.
4. **Tracking.** It follows assets and findings across scans, so new, fixed and recurring issues stand out.
5. **Reporting.** It produces PDF, JSON and CSV reports for reviews and remediation tracking.

It runs on your workstation or in Docker. It needs no paid intelligence APIs or cloud account,
sends no telemetry, and binds to `127.0.0.1` by default.

**Who it is for:** security analysts and SOC teams building an external asset baseline,
infrastructure and cloud security engineers checking their own estate, and authorized testers
running a scoped assessment in a lab or engagement.

**Why local-first:** reconnaissance data (hostnames, exposures, internal addresses leaking into
public DNS) is sensitive. Keeping it on infrastructure you control avoids sending targets to a
third-party service and avoids per-asset licensing. It also makes the tool usable in isolated
labs and training environments.

### Typical use cases

| Use case | How ReconFlow supports it |
|---|---|
| Build an inventory of an organization's authorized internet-facing assets | Scopes with root domains + exclusions; hosts and services stored per scope with first/last seen |
| Discover subdomains and exposed services | CT log + wordlist discovery with wildcard filtering; opt-in TCP scan with banner identification |
| Detect TLS, header, cookie, SPF and DMARC weaknesses | Dedicated checks with conservative severities and evidence |
| Review findings by severity and confidence | Findings workspace with severity/status facets, grouping by check, evidence and remediation |
| Track new, resolved and recurring findings | Cross-scan deduplication, auto-resolution, regression reopening, scan-to-scan diff |
| Produce reports for reviews and remediation tracking | PDF deliverable, full JSON record, CSV for spreadsheets/ticketing |
| Assess in an isolated environment without paid APIs | Single-machine deployment; only DNS, crt.sh (optional) and the targets themselves are contacted |

### Screenshots

All screenshots show the running application scanning a **local lab target**: `*.localtest.me`
resolves to `127.0.0.1`, so the lab never leaves the machine. Nothing is mocked.

<p align="center"><img src="docs/screenshots/overview.png" alt="Overview dashboard" width="100%"></p>
<p align="center"><sub><b>Overview.</b> Open findings by severity, hosts ranked by exposure, recurring issues, changes since the previous scan, certificate expiry and per-scan trend.</sub></p>

<p align="center"><img src="docs/screenshots/findings.png" alt="Findings workspace" width="100%"></p>
<p align="center"><sub><b>Findings.</b> A confirmed <code>.env</code> exposure. The evidence shows the request, the response metadata and <i>variable names only</i>: secret values are never stored. Triage requires a justification.</sub></p>

<details>
<summary><b>More screenshots</b>: assets, scan detail, new scan, scopes, reports</summary>
<br>

<p align="center"><img src="docs/screenshots/assets.png" alt="Asset inventory" width="100%"></p>
<p align="center"><sub><b>Assets.</b> Hosts with their services nested underneath; detail pane with DNS records, HTTP endpoints, technologies (with evidence) and findings.</sub></p>

<p align="center"><img src="docs/screenshots/scan-detail.png" alt="Scan detail" width="100%"></p>
<p align="center"><sub><b>Scan detail.</b> Stage pipeline, result counters, findings by severity, and what changed compared with the previous scan.</sub></p>

<p align="center"><img src="docs/screenshots/new-scan.png" alt="New scan dialog" width="100%"></p>
<p align="center"><sub><b>New scan.</b> Module selection next to a plan of exactly what traffic each module sends, plus the authorization on record.</sub></p>

<p align="center"><img src="docs/screenshots/scopes.png" alt="Scopes" width="100%"></p>
<p align="center"><sub><b>Scopes.</b> The boundary is explicit: in scope, excluded, allowlisted private ranges, and limits that can never be overridden.</sub></p>

<p align="center"><img src="docs/screenshots/reports.png" alt="Reports" width="100%"></p>
<p align="center"><sub><b>Reports.</b> Each completed scan is a deliverable with a cover preview and PDF/JSON/CSV downloads.</sub></p>

</details>

## Quick start

### Prerequisites

| Deployment | Requirements |
|---|---|
| Docker (recommended) | Docker Desktop 4.x with the WSL 2 backend on Windows, or Docker Engine + Compose v2 on Linux |
| Native | Node.js **22.12+** and npm, on Windows, Linux or macOS |

```bash
git clone https://github.com/LousyCake/ReconFlow-2.0.git
cd ReconFlow-2.0
```

### Docker Compose

PostgreSQL 17 sits on an internal network, and the app is published on `127.0.0.1` only.

```powershell
# Windows PowerShell: create .env with a random database password (.env is git-ignored)
$pw = node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
Copy-Item .env.example .env
(Get-Content .env) -replace '^POSTGRES_PASSWORD=.*', "POSTGRES_PASSWORD=$pw" | Set-Content .env
docker compose up -d --build
```

```bash
# Linux / macOS
cp .env.example .env
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -base64 24 | tr '+/' '-_' | tr -d '=')/" .env
docker compose up -d --build
```

`docker compose ps` should show both services as `(healthy)`. Then open **http://127.0.0.1:8787**.

| Task | Command |
|---|---|
| Follow logs | `docker compose logs -f app` |
| Stop / start | `docker compose stop` / `docker compose start` |
| Remove containers (data volume is kept) | `docker compose down` |
| Upgrade after `git pull` (migrations run automatically) | `docker compose up -d --build` |
| Delete everything including data | `docker compose down -v` ⚠ |

If port 8787 is taken, set `RECONFLOW_PORT=8788` in `.env`.

### Native (Windows, Linux, macOS)

The native build uses an embedded PostgreSQL (PGlite) stored in `apps/server/data`.

```powershell
npm ci
npm run build    # builds the web UI
npm run dev      # API + scan worker on http://127.0.0.1:8787  (Ctrl+C to stop)
```

If scan notes report DNS failures (common when a VPN client leaves `127.0.0.1` as the system
resolver), set a resolver before starting:
- PowerShell: `$env:RECONFLOW_DNS_SERVERS="1.1.1.1"`
- bash: `export RECONFLOW_DNS_SERVERS=1.1.1.1`

### First scan

1. **Create the operator account.** First run only; the password must be at least 12 characters.
2. **Scopes → New scope.** Enter the root domains you are authorized to assess, any hosts to exclude, and an authorization statement (who approved it, plus a reference). Then confirm authorization.
3. **Scan this scope.** Choose modules. Port scanning is off by default, and the dialog lists the traffic each module will send.
4. **Watch progress** on the scan page. You can cancel at any time.
5. **Review results.** Use **Assets** for the inventory and **Findings** to triage with a justification. **Overview** shows posture and what changed.
6. **Export** from **Reports** or the scan page: PDF, JSON or CSV.

For a first real-world run, follow the staged [external validation procedure](docs/external-validation.md).

### Configuration

Everything is set through environment variables. All of them are documented in the
[operations guide](docs/operations.md). The ones you are most likely to need:

| Variable | Default | Purpose |
|---|---|---|
| `RECONFLOW_PORT` | `8787` | Listening port (Docker: host port bound on 127.0.0.1) |
| `DATABASE_URL` | unset | External PostgreSQL. If unset, the embedded database is used |
| `RECONFLOW_DATA_DIR` | `./data` | Embedded database location (native) |
| `RECONFLOW_DNS_SERVERS` | OS resolvers | Resolver IPs for discovery |
| `RECONFLOW_ALLOWED_HOSTS` | none | Extra Host names to serve, only behind a reverse proxy |
| `RECONFLOW_SESSION_HOURS` | `12` | Session lifetime |
| `LOG_LEVEL` | `info` | Structured JSON log level |

### Backup and restore

| Deployment | Backup | Restore |
|---|---|---|
| Docker Compose | `pg_dump` inside the container + `docker compose cp` (binary-safe on Windows) | `pg_restore`; verify into a scratch database first |
| Native | `npm run backup -w @reconflow/server -- <file>.tar.gz` (server stopped) | `npm run restore -w @reconflow/server -- <file>.tar.gz` (validated, previous data moved aside) |

Exact commands are in [operations → backup and recovery](docs/operations.md#backup-and-recovery).
Backups contain password hashes, so store them like secrets.

### Troubleshooting

| Symptom | Fix |
|---|---|
| `port is already allocated` (Docker) | Set `RECONFLOW_PORT` in `.env` |
| Scan notes: `DNS lookup(s) failed` | Set `RECONFLOW_DNS_SERVERS` |
| Hosts listed but "not probed" | They resolve to private or reserved addresses. Allowlist a lab range on the scope only if you own it |
| `421 Unrecognized Host header` | You opened the UI through a name other than `127.0.0.1`/`localhost`. Use those, or set `RECONFLOW_ALLOWED_HOSTS` behind a proxy |
| `Data directory … is in use` | Another server or the backup CLI holds the embedded-database lock. Stop it first |

More cases are covered in [operations → troubleshooting](docs/operations.md#troubleshooting).

## Features in depth

Each feature below covers **what** it does, **why** it matters, **how** it works, **what it
produces**, and its **limits**. Severities and confidence levels follow the
[risk model](docs/risk-model.md).

<details open>
<summary><b>Scope definition and authorization</b></summary>

- **What:** a scope names the root domains (each covering its subdomains), excluded hosts, optional lab CIDRs and the HTTP/TLS ports checks may use. It also carries a mandatory **authorization statement** that has to be confirmed again on every edit.
- **Why:** a reconnaissance tool can do harm if it wanders out of bounds. Writing the boundary and its authorization down is the first control.
- **How:** domains pass through the same `parseDomain`/scope code that the scanner enforces at every hop.
  - Domains are normalized to lowercase and IDN punycode.
  - URLs, IP literals, numeric/hex host tricks and special-use TLDs are rejected.
  - Lab CIDRs may be no broader than /16 (IPv4) or /48 (IPv6).
  - Cloud metadata ranges can never be allowlisted.
- **Produces:** the scope record; its authorization text is printed on every report. Scope changes are audit-logged.
- **Limits:** ReconFlow cannot verify that the authorization statement is true. That remains the operator's responsibility.

</details>

<details>
<summary><b>DNS and subdomain discovery</b></summary>

- **What:** candidate hosts come from Certificate Transparency logs (crt.sh) and a built-in wordlist of 74 common service names. In-scope CNAME targets are followed.
- **Why:** an organization's real footprint is usually larger than its asset register. CT logs list every certificate ever issued for a name.
- **How:**
  - Candidates are resolved with bounded concurrency.
  - All hosts get A/AAAA/CNAME lookups; root domains also get MX/NS/TXT.
  - If the system resolver is unreachable, addresses fall back to the OS resolver and the failure is reported.
- **Produces:** assets with status, source and records:
  - **Statuses:** `discovered` (seen but not resolving), `resolved`, `verified` (a service answered) or `inferred` (explained only by a wildcard).
  - **Sources:** CT log, wordlist, CNAME or scope root.
  - **Records and relations:** DNS records plus `cname`/`mx`/`ns`/`resolves_to` relations.
  - **Finding:** public DNS answers that leak RFC 1918 or ULA addresses are reported as a *Low* finding.
- **Limits:**
  - Passive coverage comes from crt.sh alone. Tools such as Amass and Subfinder aggregate many more sources.
  - The wordlist is deliberately small.
  - The default `maxHosts` limit is 500.

</details>

<details>
<summary><b>Wildcard DNS detection</b></summary>

- **What:** detects zones that answer for any name.
- **Why:** without this, every guessed name looks like a real host and floods the inventory with false assets.
- **How:**
  - Three random labels (`rf-<random hex>`) are resolved per root zone.
  - A wordlist name whose answer is fully explained by the wildcard's addresses or CNAMEs is discarded.
  - CT-sourced names that match the wildcard are kept but marked `inferred`, and are not probed.
- **Produces:** a `dns.wildcard-record` (Info) finding and notes on the scan.
- **Limits:** wildcards that answer with rotating or varying records may not be fully explained by three probes.

</details>

<details>
<summary><b>Asset inventory and relationships</b></summary>

- **What:** a per-scope inventory of domains, subdomains and services (`host:port`), with first-seen and last-seen times, sources, DNS records, HTTP endpoints, technologies, certificates and banners.
- **Why:** findings need context. Knowing what a host is and how long it has existed is as important as knowing what is wrong with it.
- **How:**
  - Assets are unique per scope, kind and value.
  - Each scan records which assets it observed (`scan_assets`). That is what makes "new" and "disappeared" comparisons possible.
  - The UI groups services under their host.
- **Produces:** the Assets workspace with a detail pane, plus asset sections in reports.
- **Limits:** no graph visualization of relationships. They are listed per asset.

</details>

<details>
<summary><b>Controlled port and service discovery, banner detection</b></summary>

- **What:** an opt-in TCP connect scan of an operator-chosen port list (27 common ports by default, at most 100) on each live host.
- **Why:** internet-facing databases, RDP, SMB, Docker APIs and Redis are frequent causes of compromise and data leaks.
- **How:**
  - Each host is scanned at its validated address only.
  - The scan uses a connect timeout plus a short wait for banners the service sends **unprompted**.
  - No payloads, credentials or protocol probes are sent.
  - Banners identify SSH, FTP, SMTP, POP3, IMAP, MySQL and VNC.
- **Produces:** service assets, and `port.risky-service-exposed` findings with **firm** confidence (reachability is proven, exploitability is not):
  - **Critical:** Docker API.
  - **High:** databases, RDP, SMB, Telnet, VNC, Redis, Elasticsearch.
  - **Medium:** FTP, Memcached.
- **Limits:**
  - TCP connect only: no UDP, no SYN scanning and no version detection beyond passive banners.
  - Nmap is far more capable.

</details>

<details>
<summary><b>HTTP technology fingerprinting</b></summary>

- **What:** identifies web servers, CDNs, platforms, languages, frameworks, CMSs and some applications.
- **Why:** technology context helps prioritise and route findings to the right owner.
- **How:** about 30 rules match response headers, cookies and markup (for example `server: nginx/1.18.0`, `PHPSESSID`, `__NEXT_DATA__`, the WordPress generator tag). Each match records the version when it is observable, a confidence level and the **exact evidence**.
- **Produces:** technologies per asset with confidence and evidence.
- **Limits:**
  - Rule coverage is intentionally small.
  - Versions are informational only: ReconFlow does **not** map versions to CVEs, because doing so without patch-level information produces false claims.

</details>

<details>
<summary><b>TLS certificate inspection</b></summary>

- **What:** a TLS handshake on port 443 per HTTPS host.
- **Why:** expired, untrusted or mismatched certificates break clients and train users to click through warnings. Legacy protocols weaken transport security.
- **How:**
  - The handshake goes to the validated IP with SNI set to the hostname.
  - Trust is evaluated against the system store, and hostname matching uses Node's `checkServerIdentity`.
  - Two extra handshakes test acceptance of TLS 1.0 and 1.1.
- **Produces:** certificate details (subject, issuer, SANs, validity, key, protocol, SHA-256 fingerprint) and findings:
  - **High:** expired certificate.
  - **Medium:** expiring within 14 days, hostname mismatch, untrusted or self-signed, RSA key under 2048 bits, TLS 1.0/1.1 accepted.
  - **Low:** expiring within 30 days.
- **Limits:**
  - No cipher-suite enumeration.
  - Port 443 only.
  - Testing legacy protocols depends on what the local OpenSSL allows.

</details>

<details>
<summary><b>HTTP security headers, redirects and error disclosure</b></summary>

- **What:** checks HSTS (presence and max-age), CSP, framing protection, `X-Content-Type-Options`, version-disclosure headers, HTTP→HTTPS redirection and verbose error pages.
- **Why:** these are common, cheap-to-fix hardening gaps, and verbose errors leak internals.
- **How:**
  - Severities are conservative: a missing header is never rated above *Low*.
  - Error disclosure uses 8 signatures (Python, Django, Laravel, PHP, Node.js, Java, ASP.NET, SQL errors), checked against the root page and a random non-existent path.
- **Produces:**
  - **Low:** `http.hsts-missing`, `http.csp-missing`, `http.clickjacking-protection-missing`.
  - **Medium / Low:** `http.no-https` (Medium) and `http.no-https-redirect` (Low).
  - **Medium:** `http.error-disclosure`.
  - **Info:** `http.version-disclosure`.
- **Limits:** only the root page is analysed. There is no crawling.

</details>

<details>
<summary><b>Cookie security analysis</b></summary>

- **What:** checks `Secure`, `HttpOnly` and `SameSite` on cookies set over HTTPS.
- **Why:** missing flags expose sessions to interception, script access and cross-site requests.
- **How:** `Set-Cookie` attributes are parsed. Cookie **values are never stored**, only names.
- **Produces:** `http.cookie-flags` findings, *Low* if `Secure` is missing and *Info* otherwise, with **firm** confidence (not every cookie is sensitive).
- **Limits:** only cookies set by the root response are checked.

</details>

<details>
<summary><b>Exposed-file checks and catch-all detection</b></summary>

- **What:** probes 9 well-known sensitive paths: `/.git/HEAD`, `/.git/config`, `/.env`, `/backup.sql`, `/backup.zip`, `/phpinfo.php`, `/server-status`, `/actuator/env` and `/.DS_Store`.
- **Why:** these exposures regularly leak source code, credentials and data.
- **How:** an HTTP 200 alone is **never** treated as a finding.
  - The response content must match a signature: `ref: refs/heads/` for `.git/HEAD`, ZIP magic bytes, two or more `KEY=` lines in a non-HTML `.env`, SQL dump markers, `propertySources` JSON and so on.
  - Redirects (for example to a login page) are ignored.
  - Each host is first sent a random path. If it answers 200 to everything (a catch-all or SPA), any response identical to that baseline is discarded.
  - At most 16 KiB of the body is read.
- **Produces:**
  - **High, confirmed:** `.git`, `.env`, SQL dump, backup archive, Spring actuator.
  - **Medium:** phpinfo and server-status.
  - **Low:** `.DS_Store`.
  - **Evidence:** request line, response metadata and a minimal excerpt. For `.env`, only **variable names** are recorded.
- **Limits:** a fixed, small path list. Nuclei's template library covers vastly more exposures.

</details>

<details>
<summary><b>SPF and DMARC analysis</b></summary>

- **What:** evaluates SPF (missing, multiple records, `+all`) and DMARC (missing, `p=none`) on each root domain.
- **Why:** weak email authentication makes spoofing your domain easy.
- **How:** reads TXT records on the root and on `_dmarc.<root>`. Severity is higher when the domain has MX records. If a TXT lookup **fails**, the check is skipped rather than reported as "missing". That prevents a class of false positives.
- **Produces:** `email.*` findings with RFC references.
- **Limits:** no DKIM selector discovery, and no parsing of full SPF include chains.

</details>

<details>
<summary><b>Findings, severity, confidence and evidence</b></summary>

- **What:** each finding has a check ID, title, severity (`critical` to `info`), confidence (`confirmed` / `firm` / `tentative`), affected asset and location, detection method, description, remediation, references and evidence.
- **Why:** analysts need to know how sure the tool is, not just how bad the issue would be.
- **How:** evidence is truncated at collection time, then passed through redaction:
  - JWTs, cloud access keys, common token formats, private keys, URL credentials and `KEY=VALUE` values are masked.
  - Reports reuse the stored, redacted evidence.
- **Produces:** the Findings workspace with list and by-check views, and a detail pane showing evidence, remediation and detection metadata.
- **Limits:** no CVSS scoring and no CVE correlation.

</details>

<details>
<summary><b>Risk scoring</b></summary>

- **What:** a transparent 0–100 exposure score per scan: `min(100, Σ weight(severity) × factor(confidence))`.
  - **Weights:** critical 40, high 20, medium 8, low 2, info 0.
  - **Confidence factors:** confirmed 1.0, firm 0.8, tentative 0.4.
- **Why:** a simple, explainable prioritization aid for comparing scans.
- **Produces:** the score shown on the scan page and in reports.
- **Limits:** the score saturates at 100 once there are a few high-severity findings, and it is not a measure of business risk. The Overview therefore leads with severity counts and the host-exposure matrix rather than the score.

</details>

<details>
<summary><b>Scan history, comparisons, triage and resolution tracking</b></summary>

- **What:** findings are **deduplicated** across scans by `sha256(check, asset, location)`.
  - A finding not seen again is auto-resolved.
  - A finding that reappears is reopened with a note.
  - Operator decisions (`accepted_risk`, `false_positive`) are preserved across scans.
- **Why:** without memory across scans, every run produces the same wall of issues. With it, the work becomes managing *changes*.
- **How:**
  - Auto-resolution applies only to findings owned by modules that ran, on assets the scan covered.
  - The scan diff compares only modules that ran in **both** scans, and states which modules were not compared.
  - Closing a finding requires a justification, which is recorded in the audit log.
- **Produces:** "vs. previous scan" counters, new and no-longer-detected lists, new and disappeared assets, occurrence counts, and first-seen and last-seen times.
- **Limits:** no due dates, assignees or ticketing integration.

</details>

<details>
<summary><b>Scan queue, progress, cancellation and retries</b></summary>

- **What:** a durable job queue in PostgreSQL that a worker inside the server process drains.
- **Why:** scans take minutes. They must survive restarts, must not run twice for the same scope, and must be cancellable.
- **How:**
  - Jobs are claimed with `FOR UPDATE SKIP LOCKED` under a 60-second lease.
  - Every 2 seconds the worker renews the lease and checks for cancellation.
  - A partial unique index allows one active job per scope.
  - Failed scans retry with backoff, for at most 2 attempts.
  - Expired leases (a crashed process) are requeued or failed.
  - Progress is written at most once per second.
- **Produces:** live progress and stage in the UI, cancel and re-run actions, and attempt and error details.
- **Limits:** one worker per process, and scans run one at a time per instance.

</details>

<details>
<summary><b>PDF, JSON and CSV reports</b></summary>

- **What:** each completed scan can be exported in three formats:
  - **PDF:** cover, authorization, summary, methodology, findings with evidence and remediation, assets, limitations.
  - **JSON:** the complete redacted record.
  - **CSV:** one row per finding.
- **Why:** assessments end with a deliverable, and remediation is often tracked in spreadsheets or tickets.
- **How:**
  - Reports are generated on the server with standard PDF fonts, so no external assets are needed.
  - CSV cells starting with `= + - @` and similar characters are neutralized against formula injection.
  - Exports are audit-logged and served with `Cache-Control: no-store`.
- **Limits:** no custom templates or branding.

</details>

<details>
<summary><b>Authentication, audit log and user isolation</b></summary>

- **What:** an operator account created on first run, cookie sessions, an audit log of security-relevant actions, and per-owner data isolation.
- **How:**
  - **Passwords:** hashed with scrypt (N=2^17, r=8, p=1) and at least 12 characters.
  - **Sessions:** the token is 32 random bytes, stored only as its SHA-256 hash, in an HttpOnly cookie with SameSite=Strict.
  - **CSRF:** every state-changing request needs a per-session CSRF token.
  - **Rate limits:** login, setup and password change are rate-limited.
  - **Logins:** unknown usernames trigger the same hashing work as wrong passwords and return the identical error.
  - **Password change:** signs out every other session.
  - **Data isolation:** every query is filtered by owner. Tests insert a second user and verify they cannot read or modify the first user's scopes, scans or findings.
  - **Audit log:** records sign-ins and failures, scope, scan and settings changes, triage decisions and report exports.
- **Limits:**
  - The UI exposes a single operator account; there is no user management or RBAC.
  - The audit log is stored in the same database and is not tamper-proof.

</details>

<details>
<summary><b>Backup, restore and deployment</b></summary>

- **Native:**
  - The embedded PGlite database is protected by a data-directory lock that the server and the backup CLI share.
  - The lock records host and PID and is heartbeated, so it also holds across containers sharing a volume.
  - Backup produces a gzip archive with mode 0600.
  - Restore validates the archive in memory before replacing anything, and moves the previous data aside.
- **Docker:** `pg_dump` / `pg_restore` with the database volume preserved by `docker compose down`. Both procedures were tested end to end, including a restore into a scratch database that was compared with the live one.
- **Deployment:** see [Architecture → deployment](#deployment-and-network-boundaries).

</details>

## Architecture

<p align="center"><img src="docs/diagrams/system-architecture.svg" alt="System architecture diagram" width="720"></p>

ReconFlow is a TypeScript monorepo that runs as **one Node.js process**:

| Layer | Implementation |
|---|---|
| Frontend | `apps/web`: React 19 + Vite + Tailwind single-page app, served by the API |
| Backend API | `apps/server`: Fastify with zod validation, cookie sessions, helmet CSP and owner-scoped routes |
| Scanning engine | `packages/core`: discovery, HTTP probe, exposure checks, fingerprinting, TLS, TCP and the network guard. It has no database or web-server code |
| Workers and queue | An in-process scan worker draining a PostgreSQL job table with leases |
| Persistence | `packages/db`: Drizzle schema and SQL migrations on PostgreSQL 17 (Docker) or embedded PGlite (native) |
| Reporting | Server-side PDF (pdfkit), JSON and CSV from stored, redacted data |

### Scan lifecycle

<p align="center"><img src="docs/diagrams/scan-lifecycle.svg" alt="Scan lifecycle diagram" width="520"></p>

The lifecycle runs:
1. A scope with a confirmed authorization.
2. A scan and job created together.
3. Duplicate check, then the worker claims the job.
4. **Discovery**, followed by an IP-policy gate: hosts with any non-public address are inventoried but not probed.
5. Optional **HTTP**, **TLS** and **TCP** stages.
6. Incremental persistence and deduplication.
7. Auto-resolution and statistics.

Errors retry with backoff, cancellation is honoured within about 2 seconds, and crashed scans are recovered through lease expiry.

### Deployment and network boundaries

<p align="center"><img src="docs/diagrams/deployment-architecture.svg" alt="Deployment architecture diagram" width="100%"></p>

| | Native | Docker Compose |
|---|---|---|
| Listening | `127.0.0.1:8787`; non-loopback binds are refused unless `RECONFLOW_ALLOW_REMOTE=true` | Host publishes **only** `127.0.0.1:${RECONFLOW_PORT}`; the container listens internally |
| Database | Embedded PGlite + heartbeated lock file | `postgres:17.6-alpine` on an `internal: true` network with **no published port**; volume `reconflow_db-data` |
| App container | n/a | Non-root `node`, read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, 1 GiB / 2 CPU / 256 PIDs |
| Secrets | none required | `POSTGRES_PASSWORD` from a git-ignored `.env`; no secrets are baked into the image |

### Data flow and trust boundaries

<p align="center"><img src="docs/diagrams/data-flow.svg" alt="Data flow diagram" width="100%"></p>

Two kinds of input cross trust boundaries:
- **Authenticated operator input**, validated with zod and the scanner's own domain and CIDR rules.
- **Untrusted network data:** DNS answers, HTTP bodies, certificates and banners. This is size-limited at collection and redacted before it is stored as evidence.

More detail in [docs/architecture.md](docs/architecture.md).

## Security engineering

A reconnaissance tool is, by design, an engine that makes requests to addresses it was given.
ReconFlow's design treats **containing that engine** as the primary security requirement.

<p align="center"><img src="docs/diagrams/network-security-flow.svg" alt="Network security flow diagram" width="560"></p>

| Control | Implementation | Status |
|---|---|---|
| **Scope enforcement** | Every outbound HTTP, TLS and TCP connection checks the host against the scope (label-boundary suffix match, exclusions, ports, schemes); URLs with embedded credentials are refused | Implemented, tested |
| **IP validation and blocking** | A host is refused if **any** resolved address is private, loopback, link-local, CGNAT, ULA, multicast, documentation, benchmarking or reserved. IPv4 embedded in IPv6 (mapped, NAT64, 6to4) is unwrapped before checking. Cloud metadata (`169.254.0.0/16`, `fd00:ec2::254`) and `0.0.0.0/8` are hard-denied even when allowlisted | Implemented, tested |
| **DNS rebinding defence (scanner)** | Each URL is resolved and validated **once**; the socket connects through a pinned lookup that returns the validated IP, so a second DNS answer cannot redirect the connection. Tests assert the resolver is called exactly once per hop | Implemented, tested |
| **Redirect re-validation** | Redirects are followed manually (max 5); every `Location` re-enters the full check (scheme, credentials, port, scope, address) | Implemented, tested |
| **Timeouts and size limits** | Per-request chain timeout; body cap 16–64 KiB; ≤ 100 ports per host; `maxHosts` 500 by default; request body limit 256 KiB | Implemented |
| **Host-header validation (UI/API)** | Requests whose `Host` is not a loopback name (or listed in `RECONFLOW_ALLOWED_HOSTS`) get **421**. This blocks DNS-rebinding attacks against the local UI, for example a hostile page completing first-run setup | Implemented, tested |
| **Authentication** | scrypt; hashed session tokens; HttpOnly + SameSite=Strict cookies; same hashing work and same error for unknown users; other sessions revoked on password change | Implemented, tested |
| **CSRF protection** | Per-session token required on every state-changing request; cross-origin requests rejected by an Origin check | Implemented, tested |
| **Rate limiting** | API budget 600/min; login 10/min, setup 5/min, password change 5/min. Static UI files are excluded so tabs cannot lock out the UI | Implemented, tested |
| **User-scoped access** | Every query filtered by owner; non-UUID IDs return 404; cross-user access tested | Implemented, tested |
| **Secret redaction** | Evidence truncated and redacted; `.env` variable names only; cookie values never stored; logs redact cookies and CSRF headers | Implemented, tested |
| **Browser hardening** | CSP `default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`; React escaping; no inline scripts | Implemented |
| **Container hardening and isolation** | As in the deployment table; a scan pointed at the database container's address was verified to be inventoried but never contacted | Implemented, verified on a running stack |
| **Supply chain** | Lockfile; CI actions pinned to commit SHAs; gitleaks pinned by checksum; Dependabot configured | Implemented |

**Remaining limitations** (also listed in the [threat model](docs/threat-model.md)):
- The audit log is not tamper-proof.
- Only the first validated address of a host is probed; other A/AAAA records are inventoried but not contacted.
- Explicitly allowlisting `127.0.0.0/8` (or the address ReconFlow runs on) lets scans reach ReconFlow itself.
- Anyone with access to the local Docker daemon can read the database password with `docker inspect`.
- The scanner trusts the operator: there is no multi-tenant isolation in the UI.

## How ReconFlow compares

ReconFlow is a **focused, self-contained assessment tool**. It does not replace mature discovery
frameworks, vulnerability scanners or enterprise ASM platforms; it overlaps with parts of each.
The table summarises the vendors' and projects' own documentation, linked below.
"ReconFlow" entries describe this repository.

| | ReconFlow | [OWASP Amass](https://github.com/owasp-amass/amass) | [Subfinder](https://github.com/projectdiscovery/subfinder) | [Nuclei](https://github.com/projectdiscovery/nuclei) | [Greenbone CE](https://greenbone.github.io/docs/latest/) | [Intruder](https://www.intruder.io/) | [Qualys CSAM / EASM](https://www.qualys.com/apps/external-attack-surface-management/) |
|---|---|---|---|---|---|---|---|
| **Primary purpose** | Scoped external exposure assessment with inventory and finding lifecycle | Attack-surface mapping and asset discovery | Fast passive subdomain enumeration | Template-based vulnerability and misconfiguration scanning | Network vulnerability scanning and management | Commercial vulnerability scanning and ASM service | Enterprise asset inventory with external ASM |
| **Discovery** | CT logs (crt.sh) + small wordlist + CNAME following | Many passive and active techniques and data sources | Many passive sources | None (targets supplied) | Host and port discovery within given ranges | Continuous discovery of internet-facing assets | Discovery with attribution and confidence scoring |
| **Vulnerability depth** | Small, curated check set (headers, TLS, 9 exposure signatures, risky ports, SPF/DMARC) | Not a vulnerability scanner | Not a vulnerability scanner | Large community template library | Large maintained feed of vulnerability tests | Broad, vendor-maintained checks | Integrated vulnerability scanning and risk scoring |
| **Asset monitoring** | History and diffs per scan (manual or on-demand scans) | Asset database across runs | Per-run output | Per-run output | Scheduled scans | Continuous monitoring and alerting | Continuous monitoring, alerts, CMDB integration |
| **Reporting** | Built-in UI + PDF/JSON/CSV | Text/graph output, database | Text/JSON | Text/JSON/Markdown and other exports | Built-in web UI and reports | Hosted dashboard and reports | Hosted dashboards and reports |
| **Deployment** | Local: native Node or Docker Compose | CLI | CLI | CLI | Self-hosted container stack | SaaS | SaaS |
| **External APIs** | None required (crt.sh optional, no key) | Optional credentialed data sources configured in `datasources.yaml` | Optional API keys in `provider-config.yaml` for keyed sources | None required | Feed downloads | N/A (hosted) | N/A (hosted) |
| **Cost / licence** | Free, MIT | Free, open source | Free, open source (MIT) | Free, open source (MIT) | Free Community Edition; commercial editions exist | Commercial subscription | Commercial subscription |
| **Intended users** | Analysts and engineers assessing their own or authorized domains, labs | Recon and red teams, ASM practitioners | Recon and bug-bounty workflows | Security engineers, bug-bounty, AppSec | Vulnerability-management teams | SMB to mid-size security teams | Enterprise security and IT |

**Where other tools are clearly stronger:**
- Discovery breadth: Amass and Subfinder.
- Breadth of vulnerability checks: Nuclei's template library, Greenbone's vulnerability-test feed and the commercial scanners.
- Continuous monitoring, alerting, integrations and scale: Intruder and Qualys.
- Maturity and community: all of them.

**What ReconFlow offers in that landscape:**
- **Self-contained:** discovery, verification, inventory, finding lifecycle and reporting in one application.
- **Local and free:** it runs locally with no mandatory paid API or cloud service.
- **Evidence-first:** checks are designed to avoid false positives (content signatures, catch-all baselines, wildcard filtering, no CVE guessing) and to keep sensitive evidence minimal.
- **Engineered for authorized, contained use:** scope and authorization records, plus SSRF and DNS-rebinding hardening of the scanner itself.

A practical combination: use Amass or Subfinder for wide discovery, then bring authorized roots
into ReconFlow scopes for verification and tracking, and use Nuclei or Greenbone for deep
vulnerability testing.

<sub>Sources:
[Amass data sources](https://owasp-amass.github.io/docs/configuration/data_sources) ·
[Subfinder](https://github.com/projectdiscovery/subfinder) ·
[Nuclei](https://github.com/projectdiscovery/nuclei) ·
[Nuclei templates](https://github.com/projectdiscovery/nuclei-templates) ·
[Greenbone Community containers](https://greenbone.github.io/docs/latest/22.4/container/index.html) ·
[Intruder](https://www.intruder.io/) ·
[Qualys EASM](https://www.qualys.com/apps/external-attack-surface-management/) ·
[Qualys CSAM EASM docs](https://docs.qualys.com/en/csam/latest/inventory/sensors/easm.htm).
Capability summaries reflect those pages as of December 2026; check them for current details.</sub>

## Testing and quality

Release candidate **v0.1.0-rc.1**. Results verified locally:

| Check | Result |
|---|---|
| Unit and integration tests, Windows (Node 24) | **244 passed** (12 files) |
| Same suite on Linux (`docker build --target test .`) | **all 12 test files passed** |
| TypeScript typecheck (4 packages) | clean |
| Production builds (UI bundle, server bundle, Docker image) | succeed |
| Browser end-to-end checks (Playwright + Chrome), native and Docker | **14/14** each |
| Accessibility (axe-core, WCAG 2 A/AA + best practice) at 1920, 1600 and 1366 px | **0 violations** |
| `npm audit` (all and production dependencies) | **0 vulnerabilities** |
| gitleaks (working tree and full git history) | clean |

What the tests exercise:
- **Real components:** local HTTP, TLS and TCP servers and a real PostgreSQL engine (in-memory PGlite).
- **Scanner containment:** SSRF encodings, redirects to cloud metadata, DNS rebinding.
- **Web security:** auth bypass, CSRF, cross-origin requests, cross-user access, Host-header rebinding, rate limits.
- **Accuracy:** catch-all false positives, wildcard DNS, SPF/DMARC with failed lookups.
- **Data handling:** secret values never persisted; CSV formula injection.
- **Job lifecycle:** duplicate jobs, cancellation, crash recovery, the cross-container data lock.

GitHub Actions runs typecheck, tests, builds, `npm audit`, a full-history gitleaks scan and a
Docker build plus smoke test on every push. The badge above shows the current status.

```bash
npm run check                    # typecheck + tests
docker build --target test .     # the same on Linux
```

## Limitations and roadmap

**Current limitations:**
- **Single operator:** the UI has one account and no RBAC; the data model is already per-owner.
- **No scheduling:** scans run on demand only, with no alerting.
- **Shallow checks by design:** no authenticated scanning, crawling, CVE matching or exploitation.
- **Narrow discovery:** passive discovery uses crt.sh only, and the wordlist is small.
- **Limited probing:**
  - Ports: TCP connect with passive banners only.
  - TLS: port 443 only.
  - Hosts: one address per host is probed.
- **Saturating score:** the exposure score is a coarse prioritization aid.
- **Not yet field-tested:** validated against local lab targets only. The [external validation procedure](docs/external-validation.md) has not yet been run against a real domain.

**Roadmap:** none committed for this release candidate. Changes will be listed in the [changelog](CHANGELOG.md).

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/architecture.md) | Components, lifecycle, deployment, data model |
| [Diagrams](docs/diagrams) | [System](docs/diagrams/system-architecture.svg) · [Scan lifecycle](docs/diagrams/scan-lifecycle.svg) · [Network security](docs/diagrams/network-security-flow.svg) · [Deployment](docs/diagrams/deployment-architecture.svg) · [Data flow](docs/diagrams/data-flow.svg), with editable `.mmd` sources |
| [Threat model](docs/threat-model.md) | Threats, mitigations and the tests that verify them |
| [Risk model](docs/risk-model.md) | Severity, confidence, false-positive controls, scoring |
| [Operations](docs/operations.md) | Configuration, backup and recovery, upgrades, troubleshooting |
| [External validation](docs/external-validation.md) | Staged procedure for a first authorized real-world scan |
| [Responsible use](docs/responsible-use.md) | What ReconFlow sends and the rules for using it |
| [Screenshots](docs/screenshots) | Genuine captures from the running application |
| [Security policy](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) | |

## Responsible use

ReconFlow is built for defenders and authorized testers. **Only scan assets you own or have
explicit written permission to assess**, and respect exclusions and program rules (many bug
bounty programs restrict automated scanning). Every scope records an authorization statement,
and that statement is printed on each report. See [docs/responsible-use.md](docs/responsible-use.md).

## License

[MIT](LICENSE) © LousyCake
