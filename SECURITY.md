# Security Policy

## Reporting a vulnerability

Please report vulnerabilities privately through
[GitHub Security Advisories](../../security/advisories/new) for this repository.
Do not open a public issue for security problems.

Include affected version/commit, reproduction steps and impact. You can expect an
acknowledgement within 7 days.

## Scope

In scope: the ReconFlow application code, its default configuration and container setup.

Of particular interest:
- Bypasses of target scope enforcement or the SSRF guard (`packages/core/src/net`)
- Ways to make ReconFlow contact hosts or addresses outside the authorized scope
- Authentication, CSRF or cross-user authorization bypasses in the API
- Credential or evidence leakage through logs, reports or the API

The design and its known residual risks are documented in [docs/threat-model.md](docs/threat-model.md).

Out of scope: findings that require a malicious operator with full local access, and
vulnerabilities in third-party targets discovered *using* ReconFlow (report those to the
target's owner).

## Supported versions

Only the latest commit on `main` is supported while the project is pre-1.0.
