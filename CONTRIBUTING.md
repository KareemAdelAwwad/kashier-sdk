# Contributing to kashier-sdk

Thank you for your interest in contributing to `kashier-sdk`! This guide covers local setup, testing, and pull request expectations.

## Prerequisites

- **Node.js** `>= 20`
- **Bun** `>= 1.0` (used for lockfile management and Bun runtime tests)

## Local Setup

```bash
git clone https://github.com/KareemAdelAwwad/kashier-sdk.git
cd kashier-sdk
bun install
```

## Development & Verification Commands

All pull requests must pass the full verification suite:

```bash
# Lint & format check (Biome)
npm run lint

# Type-check both build (Web Standards, zero node types) and test configs
npm run typecheck:build
npm run typecheck

# Run unit & contract tests on Node.js
npm test

# Run unit & contract tests on Bun
bunx --bun vitest run

# Build dual ESM/CJS output & audit dist for zero node:* imports / zero exported any
npm run build
npm run audit:dist

# Verify package exports & types (attw + publint)
npm run verify:pack

# Run Cloudflare Workers (workerd) runtime smoke suite via Miniflare
npm run test:runtime
```

## Opt-in Live Sandbox Integration Tests

Integration tests under `test/integration/` are skipped by default and only run when Kashier test credentials are provided via environment variables (see `.env.example` if present, or set them in a local `.env` file, which is gitignored):

- `KASHIER_TEST_MERCHANT_ID`
- `KASHIER_TEST_SECRET_KEY`
- `KASHIER_TEST_PAYMENT_API_KEY`
- `KASHIER_TEST_TRANSFER_API_KEY` (optional)

Run them with:

```bash
npm run test:integration
```

> **Never commit real credentials, live MIDs, merchant PII, or real HMAC signatures** in code or `test/contract/fixtures/*.json`. Contract fixture hygiene is enforced automatically by `test/contract/sandbox-fixtures.test.ts`.

## Engineering Standards

Please review [AGENTS.md](./AGENTS.md) and [`docs/decisions/`](./docs/decisions/) before making architectural or wire-contract changes:

- Maintain **zero runtime dependencies** and **zero `node:*` imports** under `src/` and `dist/`.
- Keep `kashier-sdk/webhooks` strictly isolated from HTTP client code.
- Preserve exact Kashier wire keys on raw types and expose ergonomic interpretation via companion helpers.
- Include unit/contract tests for every new endpoint, helper, or bug fix.

## Pull Request Process

1. Fork the repository and create a feature or fix branch from `main`.
2. Make focused, well-tested changes and run all verification gates above.
3. Open a Pull Request using the PR template and link any relevant issue or ADR.
