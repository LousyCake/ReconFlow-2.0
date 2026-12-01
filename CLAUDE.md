# ReconFlow: notes for Claude Code

Local-first attack surface platform. TypeScript, npm workspaces, Node 22+. Windows dev host, PowerShell 5.1.

## Rules
- All outbound network access from scanner code MUST go through `@reconflow/core` (`safeFetch`, `resolveAndValidate`). Never call `fetch`/`undici`/`dns` directly in scanners.
- Never weaken `packages/core/src/net/ip-policy.ts` hard-deny ranges. Changes to `src/net/**` need matching tests in `packages/core/test`.
- Services bind to 127.0.0.1. No telemetry. No paid APIs.
- Do not commit secrets; `.gitleaks.toml` runs in CI. Use `.env.example` for config docs.
- Do not push, change remotes or rewrite history without the owner's approval.

## Commands
- `npm run check`: typecheck + all tests (run before committing)
- `npx vitest run packages/core/test/<file>`: targeted test run

## Layout
- `packages/core`: security primitives (target, scope, ip-policy, resolve, safe-fetch)
- `docs/threat-model.md`: update when adding a component that touches the network or data

## Obsolete
The v1 (Convex/vly.ai) instructions in `repos/_reference/ReconFlow-v1/README.md` do not apply.
