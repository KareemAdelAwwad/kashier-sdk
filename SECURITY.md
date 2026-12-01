# Security Policy

Because `kashier-sdk` handles payment gateway credentials, card tokenization payloads, and HMAC-SHA256 webhook verification, we take security vulnerabilities seriously.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `1.x` | Yes |

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue, pull request, or discussion for security vulnerabilities.**

Instead, report security issues privately using one of the following channels:

1. **GitHub Security Advisories (Preferred):** Open a private vulnerability report at [https://github.com/KareemAdelAwwad/kashier-sdk/security/advisories/new](https://github.com/KareemAdelAwwad/kashier-sdk/security/advisories/new).
2. **Direct Contact:** If you cannot use GitHub Security Advisories, contact the maintainer via the GitHub profile [@KareemAdelAwwad](https://github.com/KareemAdelAwwad).

### What to Include

- A clear description of the vulnerability and its potential impact (e.g., signature verification bypass, timing side-channel, secret/PAN leakage in logs or errors).
- Minimal reproduction steps or a proof-of-concept.
- Affected version(s) and runtime environment (Node.js, Bun, Cloudflare Workers).

### Response Expectations

- We aim to acknowledge receipt within **48 hours**.
- We will investigate, coordinate a fix, and publish a patched release before public disclosure.
- Reporters will be credited in the release notes unless they prefer to remain anonymous.
