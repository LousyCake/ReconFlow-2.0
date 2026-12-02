# External validation procedure

How to validate ReconFlow against a real internet-facing domain **you own or are explicitly
authorized in writing to assess**. Nothing in this procedure should be run against any other
domain. Expected request volumes below are derived from the code (`packages/core`).

## 1. Prerequisites

- [ ] A domain you control, ideally a dedicated test domain or a low-risk subdomain zone.
- [ ] Proof of control: you can add a DNS TXT record to it (for example `_reconflow-validation.<domain> TXT "authorized by <name> <date>"`).
      Keep a screenshot of the record with the date; it is your evidence of ownership.
- [ ] If any host sits with a hosting, CDN or cloud provider, check their testing policy.
      Most allow scanning of your own resources; some require notification.
- [ ] Written authorization if the domain belongs to an employer or client (email or ticket naming
      the domain, the dates and the allowed checks). Do **not** use employer assets without it.
- [ ] ReconFlow running locally (native or Docker), on a network where outbound scanning is permitted
      (not a corporate network that forbids it).
- [ ] If scan notes report DNS failures, set `RECONFLOW_DNS_SERVERS` (see [operations](operations.md)).

## 2. Scope configuration

| Field | Value |
|---|---|
| Name | `<domain> external validation <date>` |
| Root domains | the single domain (or subdomain) being validated |
| Excluded hosts | anything you do not control inside it (e.g. a SaaS CNAME such as `shop.<domain>` hosted by a third party) |
| Allowlisted private ranges | **none** |
| HTTP/TLS ports | `80, 443` |
| Authorization statement | who authorized it, the reference (TXT record / ticket), the date window |

## 3. Staged scan plan

Run the stages in order and review results between them. Cancel at any point from the scan page.

| Stage | Modules | Concurrency / timeout | Purpose |
|---|---|---|---|
| A. Passive | Certificate Transparency only | 2 / 10 s | Inventory only; contacts crt.sh and DNS, **no traffic to your hosts** |
| B. DNS | + DNS wordlist | 2 / 10 s | Resolves common names; still no traffic to your hosts |
| C. Exposure | + HTTP checks + TLS inspection | 2 / 10 s | First stage that contacts your hosts |
| D. Ports (optional) | + TCP port scan with a reviewed port list | 2 / 10 s | Only if the hosting provider permits port scanning |

## 4. Expected traffic

| Source | Volume |
|---|---|
| crt.sh | 1 HTTPS request per root domain (stage A+) |
| DNS (to your resolvers) | per root: 3 wildcard probes × 3 record types, 6 record types on the root, 1 `_dmarc` lookup; wordlist: 74 names × 3 types; each discovered host: 3 types |
| HTTP per live host | `GET /` over HTTPS and HTTP (redirects followed, max 5 hops), 1 random path (catch-all baseline), 1 random path (error-page check), 9 well-known paths: about 13 requests, plus one retry with verification disabled if the certificate is invalid |
| TLS per HTTPS host | up to 3 handshakes on port 443 (normal, TLS 1.0, TLS 1.1) |
| TCP per live host | one connect per listed port (default list: 27 ports, max 100), no payloads |

User-Agent: `ReconFlow/0.1 (authorized security assessment)`. Hosts that resolve to private or
reserved addresses are inventoried but never contacted.

## 5. Safety limits (built in)

- Scope enforcement at every hop: out-of-scope names, IP literals, special-use TLDs, excluded hosts and non-listed ports are refused before any packet is sent.
- Hosts with any non-public address are skipped; cloud metadata ranges can never be reached.
- Per-request timeout, 16–64 KiB body cap, `maxHosts` 500 by default, ≤ 100 ports per host.
- One active scan per scope; cancellation stops scheduling within ~2 s.

## 6. Result verification

For each finding, reproduce it independently before reporting it:

| Finding type | Manual check |
|---|---|
| Missing headers / cookie flags | `curl -sI https://host/` |
| HTTP not redirecting | `curl -sI http://host/` (look for `301` + `Location: https://…`) |
| Exposed file (`.git`, `.env`, dumps) | `curl -s https://host/<path> \| head -c 200`. Do **not** download whole files or use their contents |
| TLS issues | `openssl s_client -connect host:443 -servername host` (expiry, chain, SANs) |
| Open ports | `nmap -sT -Pn -p <port> host` (TCP connect, single port) |
| SPF / DMARC | `nslookup -type=TXT <domain>` and `_dmarc.<domain>` |

Record for the validation report:
- scan IDs
- false positives, marked as *False positive* with a justification
- findings ReconFlow missed, if you know of any
- the exported PDF/JSON report

## 7. Approval gate

Before stage C, confirm in writing (to yourself or your approver):
- the target domain
- the evidence of control
- the stage to run and its date and time

Project policy: **no external scan is started without that explicit approval.**
