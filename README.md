# ReconFlow

Local-first attack surface intelligence for **authorized** security assessments.

> **Status: pre-alpha (v0.1).** ReconFlow 2.0 is being rebuilt from scratch as a
> self-hosted application. Today only the security core (target validation, scope
> enforcement and an SSRF-hardened HTTP client) is implemented and tested. There is no
> UI, API or scanner yet. This README only describes what exists.

## Why a rebuild

ReconFlow v1 was a hosted prototype (React + Convex, SecurityTrails/Shodan APIs). A review
found missing authorization, SSRF via unvalidated targets, API keys persisted in job
arguments and a hardcoded third-party credential. v2 is designed around those lessons:

- Runs locally with Docker Compose; no paid APIs or cloud services required
- Every outbound request goes through a scope- and SSRF-enforcing network guard
- Services bind to `127.0.0.1` by default; no telemetry

## What works today

`@reconflow/core`, the module every future scanner must use for network access:

| Component | Purpose |
|---|---|
| `parseDomain` | Normalizes operator input; rejects URLs, IP literals, numeric/hex host tricks, special-use TLDs |
| `normalizeScope` / `isHostInScope` | Root domains + exclusions + allowed ports + optional lab CIDRs |
| `checkAddress` | IANA special-purpose range policy, incl. IPv4 embedded in IPv6 (mapped, NAT64, 6to4) |
| `resolveAndValidate` | Rejects a host if **any** resolved address is disallowed |
| `safeFetch` | Pinned-IP connections (DNS rebinding defense), re-validated redirects, body cap, timeouts |

See [docs/threat-model.md](docs/threat-model.md) for the threats each control addresses.

## Development

Requirements: Node.js 22.12+ (Docker will be required once services are added).

```bash
npm install
npm run check      # typecheck + tests
```

The tests start a local HTTP server and simulate DNS rebinding, redirect chains to cloud
metadata, encoded IP literals and scope-confusion hostnames.

## Roadmap

1. API + PostgreSQL + job queue (Docker Compose, localhost-only)
2. DNS asset discovery (A/AAAA/CNAME/MX/NS/TXT, wildcard detection)
3. HTTP/TLS exposure checks with catch-all-response detection
4. Findings model with severity, confidence, evidence and remediation
5. Web dashboard and reports (JSON/CSV/PDF)

## Responsible use

Only scan assets you own or are explicitly authorized in writing to assess. ReconFlow
enforces a declared scope, but **you** are responsible for that scope being legitimate.

## License

[MIT](LICENSE)
