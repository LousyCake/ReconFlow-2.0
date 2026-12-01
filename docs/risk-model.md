# Risk Model

ReconFlow reports only what it observed and states how confident it is.

## Severity

| Severity | Meaning | Examples |
|---|---|---|
| Critical | Direct path to host compromise if confirmed | Docker API port (2375) exposed |
| High | Likely data exposure or a high-value attack surface | Exposed `.git` or `.env`, SQL dump, database or RDP ports internet-facing, expired certificate |
| Medium | Meaningful weakness that needs another condition to exploit | Verbose errors, phpinfo, untrusted or mismatched certificate, TLS 1.0/1.1, no DMARC on a mail domain |
| Low | Hardening gap | Missing HSTS/CSP/frame protection, no HTTPS redirect, insecure cookie flags, private IP in public DNS |
| Info | Context, no direct risk | Version disclosure, wildcard DNS, DMARC p=none, short HSTS |

A missing header is never rated above Low. Version strings are informational: ReconFlow does
**not** map versions to CVEs, because doing that without patch-level information produces
false claims.

## Confidence

| Confidence | Meaning |
|---|---|
| confirmed | The evidence directly proves the condition (content signature matched, certificate read, DNS answer) |
| firm | Strong indicator with a small chance of a benign explanation (open port, error page pattern) |
| tentative | Heuristic; verify manually |

## False-positive controls

- Exposure checks require a **content signature** (e.g. `ref: refs/heads/` for `.git/HEAD`,
  ZIP magic bytes, ≥2 `KEY=` lines in non-HTML for `.env`). Redirects (e.g. to a login page)
  never count.
- Each host is first probed with a random path. If the server answers 200 to everything
  (catch-all/SPA), responses identical to that baseline are discarded.
- Wordlist names whose DNS answer matches the zone's wildcard are discarded. Certificate
  Transparency names matching a wildcard are kept but marked `inferred`.

## Exposure score

A transparent 0–100 number per scan:

```
score = min(100, Σ weight(severity) × factor(confidence))
weight:  critical 40, high 20, medium 8, low 2, info 0
factor:  confirmed 1.0, firm 0.8, tentative 0.4
```

For example, one confirmed high (20) plus one tentative medium (8 × 0.4 = 3.2) gives a score of 23.
It is a prioritization aid, not a statement of business risk.

## Finding lifecycle

`open` → (operator) `accepted_risk` | `false_positive` | `resolved`, each with a required justification.

- A finding not re-detected by a scan that ran its module on that asset is auto-`resolved`.
- An auto- or manually-resolved finding that is detected again is reopened, with a note.
- `accepted_risk` and `false_positive` decisions persist across scans.
