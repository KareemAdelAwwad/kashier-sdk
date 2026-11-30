---
type: epic
title: "Orders, Reconciliation & Lifecycle Operations"
parent: initiative-kashier-sdk-v1
covers:
  - R3
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - _bmad-output/research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
  - AGENTS.md
companions: []
after:
  - epic-01-core-client
refined: true
risk: high
---

# Orders, Reconciliation & Lifecycle Operations

## Description

Deliver canonical order lookup (`GET /v3/payment/orders`), transaction listing, details, and export, raw-faithful `reconcilation` (single-`i`) types paired with explicit retry-safety companion helpers (`isSafeToRetry` / `getReconciliationStatus` handling HTTP `200` declines, `reconcilation: "OK"` on confirmed failures, and non-terminal `UNKNOWN`/`INITIATED` states), and Refund, Void, Capture, and Reversal order mutations routed per `E01` sandbox probe `OQ-5`, plus opt-in sandbox integration coverage.

## Outcome

Callers reconcile any Kashier order truthfully — including HTTP `200` declines and ambiguous `UNKNOWN` outcomes — determine unambiguously whether retry is safe without risking double charges, and execute full/partial refunds, voids, captures, and reversals cleanly (`OKR-1`, `OKR-3`).

## Requirements

- R1 (parent R3, AD-2, AD-4, AD-5): Callers can query canonical Kashier order status (`GET api/v3/payment/orders` with required `search` parameter for `merchantOrderId` matching and raw `secretKey` auth) returning raw-faithful order and transaction-attempt payloads — preserving Kashier's literal `reconcilation` (single-`i`) wire key and `"NA"` sentinel fields, stripping runtime `undefined` query keys without forwarding unknown parameters, honoring trailing `RequestOptions`, and returning HTTP `200` business-level declines without throwing — shown by offline contract tests covering successful orders, HTTP `200` declined orders, `UNKNOWN`/`INITIATED` outcomes, `"NA"` sentinels, and query-param sanitization.
- R2 (parent R3, AD-2, AD-4, AD-5): Callers can list transactions (`GET api/v2/aggregator/transactions`), inspect individual transaction details (`GET api/v2/aggregator/transactions/{id}`), and export transactions (`GET api/v3/payment/export`) over `api` with raw `secretKey` auth — preserving paginated list envelopes without double-nesting `.data.data`, unwrapping single-record transport wrappers cleanly, stripping runtime `undefined` query keys without forwarding unknown parameters, and honoring trailing `RequestOptions` — shown by offline contract tests verifying host/auth metadata, pagination preservation, single-record unwrapping, export response handling, and query-param sanitization.
- R3 (parent R3, AD-4, AD-5, AD-7, INV-4): Callers can unambiguously assess order reconciliation truth and retry safety via pure, explicitly typed companion helpers (e.g., `isSafeToRetry` and `getReconciliationStatus`, exposed on `client.orders` and as standalone root helpers, with exact signatures locked in `arch-epic-orders-reconciliation`) that evaluate `status` and `reconcilation` together — explicitly distinguishing confirmed failures (including HTTP `200` declines where `reconcilation: "OK"` confirms a failed payment rather than approval), terminal successes (`CAPTURED`, `AUTHORIZED`, `REFUNDED`, `PARTIALLY_REFUNDED`, `VOIDED`, `REVERSED`), and non-terminal ambiguous states (`UNKNOWN` transaction or `INITIATED`/`PENDING` order, such as sandbox card trigger `05/37`, where blind retry risks double-charging) — shown by deterministic unit tests covering the full matrix of order status, transaction status, and `reconcilation` (`OK`, `NA`, `Failed`, `Not_Exists`, absent) combinations.
- R4 (parent R3, AD-2, AD-4, AD-7, AD-10, INV-4, OQ-5): Callers can execute full and partial `REFUND` (`transaction.amount`, optional `targetTransactionId` and `reason`, post-settlement from available balance), `VOID` / authorization release (`PUT fep/v3/orders/{orderId}` with `apiOperation: 'VOID'`), `CAPTURE` (full or partial capture of a `manualCapture: true` hold with optional `autoVoid: true` to release remainder, documenting the 7/30-day hold window), and POS/BNPL `REVERSAL` (`PUT api/v3/payment/reversal/{orderId}` with optional `reason`, documenting POS/BNPL-only scope) aligned to verified `OQ-5` sandbox probe findings — defaulting strictly to `0` automatic retries, never emitting a fabricated `Idempotency-Key` header, honoring trailing `RequestOptions`, and returning HTTP `200` business-level outcomes without throwing — shown by offline contract tests against `E01`'s `oq-5-order-mutations.json` fixtures verifying exact host/path routing, request serialization, `0`-retry enforcement, and 8-shape error normalization.
- R5 (parent R3, OKR-2, OKR-3): Developers and CI can verify `epic-03-orders-reconciliation` end to end via offline Node 20+ and Bun Vitest unit/contract suites, Miniflare (`workerd`) runtime smoke coverage, dual ESM/CJS `tsdown` + `audit:dist` + `attw --pack .` + `publint` + zero-`node:*`/zero-`any` audits, and opt-in live test-mode sandbox integration tests (`test/integration/orders.sandbox.test.ts`, reusing `loadSandboxEnv()`) exercising live order lookup, transaction reads/export, and `OQ-5` mutation routing/error normalization while recording sanitized wire fixtures — shown by green offline, `workerd`, and packaging gates plus an opt-in sandbox integration test that passes with `KASHIER_TEST_*` credentials and skips cleanly when absent.

