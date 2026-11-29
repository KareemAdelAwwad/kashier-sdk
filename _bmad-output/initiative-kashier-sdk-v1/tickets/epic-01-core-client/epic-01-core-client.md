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
companions:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml
after: []
refined: true
status: done
risk: high
---

# Core Client, Transport & Security Primitives

## Description

Deliver the foundational `kashier-sdk` client, dual-host (`api`/`fep`) HTTP transport, credential and mode-vs-prefix validation, reusable Web Crypto HMAC-SHA256 engine and `Kashier-Hash` signer, 8-shape secret-redacted error hierarchy, redacted telemetry hooks (`onRequest`/`onResponse`/`onError`), safe `GET`-only retry/timeout logic, shared base types (`ChargeCurrency`, base status literals, `"NA"` sentinel helpers), clean dual ESM/CJS packaging (replacing starter `package.json`/`tsconfig.json` leaks), GitHub Actions CI verification gates, opt-in sandbox harness, and the pre-freeze Kashier sandbox probe script (`OQ-1`–`OQ-5`).

## Outcome

Developers instantiate isolated concurrent `Kashier` clients across Node 20+, Bun, and Cloudflare Workers with zero runtime dependencies, zero `node:*` imports, normalized secret-redacted errors, verified `Kashier-Hash` signing, and recorded sandbox probe fixtures that unlock wire-type freeze for `E02`–`E06` (`OKR-1`, `OKR-2`, `OKR-3`).

## Requirements

- R1 (parent R1, AD-1, AD-2): Callers can instantiate isolated concurrent `Kashier` clients configured with `merchantId`, `secretKey`, `paymentApiKey`, optional `transferApiKey`, `mode` (`'test' | 'live'`), optional `timeoutMs`, `maxRetries`, `fetch`, and telemetry hooks, with explicit `ksk_test_`/`ksk_live_` mode-mismatch rejection while permitting legacy unprefixed Secret Keys — shown by concurrent test and live instances operating in one process with zero shared mutable state, zero `process.env` reads, and `KashierConfigError` thrown on mode-vs-prefix mismatches.
- R2 (parent R1, AD-2, AD-3, AD-7): Internal resource operations can execute JSON REST requests routed explicitly to `api` or `fep` hosts across all five Kashier auth modes (`secretKey` raw `Authorization`, `secretAndApiKey`, `kashierHash`, `secretAndHash`, `none`), stripping runtime `undefined` query keys, enforcing a default `15_000` ms per-attempt timeout composed with caller `AbortSignal`, supporting injectable `fetch`, protecting SDK-managed auth headers from override, and retrying `GET` requests with full-jitter backoff (`maxRetries: 2` default, honoring `Retry-After`) while keeping mutating requests at `0` default retries — shown by unit tests verifying dual-host routing, raw auth headers (never `Bearer`), header protection, timeout aborts, `GET` retries, and zero default retries or fabricated `Idempotency-Key` headers on `POST`/`PUT`/`DELETE`.
- R3 (parent R1, AD-6, INV-3): Callers and internal resources can sign and verify HMAC-SHA256 digests in constant time via Web Crypto and generate `Kashier-Hash` request signatures (`order`, `3ds`, `tokenization`) accepting strictly `string` amounts with strict 64-character hex validation — shown by passing the official Kashier order hash vector (`606a8a13...`), preserving `"20"` vs. `"20.00"` exactness, and rejecting malformed hex or mismatched digests without throwing length errors.
- R4 (parent R1, AD-4, INV-5): Non-2xx HTTP responses, network failures, timeouts, configuration errors, and signature failures normalize into a typed `KashierError` subclass hierarchy covering all `8` Kashier error envelopes with secret redaction across error properties and JSON serialization, while HTTP `200` business-level declines return typed payloads directly without throwing — shown by contract tests normalizing all `8` Kashier error shapes in precedence order, redacting credentials and auth headers from serialized errors, and returning HTTP `200` decline payloads intact.
- R5 (parent R1, AD-8, OKR-1): Multi-tenant consumers can observe SDK requests via optional per-instance `onRequest`, `onResponse`, and `onError` telemetry hooks receiving structured secret-redacted metadata (`method`, `hostRole`, `path`, `attempt`, `httpStatus`, `durationMs`, `error`), with synchronous and asynchronous hook errors swallowed so observability failures never disrupt payment calls — shown by unit tests confirming redacted hook payloads and uninterrupted request completion when hooks throw or reject.
- R6 (parent R1, AD-5): Sibling epics (`E02`–`E06`) can consume shared base domain types (`ChargeCurrency` restricted to `'EGP' | 'USD' | 'GBP' | 'EUR'`, base status unions, trailing `RequestOptions`) and `"NA"` sentinel helpers (`isNotApplicableSentinel`, `normalizeSentinel`) preserving raw Kashier wire keys — shown by strict TypeScript compilation of shared types and unit tests verifying `"NA"` sentinel detection and normalization.
- R7 (parent R1, AD-9, OKR-2): Consumers on Node 20+, Bun, and Cloudflare Workers (`workerd`) can install and import `kashier-sdk` as a clean dual ESM/CJS package with paired `.d.mts`/`.d.cts` declarations, isolated Web-Standard-only `src/` compilation (replacing starter `package.json`/`tsconfig.json` Bun/TypeScript leaks), zero runtime dependencies, and zero `node:*` imports — shown by `tsdown` build passing `tsc -p tsconfig.build.json --noEmit`, `biome check`, `attw --pack .`, `publint`, static zero-`node:*` and zero-exported-`any` audits, identical Vitest unit/contract pass on Node 20+ and Bun, and a green Miniflare (`workerd`) smoke suite.
- R8 (parent R1, OKR-2, OKR-3): Contributors and CI pipelines can run automated pre-ship verification gates in GitHub Actions (lint, strict typecheck, Node 20+ and Bun Vitest matrix, `tsdown` + `attw`/`publint` + zero-`node:*` audit, and Miniflare `workerd` smoke test) plus an opt-in live sandbox integration harness gated on `KASHIER_TEST_*` env vars strictly inside `test/integration/` — shown by GitHub Actions CI running green and `test/integration/` skipping cleanly when sandbox credentials are absent.
- R9 (parent R1, AD-10, OKR-3): Developers can execute the dev-only, tarball-excluded sandbox probe script (`scripts/probe-sandbox.ts`) against Kashier sandbox (`test-api.kashier.io`, `test-fep.kashier.io`) to settle `OQ-1`–`OQ-5` (or document account-gated confirmations/safe unions) and record sanitized contract fixtures under `test/contract/fixtures/` — shown by running the probe script, capturing sanitized JSON fixtures for `OQ-1`–`OQ-5`, and recording verified outcomes that unlock wire-type freeze for `E02`, `E03`, and `E05`.

