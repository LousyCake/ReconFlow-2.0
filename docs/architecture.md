# Architecture

## Components

| Package | Responsibility |
|---|---|
| `packages/core` | Pure scanning engine and the network safety layer. No database or HTTP-server code. |
| `packages/db` | Drizzle schema, SQL migrations, and connection factory (embedded PGlite or external PostgreSQL). |
| `apps/server` | Fastify API, authentication, job queue, scan worker, reports, CLI backup/restore. |
| `apps/web` | React single-page app served by the API server in production. |

```mermaid
flowchart TB
  subgraph core["@reconflow/core"]
    NET["net/: parseDomain · scope · ip-policy · resolveAndValidate · safeFetch"]
    DISC["discovery/: DNS client · wildcard · crt.sh · wordlist"]
    HTTP["http/: probe · headers · exposure · fingerprint"]
    TLS["tls/: inspect"]
    PORTS["ports/: TCP connect + banners"]
    MODEL["model/: finding keys · scoring · redaction"]
    DISC --> NET
    HTTP --> NET
    TLS --> NET
    PORTS --> NET
  end
  subgraph server["apps/server"]
    API["routes/*"] --> AUTH["security/auth"]
    API --> QUEUE["queue.ts"]
    WORKER["worker.ts"] --> QUEUE
    WORKER --> RUNNER["scan/runner.ts"]
    RUNNER --> core
    RUNNER --> PERSIST["scan/persist.ts"]
    API --> REPORTS["reports/*"]
  end
  server --> DB[("packages/db")]
```

## Scan data flow

1. **Create.** `POST /api/scans` inserts a `scans` row and a `jobs` row in one transaction.
   A partial unique index on `jobs(dedupe_key) WHERE status IN ('queued','running')` makes a
   second active scan of the same scope fail with 409.
2. **Claim.** The worker runs `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`, which is
   safe with multiple workers. It sets a 60-second lease and renews it every 2 seconds, while also
   checking the scan's `cancel_requested` flag.
3. **Run** (`runScan`):
   - discovery → `assets` and DNS/email findings
   - HTTP probe per live host → technologies and HTTP findings
   - TLS inspection per HTTPS host
   - optional TCP port scan
   - progress is written at most once per second
4. **Persist.** Findings are keyed by `sha256(checkId, asset, location)` per scope:
   - new key → inserted
   - existing key → refreshed (`last_seen`, `occurrences++`)
   - previously `resolved` → reopened
   - operator triage states (`accepted_risk`, `false_positive`) are preserved
5. **Finalize.** Open findings owned by modules that ran, on assets this scan covered, that
   were not re-detected are marked `resolved`. Stats are stored on the scan.
6. **Failure handling:**
   - errors → retry with backoff (2 attempts)
   - cancellation → `cancelled`
   - process crash → the lease expires and `recoverStaleJobs` requeues the job, or fails it
     once attempts are exhausted

## Data model (main tables)

| Table | Purpose |
|---|---|
| `users`, `sessions` | Operator accounts; sessions store `sha256(token)` and a CSRF token |
| `scopes` | Root domains, exclusions, allowlisted lab CIDRs, HTTP ports, authorization statement |
| `scans`, `jobs` | Scan lifecycle and queue (leases, attempts, dedupe) |
| `assets`, `scan_assets` | Inventory (unique per scope+kind+value) and per-scan observation, used for diffs |
| `findings`, `scan_findings` | Deduplicated findings with triage state, and per-scan observation |
| `audit_log`, `settings` | Security-relevant actions; per-user scan defaults |

## Deployment modes

| Mode | Database | Use |
|---|---|---|
| Native | Embedded PGlite in `RECONFLOW_DATA_DIR/pglite` (directory lock prevents concurrent access) | Single workstation, no Docker |
| Docker Compose | `postgres:17` on an internal network | Isolated, resource-limited deployment |

Both modes bind to `127.0.0.1` on the host. The server refuses a non-loopback bind unless
`RECONFLOW_ALLOW_REMOTE=true`. Compose sets that flag only *inside* the container and publishes
the port on `127.0.0.1` only.
