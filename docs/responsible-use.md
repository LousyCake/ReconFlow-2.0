# Responsible Use

ReconFlow is built for defenders assessing infrastructure they are responsible for.

**Do:**
- Scan domains your organization owns, or that you have **written authorization** to assess
  (engagement letter, bug-bounty scope, ticket from the asset owner).
- Record that authorization in the scope's authorization statement; it is printed on every report.
- Respect exclusions given by the asset owner (use *Excluded hosts*).
- Use lab domains and your own infrastructure for demos and training.

**Do not:**
- Scan third parties "to see what's there". Even passive-looking checks send traffic to their servers.
- Allowlist private ranges you do not control.
- Use ReconFlow evidence to access data (e.g. downloading an exposed `.git`). ReconFlow
  deliberately stops at confirming exposure.

## What ReconFlow sends

- DNS queries for candidate names (to your configured resolvers).
- One HTTPS request to crt.sh per root domain (passive discovery).
- Per live host: a request for `/`, two random non-existent paths (catch-all and error-page baselines), and 9 well-known sensitive paths,
  over HTTP and HTTPS; up to 3 TLS handshakes on port 443.
- Optional TCP connect attempts to the selected ports (≤100 per host). No payloads are sent.

## Bug bounty programs

Many programs forbid automated scanning or limit request rates. Check the program rules
before using any automated tool. Reduce concurrency in the scan settings if required.
