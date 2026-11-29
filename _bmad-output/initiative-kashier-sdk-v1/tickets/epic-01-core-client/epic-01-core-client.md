---
type: epic
title: "Core Client, Transport & Security Primitives"
parent: initiative-kashier-sdk-v1
covers:
  - R1
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
companions: []
after: []
refined: false
risk: high
---

# Core Client, Transport & Security Primitives

## Description

Deliver the foundational `kashier-sdk` client, dual-host (`api`/`fep`) HTTP transport, credential and mode-vs-prefix validation, reusable Web Crypto HMAC-SHA256 engine and `Kashier-Hash` signer, 8-shape secret-redacted error hierarchy, redacted telemetry hooks (`onRequest`/`onResponse`/`onError`), safe `GET`-only retry/timeout logic, shared base types (`ChargeCurrency`, base status literals, `"NA"` sentinel helpers), clean dual ESM/CJS packaging (replacing starter `package.json`/`tsconfig.json` leaks), GitHub Actions CI verification gates, opt-in sandbox harness, and the pre-freeze Kashier sandbox probe script (`OQ-1`–`OQ-5`).

## Outcome

Developers instantiate isolated concurrent `Kashier` clients across Node 20+, Bun, and Cloudflare Workers with zero runtime dependencies, zero `node:*` imports, normalized secret-redacted errors, verified `Kashier-Hash` signing, and recorded sandbox probe fixtures that unlock wire-type freeze for `E02`–`E06` (`OKR-1`, `OKR-2`, `OKR-3`).

## Done when

- Concurrent test and live `Kashier` instances run in the same process with zero module-level mutable state, zero `process.env` reads, and explicit `ksk_test_`/`ksk_live_` mismatch rejection while allowing legacy unprefixed Secret Keys (`INV-1`, `AD-1`, `AD-2`).
- Official `Kashier-Hash` vector (`606a8a13...`) passes via async constant-time Web Crypto (`AD-6`), all 8 Kashier error envelopes normalize with secrets redacted (`AD-4`, `INV-5`), and `GET`-only default retries plus swallowed-error telemetry hooks pass unit/contract tests (`AD-7`, `AD-8`).
- `100%` of offline Vitest unit and contract suites pass on Node 20+ and Bun, `tsdown` builds dual ESM/CJS with `0` `node:*` imports, `0` `any` in exported `.d.mts`/`.d.cts`, `0` `attw --pack .` and `publint` errors, Miniflare (`workerd`) smoke suite passes, and GitHub Actions CI gates run clean (`OKR-2`, `AD-9`).
- `scripts/probe-sandbox.ts` resolves `OQ-1`–`OQ-5` against Kashier sandbox (or documents account-gated confirmations/safe unions) and writes sanitized fixtures to `test/contract/fixtures/` (`OKR-3`, `AD-10`).

## Boundaries

- Belongs to sibling epics: Payment Sessions v3 and redirect verification (`epic-02-payment-sessions`), Orders and lifecycle mutations (`epic-03-orders-reconciliation`), Webhook verifiers and `kashier-sdk/webhooks` subpath (`epic-04-webhooks`), Saved Cards and CIT/MIT recurring (`epic-05-tokens-recurring`), and Payment Links, Customers, and reference helpers (`epic-06-links-customers-reference`).
- Local non-goals: No global singleton client, no `process.env` loading inside `src/`, no runtime dependencies or `node:*` imports, no fabricated `Idempotency-Key` header, and no resource-specific endpoint wrappers.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R1), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Epic map (E01), Deferred decisions and risks (OQ-1–OQ-5)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Context and inherited invariants, Invariants and decisions (AD-1–AD-10), Consistency conventions, Stack, Structural seed and operations, Capability map

## Notes

- Open question: Owns executing the pre-freeze sandbox probe script (`scripts/probe-sandbox.ts`, `AD-10`) to settle `OQ-1`–`OQ-5` before `E02`, `E03`, and `E05` freeze wire types.
