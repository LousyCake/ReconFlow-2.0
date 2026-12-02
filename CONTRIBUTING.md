# Contributing

Issues and pull requests are welcome. ReconFlow is a security tool, so a few rules are firm.

## Ground rules

- **Network access goes through `@reconflow/core`.** Scanner code must use `safeFetch`,
  `resolveAndValidate`, `inspectTls` or `scanPorts`; never `fetch`, `dns`, `net` or `tls` directly.
- **Do not weaken the IP policy** (`packages/core/src/net/ip-policy.ts`). Changes to `src/net/**`
  need tests that show the protection still holds.
- **Every API query filters by `owner_id`**, and state-changing routes keep the CSRF check.
- **Evidence is minimized and redacted.** Never store secret values found on targets.
- **No paid services, telemetry or required cloud dependencies.**
- **Findings must be evidence-based.** No severity without a validating signal; no CVE claims from version strings.
- Test against your own lab (see the tests for local fixtures), never against third parties.

## Development

```bash
npm ci
npm run check            # typecheck + all tests
npm run dev              # API + worker on 127.0.0.1:8787 (embedded database)
npm run dev:web          # UI with hot reload on 127.0.0.1:5173
docker build --target test .   # the same suite on Linux
```

Schema changes: edit `packages/db/src/schema.ts`, then `npm run generate -w @reconflow/db`,
and commit the generated migration.

## Pull requests

- Keep changes focused; include tests for behaviour changes.
- Update `docs/` (threat model, architecture diagrams) when you change network, auth or data handling.
- CI runs typecheck, tests, builds, `npm audit` and a full-history gitleaks scan.

## Security issues

Do not open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).