## Constraints

- C1 (INV-1, AD-1, AGENTS.md): Strict tenant isolation and private resource construction — `client.orders` is constructed privately inside `Kashier` from `#http` and `#credentials`, frozen via `Object.freeze`, and typed strictly as a public `OrdersResource` interface (never exporting internal factory `createOrdersResource`, `HttpClient`, or `MerchantCredentials`), with zero module-level mutable state and zero `process.env` reads under `src/`.
- C2 (INV-2, AD-3, AD-9, AGENTS.md): Zero runtime dependencies and Web Standards only — `0` external production dependencies and `0` `node:*` imports in `src/` and `dist/`, compiling cleanly under `tsconfig.build.json` (`"types": []`, `exactOptionalPropertyTypes: true`) without non-global `this` binding on `globalThis.fetch`.
- C3 (INV-4, AD-7, AGENTS.md): Zero blind retries on financial writes — `REFUND`, `VOID`, `CAPTURE`, and `REVERSAL` `PUT` mutations default strictly to `0` automatic retries (retrying only on explicit per-call `options.maxRetries > 0`) and never emit a fabricated `Idempotency-Key` header; `GET` reads inherit `HttpClient`'s safe `GET` retry policy, and SDK-managed `Authorization` headers cannot be overwritten by caller `options.headers`.
- C4 (INV-5, AD-4, AGENTS.md): No secret leakage, fixture hygiene, and truthful HTTP `200` handling — `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, and `api-key` are always redacted via `src/core/errors.ts` canonical utilities across errors and telemetry hooks; HTTP `200` business declines return typed payloads rather than throwing; committed fixtures under `test/contract/fixtures/*.json` mask MIDs (`MID-TEST-REDACTED`), redact PII/secrets/hashes/UUIDs, and pass `test/contract/sandbox-fixtures.test.ts`.
- C5 (INV-6, AD-5, AD-9, AGENTS.md): Strict public types and raw wire fidelity — `0` `any` in exported `.d.mts`/`.d.cts`, explicit `| undefined` on all optional public properties (`exactOptionalPropertyTypes: true`), exact Kashier wire keys preserved (`reconcilation` single-`i`, `"NA"` sentinels, zero runtime key renaming or proxying), and clean `audit:dist`, `attw --pack .`, `publint`, and `npm pack --dry-run` gates.
- C6 (AGENTS.md): Modular resource layout and DRY internal helper reuse — organize orders under `src/resources/orders/` into focused, acyclic files (e.g., `types.ts`, pure reconciliation/retry-safety helpers, and `index.ts` for HTTP wiring and barrel re-exports; keeping files roughly under ~500 lines and preserving `src/index.ts` → `src/client.ts` → `src/resources/*` → `src/core/*` + `src/types/*`) instead of a monolithic `src/resources/orders.ts`; reuse existing shared types and helpers (`OrderStatus`, `TransactionStatus`, `ReconciliationStatus`, `NotApplicableSentinel`, `isNotApplicableSentinel`, `normalizeSentinel` from `src/types/common.ts`, `isPlainRecord`/`redactObject` from `src/core/errors.ts`, and `loadSandboxEnv()` from `test/integration/_env.ts`).

## Done when

- Canonical order lookup (`GET api/v3/payment/orders`) and transaction list/detail/export endpoints return raw-faithful wire types (preserving `reconcilation` and `"NA"` sentinels, never throwing on HTTP `200` business declines, `AD-4`, `AD-5`) and pass offline contract tests on Node 20+ and Bun.
- Explicit retry-safety and reconciliation companion helpers distinguish confirmed failures (including HTTP `200` declines with `reconcilation: "OK"`), terminal successes, and non-terminal `UNKNOWN`/`INITIATED`/`PENDING` outcomes, while financial mutations enforce `0` default retries and never emit fabricated `Idempotency-Key` headers (`INV-4`, `AD-7`).
- `REFUND`, `VOID` (`PUT fep/v3/orders/{orderId}`), `CAPTURE` (`autoVoid`), and `REVERSAL` (`PUT api/v3/payment/reversal/{orderId}`) mutations align to verified `OQ-5` sandbox probe findings (`oq-5-order-mutations.json`) and pass offline contract tests and opt-in test-mode sandbox integration tests (skipping cleanly when `KASHIER_TEST_*` credentials are absent, `OKR-3`).
- Modular `src/resources/orders/` implementation passes all cross-runtime and packaging gates (`biome check .`, `typecheck:build`, Node 20+ & Bun Vitest, Miniflare `workerd` smoke suite, `audit:dist`, `attw --pack .`, `publint`, `0` `node:*` imports, `0` exported `any`, and sanitized fixture checks, `OKR-2`, `AGENTS.md`).

## Boundaries

- Belongs to sibling epics: Core transport, `GET`-only retry engine, 8-shape error normalizer, and shared status/sentinel types (`epic-01-core-client`); Payment Sessions (`epic-02-payment-sessions`); Webhook delivery logs and verification (`epic-04-webhooks`); Saved card MIT/CIT charging (`epic-05-tokens-recurring`); Payment Links and reference helpers (`epic-06-links-customers-reference`).
- Local non-goals: No automatic retries on financial mutations (`INV-4`), no runtime property renaming/proxying of wire keys (`AD-5`), no Direct API payment rails (`v1.2`), and no settlement/balance reporting (deferred to `v1.2`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R3), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Shared nouns and seams, Journeys (UJ-1, UJ-2), Epic map (E03), Deferred decisions and risks (OQ-5, OQ-6)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-5, AD-7, AD-9, AD-10), Consistency conventions, Contract index, Capability map, Explicitly deferred decisions
- research — _bmad-output/research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md, sections 2.1 (Transactions & Order operations), 5.1 (Order Reconciliation & Mutations), 6.2 (Sandbox & Production Traps), 8.1 (Feature Matrix)
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, section OQ-5
- engineering-rules — AGENTS.md, sections 1–6 (Modular Resource Layout, DRY Helpers, Cross-Runtime Invariants, Fixture Hygiene, Wire Fidelity & ADRs, Public API & Verification Gates)

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, dual-host `api`/`fep` transport, 8-shape error normalizer, shared status and `"NA"` sentinel helpers, opt-in sandbox harness, and sandbox probe outcomes for `OQ-5`.
- Decision: 2026-11-29 — `OQ-5` settled by `E01` sandbox probe ADR (`docs/decisions/adr-sandbox-probe-wire-contracts.md`, fixtures in `test/contract/fixtures/probe-summary.json` and `test/contract/fixtures/oq-5-order-mutations.json`): `REFUND` and `CAPTURE` (`autoVoid`) reach order lookup on both `PUT fep/v3/orders/{orderId}` and `PUT api/v3/payment/{refund,capture}/{orderId}`; `VOID` must route to `PUT fep/v3/orders/{orderId}` (`api` route returns `Not Found`); `REVERSAL` must route to `PUT api/v3/payment/reversal/{orderId}` (`fep` rejects `REVERSAL` with HTTP `400` even with a `transaction` payload).
- Decision: 2026-11-30 — No `prd-epic` needed; Initiative PRD (`E03`, `UJ-1`, `UJ-2`, `OKR-1`, `OKR-3`, `INV-1`–`INV-6`), Architecture Spine (`AD-1`–`AD-5`, `AD-7`, `AD-9`, `AD-10`), Phase 0 Research (§2.1, §5.1, §6.2, §8.1), `E01` sandbox probe ADR (`OQ-5`), and `AGENTS.md` already settle all `E03` product behavior, business rules, edge cases, and OKR proof points.
- Note: 2026-11-30 — Handoff items for Winston (`arch-epic-orders-reconciliation`): (1) `AGENTS.md` §1 (distilled from `E02` retrospective `AI-4`) supersedes the Architecture Spine Capability Map's single-file `src/resources/orders.ts` scaffold with focused, acyclic modules under `src/resources/orders/`; (2) lock canonical route choice for `REFUND` and `CAPTURE` (`PUT fep/v3/orders/{orderId}` vs. `PUT api/v3/payment/{refund,capture}/{orderId}` per `OQ-5`); (3) lock exact public method/helper names and signatures (`isSafeToRetry`, `getReconciliationStatus`, standalone exports, `OrdersResource` methods); (4) specify live response/pagination/export wire envelopes for `GET /v3/payment/orders`, `GET /v2/aggregator/transactions[/{id}]`, and `GET /v3/payment/export` (flagging any unprobed live envelope nuances as `OQ-E03-*` observations for the opt-in sandbox story, as done for `OQ-E02-1`); and (5) confirm whether auto-pagination async iterators stay deferred to `v1.1` per Architecture Spine `Explicitly deferred decisions`.
