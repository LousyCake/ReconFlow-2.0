# Operations

## Configuration

All settings are environment variables (see `.env.example`).

| Variable | Default | Notes |
|---|---|---|
| `RECONFLOW_HOST` | `127.0.0.1` | Non-loopback values are refused unless `RECONFLOW_ALLOW_REMOTE=true` |
| `RECONFLOW_PORT` | `8787` | |
| `DATABASE_URL` | unset | External PostgreSQL. If unset, embedded PGlite is used |
| `RECONFLOW_DATA_DIR` | `./data` (relative to `apps/server` for npm scripts) | Embedded database lives in `<dir>/pglite`, protected by a lock file |
| `RECONFLOW_WEB_DIR` | `apps/web/dist` if built | Directory of the built UI to serve |
| `RECONFLOW_SESSION_HOURS` | `12` | Session lifetime |
| `RECONFLOW_SECURE_COOKIES` | `false` | Set `true` behind HTTPS (also enables HSTS) |
| `RECONFLOW_WORKER` | `true` | Run the scan worker in the API process |
| `RECONFLOW_DNS_SERVERS` | OS resolvers | Comma-separated resolver IPs for discovery (e.g. `1.1.1.1,9.9.9.9`) |
| `LOG_LEVEL` | `info` | Structured JSON logs; cookies and CSRF headers are redacted |

## Running

| Task | Command |
|---|---|
| Development API (embedded DB) | `npm run dev` |
| Development UI (proxy to API) | `npm run dev:web` → http://127.0.0.1:5173 |
| Production bundle | `npm run build && npm run build -w @reconflow/server`, then `npm run start:prod -w @reconflow/server` |
| Docker | `docker compose up -d --build` |

## Backup and recovery

### Embedded database

```bash
# Stop the server first; the CLI refuses to run while the data directory is locked.
npm run backup  -w @reconflow/server -- ../../backups/reconflow-2026-12-01.tar.gz
npm run restore -w @reconflow/server -- ../../backups/reconflow-2026-12-01.tar.gz
```

The restore process:
1. Loads the archive into a throw-away in-memory instance first, to validate it.
2. Moves the current database aside to `pglite.before-restore-<timestamp>`.
3. Restores the archive.

Backup files are created with mode 0600 and contain everything (inventory, findings,
password hashes), so store them like secrets.

### Docker Compose (PostgreSQL)

```bash
docker compose exec -T db pg_dump -U reconflow -Fc reconflow > reconflow.dump
docker compose exec -T db pg_restore -U reconflow -d reconflow --clean --if-exists < reconflow.dump
```

## Upgrades and migrations

Migrations in `packages/db/migrations` are applied automatically at startup. Back up first.
To change the schema, edit `packages/db/src/schema.ts` and run `npm run generate -w @reconflow/db`.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Data directory … is in use` | Another server or CLI holds the lock. Stop it. A lock left by a crashed process is cleared automatically |
| `Refusing to bind to …` | Non-loopback host without `RECONFLOW_ALLOW_REMOTE=true` (intentional) |
| Scan finds only the root domain | crt.sh may be down (see the scan notes) or the domain has few public names; enable the DNS wordlist |
| Hosts listed but "not probed" | They resolve to private/reserved addresses. Allowlist the lab range on the scope only if you own it |
| HTTPS not detected on a lab host | The scope's HTTP ports must include 443 (or your lab port) |
| Scan notes: "DNS lookup(s) failed (ECONNREFUSED)" | Node reads an unreachable resolver from the OS (common with VPN clients leaving `127.0.0.1` configured). Addresses still resolve via the OS fallback, but CNAME/MX/NS/TXT do not. Set `RECONFLOW_DNS_SERVERS`. Email (SPF/DMARC) checks are skipped rather than guessed when TXT lookups fail |
| Scan stays queued | `RECONFLOW_WORKER=false`, or another scan of the same scope is active |
| Scan restarted after a crash | Expected: leases expire after 60 s and the job is retried (max 2 attempts) |
| 403 "Missing or invalid CSRF token" | Session changed in another tab (e.g. a password change). Reload the page |
