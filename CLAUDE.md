# ReconFlow: notes for Claude Code

Local-first attack surface platform. TypeScript, npm workspaces, Node 22+. Windows dev host, PowerShell 5.1 (git/gh/gitleaks are portable installs under %LOCALAPPDATA%\Programs; prepend them to PATH per command).

## Rules
- All outbound network access from scanner code MUST go through `@reconflow/core` (`safeFetch`, `resolveAndValidate`, `inspectTls`, `scanPorts`). Never call `fetch`/`undici`/`dns`/`net` directly elsewhere.
- Never weaken `packages/core/src/net/ip-policy.ts` hard-deny ranges. Changes to `src/net/**` need tests.
- Every API query must filter by `owner_id`. State-changing routes rely on the CSRF preHandler; don't bypass it.
- Evidence must be redacted (`excerpt`/`redactSecrets`); never store secret values.
- Services bind to 127.0.0.1. No telemetry. No paid APIs.
- Do not push, change remotes or rewrite history without the owner's approval.

## Commands
- `npm run check`: typecheck all packages + all tests (run before committing)
- `npx vitest run <path>`: targeted tests
- `npm run dev` / `npm run dev:web`: API (embedded DB in ./data) / UI on :5173
- `npm run generate -w @reconflow/db`: new migration after schema changes

## Layout
- `packages/core`: net (guard), discovery, http, tls, ports, model
- `packages/db`: schema + migrations + openDatabase (PGlite or pg)
- `apps/server`: Fastify app, auth, queue, worker, scan runner, reports, backup CLI
- `apps/web`: React UI (pages/, components/ui.tsx design system)
- `docs/`: architecture, threat-model (update when touching network/data), risk-model, operations
