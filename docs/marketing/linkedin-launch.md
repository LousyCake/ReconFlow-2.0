# ReconFlow 2.0: LinkedIn launch package

Prepared 2026-12-02 for release candidate **v0.1.0-rc.1**. Link: https://github.com/LousyCake/ReconFlow-2.0

Nothing here has been posted. Re-check the numbers in the fact-check table (tests, CI) on the day you post.

**Contents:**
- Primary post
- Short alternative
- Hashtags
- First comment
- Carousel
- Fact-check

---

## Primary post

```text
I built ReconFlow 2.0, an open-source attack surface tool that runs on your own machine.

The question it answers: for domains I'm authorized to assess, what's actually exposed, and can I trust the evidence?

What it does:
→ Discovers subdomains from Certificate Transparency (crt.sh) and a 74-name wordlist. Three random probes per zone detect wildcard DNS, and guessed names that match the wildcard are discarded. In-scope CNAMEs are followed.
→ Checks HTTP security headers, TLS certificates, risky open ports, SPF/DMARC and 9 sensitive-file exposures such as .env, .git and backup archives.
→ Reports an exposure only when the content matches a signature, not just because a path returns HTTP 200. Catch-all servers are baselined first.
→ Tracks findings across scans (new, recurring, no longer detected), and triage decisions persist.

Most of my time went into containing the scanner itself:
• Every HTTP, TLS and TCP connection to a target is checked against the declared scope.
• Every resolved address must pass an IP policy. Hosts on private or reserved addresses are inventoried but not probed unless you explicitly allowlist a lab range. Cloud metadata ranges can never be allowlisted.
• Connections are pinned to the validated IP, so DNS rebinding can't swap the target mid-request. Each redirect is re-validated (max 5).
• The local UI rejects unexpected Host headers, so a malicious web page can't use DNS rebinding against it.
• For an exposed .env, only variable names are stored. Other evidence is truncated and redacted.
• Docker: non-root, read-only filesystem, all capabilities dropped, database on an internal network, UI bound to 127.0.0.1.

Verification: 245 tests passing on Windows and Linux, CI green on main, 14/14 browser end-to-end checks, 0 axe accessibility violations, and npm audit plus full-history gitleaks both clean.

The honest limitation: v0.1.0-rc.1 has been validated against local lab targets only. Checks are shallow by design, with no authenticated scanning, crawling or CVE matching. It complements tools like Amass, Subfinder and Nuclei rather than replacing them.

Built with TypeScript, Fastify, React, PostgreSQL/PGlite and Docker. MIT licensed. Only scan what you're authorized to test.

Feedback from SOC, AppSec and cloud security people is very welcome, especially on the false-positive handling.

https://github.com/LousyCake/ReconFlow-2.0

#CyberSecurity #AttackSurfaceManagement #AppSec #DevSecOps #OpenSource
```

## Short alternative

```text
I just open-sourced ReconFlow 2.0, a local-first attack surface tool for authorized assessments.

It discovers subdomains (Certificate Transparency + wordlist, with wildcard DNS filtered out) and verifies HTTP, TLS, port and DNS-record exposures. It reports a finding only when there is evidence behind it.

The scanner is contained, too. Every HTTP, TLS and TCP connection to a target is scope-checked and pinned to a validated IP, redirects are re-validated, and cloud metadata ranges are always blocked.

245 tests, CI green on main. Validated in a local lab so far, so feedback is welcome.

https://github.com/LousyCake/ReconFlow-2.0

#CyberSecurity #AttackSurfaceManagement #AppSec #DevSecOps #OpenSource
```

## Hashtags (5)

`#CyberSecurity` `#AttackSurfaceManagement` `#AppSec` `#DevSecOps` `#OpenSource`

## First comment

```text
For anyone who wants to dig deeper:

• Threat model, covering what the scanner defends against and what it doesn't: https://github.com/LousyCake/ReconFlow-2.0/blob/main/docs/threat-model.md
• Architecture and diagrams: https://github.com/LousyCake/ReconFlow-2.0/blob/main/docs/architecture.md
• Responsible use: https://github.com/LousyCake/ReconFlow-2.0/blob/main/docs/responsible-use.md

The quick start (Docker Compose or native Node) is in the README. The screenshots come from a local lab where every host resolves to 127.0.0.1, and no real third-party domains were scanned.
```

## Carousel

- **Upload:** `docs/marketing/linkedin-carousel.pdf` (7 pages, 1080 × 1350). Add it to the post as a *document* and give it the title "ReconFlow 2.0: local-first attack surface intelligence".
- **Previews:** `docs/marketing/carousel-previews/slide-01.png` to `slide-07.png`.
- **Source and rebuild:** `docs/marketing/carousel-source/` (see its README).

| # | Title | Visual |
|---|---|---|
| 1 | ReconFlow 2.0 | `docs/assets/header.svg`, key facts, contents |
| 2 | What's actually exposed? | Overview screenshot: hosts-by-exposure matrix and changes since the previous scan |
| 3 | How it's built | Condensed system-architecture diagram |
| 4 | Discovery without the noise | Assets screenshot, plus the scan note showing wildcard filtering |
| 5 | Findings you can trust | Findings screenshot: `.env` evidence (variable names only) and the detection method |
| 6 | Containing the scanner | Condensed network-guard flow and Docker hardening |
| 7 | Tested, honest, open | Verified results, version, limitations, GitHub URL |

