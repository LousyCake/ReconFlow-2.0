# Architecture

Diagram sources live in [`docs/diagrams/`](diagrams) as editable Mermaid (`.mmd`) files with
pre-rendered SVGs next to them. Every element shown is implemented; optional modules are drawn
with dashed lines. To re-render after editing, see [diagrams/README.md](diagrams/README.md).

## 1. System architecture

![System architecture](diagrams/system-architecture.svg)

ReconFlow is a single Node.js process: the Fastify API also serves the React UI and runs the
scan worker. All network access from scanning code goes through the network guard in
`packages/core`.

| Package | Responsibility |
|---|---|
| `packages/core` | Scanning engine (discovery, HTTP probe, exposure checks, fingerprinting, TLS, TCP) and the network guard. No database or HTTP-server code. |
| `packages/db` | Drizzle schema, SQL migrations, connection factory (embedded PGlite or external PostgreSQL). |
| `apps/server` | Fastify API, authentication, job queue, worker, scan runner, reports, backup CLI. |
| `apps/web` | React single-page app, served by the API in production. |

## 2. Scan lifecycle

![Scan lifecycle](diagrams/scan-lifecycle.svg)

- **Duplicate prevention:** a partial unique index on `jobs(dedupe_key) WHERE status IN ('queued','running')` allows one active scan per scope.
- **Claiming:** `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)` with a 60 s lease, renewed every 2 s together with a cancellation check.
- **Recovery:** leases that expire (process crash) are requeued, or the scan is failed after 2 attempts.
- **Findings identity:** `sha256(checkId, asset, location)` per scope. Re-detection refreshes `last_seen`, a resolved finding that reappears is reopened, and `accepted_risk` / `false_positive` decisions are kept.
- **Auto-resolve:** only for findings owned by modules that ran, on assets the scan covered. Scan-to-scan diffs likewise compare only modules that ran in both scans.

## 3. Network security flow

![Network security flow](diagrams/network-security-flow.svg)

`safeFetch` (HTTP), `inspectTls` and `scanPorts` share the same rules: scope match, resolution
of **all** addresses, rejection if **any** address is blocked, and connection to the
already-validated IP so a second DNS answer cannot redirect the connection (DNS rebinding).
Redirects are followed manually and every hop is re-validated from the top.

The UI/API has its own DNS-rebinding defence: requests whose `Host` header is not a loopback
name (or listed in `RECONFLOW_ALLOWED_HOSTS`) are rejected with 421.

## 4. Deployment architecture

![Deployment architecture](diagrams/deployment-architecture.svg)

| | Native | Docker Compose |
|---|---|---|
| Database | Embedded PGlite in `RECONFLOW_DATA_DIR/pglite`, guarded by a heartbeated lock file | `postgres:17.6-alpine` on an `internal` network, no published port, volume `reconflow_db-data` |
| Listening | `127.0.0.1:8787` (non-loopback refused unless `RECONFLOW_ALLOW_REMOTE=true`) | Container listens on all container interfaces; host publishes **only** `127.0.0.1:${RECONFLOW_PORT:-8787}` |
| Hardening | n/a | non-root `node`, read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, memory/CPU/PID limits |
| Secrets | none required | `POSTGRES_PASSWORD` from git-ignored `.env` |

## 5. Data flow and trust boundaries

![Data flow](diagrams/data-flow.svg)

Two inputs cross trust boundaries: authenticated operator input (validated with zod and the same
`parseDomain`/CIDR checks the scanner enforces) and untrusted network data (DNS, HTTP bodies,
certificates, banners). Network data is truncated at collection time and passed through
redaction before it is stored as evidence; exposed `.env` files are recorded by variable name
only. Reports reuse the stored, redacted evidence. Backups contain password hashes and must be
handled as secrets.

## Data model

| Table | Purpose |
|---|---|
| `users`, `sessions` | Operator accounts (scrypt); sessions store `sha256(token)` plus a CSRF token |
| `scopes` | Root domains, exclusions, allowlisted lab CIDRs, HTTP ports, authorization statement |
| `scans`, `jobs` | Scan lifecycle and queue (leases, attempts, dedupe) |
| `assets`, `scan_assets` | Inventory (unique per scope + kind + value) and per-scan observation |
| `findings`, `scan_findings` | Deduplicated findings with triage state, and per-scan observation |
| `audit_log`, `settings` | Security-relevant actions; per-user scan defaults |

Configuration reference: [operations.md](operations.md). Threats and mitigations: [threat-model.md](threat-model.md).
