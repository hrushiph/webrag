# Security Policy

## Reporting a Vulnerability

If you discover a security issue in `webrag` (such as XSS in `@webrag/widget`, integrity-verification bypass in `@webrag/core`, or parser vulnerabilities in `@webrag/pipeline`), please report it privately via **GitHub Security Advisories** at:

https://github.com/hrushiph/webrag/security/advisories/new

Please include reproduction steps and affected package versions. Do not open a public issue with exploit details.

## Security Guarantees

- `@webrag/widget` renders all retrieved content via DOM `textContent` APIs (no untrusted `innerHTML`) and validates URL schemes (`https:`, `http:`, `/`, `#`).
- `@webrag/core` verifies **SHA-256** integrity digests on downloaded `.wrm`/`.wri` binaries and rejects HTML payloads returned by misconfigured SPA rewrites.
- `@webrag/pipeline` scans indexed content for common secret/PII patterns (`sk-...`, `ghp_...`, `AIza...`, `AKIA...`, SSNs, emails, phone numbers) and flags them in `webrag-report.md`.