## Fact-check

Checked against the code, docs and GitHub on 2026-12-02. Paths are relative to the repository root.

| # | Claim | Evidence | Verdict | Wording used |
|---|---|---|---|---|
| 1 | "244 automated tests" | `npm run check`: 245 passed (12 files). `docker build --target test`: 245 passed on Linux | **Corrected** | "245 tests passing on Windows and Linux". The README Testing table was updated to 245 in the same commit as this package. |
| 2 | "Every outbound request is checked against the declared scope" | `packages/core/src/net/safe-fetch.ts`, `tls/inspect.ts` and `ports/tcp.ts` scope-check target connections. crt.sh queries use a fixed crt.sh-only scope (`discovery/sources.ts`), and DNS queries go to resolvers. | **Corrected**: too broad | "Every HTTP, TLS and TCP connection to a target is checked against the declared scope" |
| 3 | "Exposed secrets are stored by variable name only" | `http/exposure.ts`: `.env` evidence keeps variable names only. Other evidence goes through `excerpt`/`redactSecrets` in `model/redact.ts` (tokens, keys, URL credentials, KEY=VALUE values) | **Corrected**: names-only applies to `.env` | "For an exposed .env, only variable names are stored. Other evidence is truncated and redacted." |
| 4 | "CI passing on GitHub Actions" | Latest push run on `main`: test, secrets and docker all passed. Separately, 5 Dependabot PRs are open: 4 pass, and #1 (dev-dependencies group) fails CI. | **Qualified** | "CI green on main" |
| 5 | "A host is skipped if any resolved address is private" | `net/resolve.ts` (`resolveAndValidate`) rejects a host if any address is blocked. `net/ip-policy.ts` hard-denies metadata ranges and soft-denies private ones (allowlist possible). The README records the database container being inventoried but never contacted. | **Accurate, clarified** | "inventoried but not probed unless you explicitly allowlist a lab range. Cloud metadata ranges can never be allowlisted." |
| 6 | CT and wordlist discovery | `discovery/sources.ts`: crt.sh plus a 74-entry wordlist | Accurate | "Certificate Transparency (crt.sh) and a 74-name wordlist" |
| 7 | Wildcard filtering | `discovery/wildcard.ts`: `detectWildcard(..., probes = 3)`. Guesses matching the wildcard are discarded (scan note visible in `docs/screenshots/scan-detail.png`). | Accurate | "Three random probes per zone detect wildcard DNS" |
| 8 | CNAME handling | `discovery/dns.ts` and `discover.ts`: CNAME targets are followed only when in scope | Accurate | "In-scope CNAMEs are followed" |
| 9 | DNS-pinned connections | `net/safe-fetch.ts`: a custom lookup returns the validated address, with no second DNS query. TLS and TCP use the same pinned address. | Accurate | "Connections are pinned to the validated IP" |
| 10 | Redirect re-validation | `net/safe-fetch.ts`: `maxRedirects = 5`, and each `Location` re-enters scheme, scope and IP validation. Exposure checks use 0 redirects. | Accurate | "Each redirect is re-validated (max 5)" |
| 11 | Host-header validation | `apps/server/src/app.ts` and `config.ts`: non-loopback `Host` gets 421 unless listed in `RECONFLOW_ALLOWED_HOSTS`. Tested. | Accurate | "rejects unexpected Host headers" |
| 12 | `.env` / `.git` detection | `http/exposure.ts`: 9 exposure checks, each needing a content signature, plus a random-path catch-all baseline | Accurate | "9 sensitive-file exposures … content matches a signature … Catch-all servers are baselined first" |
| 13 | Docker hardening | `docker-compose.yml`: user `node`, `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, db on an `internal: true` network with no published port, app published on `127.0.0.1` | Accurate | As written |
| 14 | 14/14 browser checks, 0 axe violations | Playwright + Chrome runs, native and Docker (2026-12-02). The README Testing table matches. | Accurate | As written |
| 15 | npm audit / gitleaks | `npm audit`: 0 vulnerabilities. `gitleaks` over the full history: no leaks. | Accurate | As written |
| 16 | "Validated against local lab targets only" | README "Limitations"; `docs/external-validation.md` has not yet been run against a real domain | Accurate, kept | As written |
| 17 | Shallow checks, single operator | README "Limitations and roadmap" | Accurate | As written |
| 18 | MIT, no telemetry, no paid APIs, binds to 127.0.0.1 | `LICENSE`, README, `CLAUDE.md` rules, compose port binding | Accurate | As written |

**Privacy review of the post and carousel:**
- No personal data, credentials, employer information or local filesystem paths.
- Screenshots show only lab hostnames (`*.localtest.me`) and fake `.env` variable names.
- The user name, scan ID and sidebar are cropped out.
