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
| `RECONFLOW_ALLOWED_HOSTS` | none | Extra `Host` names to serve besides loopback (comma-separated), only behind a reverse proxy. Requests with any other Host get 421 (DNS-rebinding protection) |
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

The dump is written inside the container and copied out with `docker compose cp`. Do **not**
use `pg_dump … > file` from Windows PowerShell 5.1: its `>` redirection re-encodes the binary
dump as UTF-16 text and silently corrupts it.

```bash
# Backup
docker compose exec -T db sh -c 'pg_dump -U reconflow -Fc reconflow > /tmp/reconflow.dump'
docker compose cp db:/tmp/reconflow.dump ./reconflow-YYYY-MM-DD.dump
docker compose exec -T db rm /tmp/reconflow.dump

# Verify a backup without touching the live database (restore into a scratch database)
docker compose cp ./reconflow-YYYY-MM-DD.dump db:/tmp/check.dump
docker compose exec -T db sh -c 'createdb -U reconflow restore_check && pg_restore -U reconflow -d restore_check --no-owner /tmp/check.dump'
docker compose exec -T db psql -U reconflow -d restore_check -c 'select count(*) from findings'
docker compose exec -T db sh -c 'dropdb -U reconflow restore_check && rm /tmp/check.dump'

# Restore over the live database (destructive: stop the app first)
docker compose stop app
docker compose cp ./reconflow-YYYY-MM-DD.dump db:/tmp/restore.dump
docker compose exec -T db pg_restore -U reconflow -d reconflow --clean --if-exists --no-owner /tmp/restore.dump
docker compose start app
```

The `reconflow_db-data` volume survives `docker compose down`; only `down -v` deletes it.

### Single container (embedded database in a volume)

```bash
docker stop reconflow                     # the CLI refuses while the server holds the data lock
docker run --rm -v reconflow-data:/data reconflow:local node dist/backup.mjs backup /data/backup.tar.gz
docker start reconflow
```

Restore into a new volume and start a container on it:

```bash
docker run --rm -v reconflow-data:/src:ro -v reconflow-restored:/data --entrypoint sh reconflow:local \
  -c "cp /src/backup.tar.gz /tmp/b.tar.gz && node dist/backup.mjs restore /tmp/b.tar.gz"
```

The data lock records the host/container name and is heartbeated every 10 s, so it is honoured
across containers sharing a volume (each has its own PID namespace). A lock whose holder
crashed becomes stale after 30 s.

## Upgrades and migrations

Migrations in `packages/db/migrations` are applied automatically at startup. Back up first.
To change the schema, edit `packages/db/src/schema.ts` and run `npm run generate -w @reconflow/db`.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Data directory … is in use` | Another server or CLI holds the lock. Stop it. A lock left by a crashed process is cleared automatically (immediately on the same host, after 30 s across containers) |
| Compose: `Bind for 127.0.0.1:8787 failed: port is already allocated` | A native instance (or another app) uses the port. Set `RECONFLOW_PORT=8788` in `.env` |
| Compose: `POSTGRES_PASSWORD … Set POSTGRES_PASSWORD in .env` | `.env` missing or the variable empty. See README, Option B |
| Changing `POSTGRES_PASSWORD` after first start has no effect | PostgreSQL only reads it when initialising an empty volume. Change it with `ALTER USER reconflow PASSWORD …` inside the db container, then update `.env` |
| `docker` not found after installing Docker Desktop | Open a new terminal (the installer updates PATH for new sessions only) |
| `Refusing to bind to …` | Non-loopback host without `RECONFLOW_ALLOW_REMOTE=true` (intentional) |
| Scan finds only the root domain | crt.sh may be down (see the scan notes) or the domain has few public names; enable the DNS wordlist |
| Hosts listed but "not probed" | They resolve to private/reserved addresses. Allowlist the lab range on the scope only if you own it |
| HTTPS not detected on a lab host | The scope's HTTP ports must include 443 (or your lab port) |
| Scan notes: "DNS lookup(s) failed (ECONNREFUSED)" | Node reads an unreachable resolver from the OS (common with VPN clients leaving `127.0.0.1` configured). Addresses still resolve via the OS fallback, but CNAME/MX/NS/TXT do not. Set `RECONFLOW_DNS_SERVERS`. Email (SPF/DMARC) checks are skipped rather than guessed when TXT lookups fail |
| Scan stays queued | `RECONFLOW_WORKER=false`, or another scan of the same scope is active |
| Scan restarted after a crash | Expected: leases expire after 60 s and the job is retried (max 2 attempts) |
| 403 "Missing or invalid CSRF token" | Session changed in another tab (e.g. a password change). Reload the page |