## Constraints

- C1 (INV-1, AD-1): Strict tenant isolation — zero module-level mutable state, zero default singleton export, and zero `process.env` reads anywhere under `src/`.
- C2 (INV-2, AD-3, AD-9): Zero runtime dependencies and Web Standards only — `0` external production dependencies, `0` `node:*` imports in `src/` and `dist/`, and `tsconfig.build.json` restricted to `ES2022` + `DOM` with `"types": []`.
- C3 (INV-3, AD-6): Fail-closed async Web Crypto — constant-time `crypto.subtle` HMAC-SHA256 with strict 64-character hex validation and strictly `string` amounts for `Kashier-Hash`.
- C4 (INV-4, AD-7): Safe financial retries — default retries apply strictly to `GET` requests; mutating `POST`/`PUT`/`DELETE` calls default to `0` retries and never emit fabricated `Idempotency-Key` headers.
- C5 (INV-5, AD-4, AD-8): No secret leakage — `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, and `api-key` are always redacted in `KashierError`, JSON serialization, and telemetry hooks.
- C6 (INV-6, AD-5, AD-9): Strict public types and raw wire fidelity — zero `any` in exported `.d.mts`/`.d.cts`, raw-faithful wire keys with explicit companion helpers, and clean `attw --pack .` + `publint` dual ESM/CJS exports.

## Done when

- Concurrent test and live `Kashier` instances run in the same process with zero module-level mutable state, zero `process.env` reads, and explicit `ksk_test_`/`ksk_live_` mismatch rejection while allowing legacy unprefixed Secret Keys (`INV-1`, `AD-1`, `AD-2`).
- Official `Kashier-Hash` vector (`606a8a13...`) passes via async constant-time Web Crypto (`AD-6`), all 8 Kashier error envelopes normalize with secrets redacted while HTTP `200` declines return typed payloads (`AD-4`, `INV-5`), and `GET`-only default retries plus swallowed-error telemetry hooks pass unit/contract tests (`AD-7`, `AD-8`).
- `100%` of offline Vitest unit and contract suites pass on Node 20+ and Bun, `tsdown` builds dual ESM/CJS with `0` `node:*` imports, `0` `any` in exported `.d.mts`/`.d.cts`, `0` `attw --pack .` and `publint` errors, Miniflare (`workerd`) smoke suite passes, and GitHub Actions CI gates run clean (`OKR-2`, `AD-9`).
- `scripts/probe-sandbox.ts` resolves `OQ-1`–`OQ-5` against Kashier sandbox (or documents account-gated confirmations/safe unions) and writes sanitized fixtures to `test/contract/fixtures/` (`OKR-3`, `AD-10`).

## Boundaries

- Belongs to sibling epics: Payment Sessions v3 and redirect verification (`epic-02-payment-sessions`), Orders and lifecycle mutations (`epic-03-orders-reconciliation`), Webhook verifiers and `kashier-sdk/webhooks` subpath (`epic-04-webhooks`), Saved Cards and CIT/MIT recurring (`epic-05-tokens-recurring`), and Payment Links, Customers, and reference helpers (`epic-06-links-customers-reference`).
- Local non-goals: No global singleton client, no `process.env` loading inside `src/`, no runtime dependencies or `node:*` imports, no fabricated `Idempotency-Key` header, and no resource-specific endpoint wrappers.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R1), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Epic map (E01), Deferred decisions and risks (OQ-1–OQ-5)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Context and inherited invariants, Invariants and decisions (AD-1–AD-10), Consistency conventions, Stack, Structural seed and operations, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-11–AD-15), Stack
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml, sections public_exports, client_config, http_transport, crypto_primitives, error_hierarchy, telemetry_hooks, shared_types_and_sentinels, sandbox_probe_contract

## Notes

- Decision: 2026-11-29 — No `prd-epic` needed; Initiative PRD (`E01`, `OKR-1`–`OKR-3`, `INV-1`–`INV-6`) and Architecture Spine (`AD-1`–`AD-10`) already settle all `E01` behavior, failure paths, and verification criteria (`OQ-1`–`OQ-5` are `E01` sandbox probe deliverables under `R9`, not open product questions blocking `E01`).
- Decision: 2026-11-29 — Approved 3-story linear split (`1` → `2` → `3`) with `risk: high` and `plan_checkpoint = true` on all three entries, keeping offline Stories 1–2 decoupled from the live-sandbox HITL probe in Story 3.
- Decision: 2026-11-29 — Story 2 verifies `R8` by executing all 5 CI gates locally and validating `.github/workflows/ci.yml` (no live GitHub push required during Story 2 build).
- Decision: 2026-11-29 — Kashier test credentials are available for Story 3 (supplied strictly via local gitignored env vars at probe runtime; never stored in repo tickets or fixtures).
- High-risk check: Before closing `epic-01-core-client`, inspect the packed tarball via `npm pack --dry-run` (confirming only `dist/` ships and `scripts/probe-sandbox.ts` is excluded), spot-check generated `.d.mts`/`.d.cts` declarations for ambient type or `any` leaks, and scan `test/contract/fixtures/` for any unredacted credentials or live MIDs.
- Decision: 2026-11-29 — Closed `epic-01-core-client` (`status: done`; stories `1.1`, `1.2`, `1.3` marked `done`) after independent Closure validation passed all `Done when` criteria, `R1`–`R9`, `C1`–`C6`, retrospective remediations `AI-1`–`AI-4` (commit `bc72c97`), and the High-risk check (8-file tarball excluding `scripts/`, 0 `any`/ambient leaks in `.d.mts`/`.d.cts`, 0 PII/secrets in fixtures). `AI-5` applied to `E02`, `E03`, `E05`, and initiative; `AI-6` remains deferred.
