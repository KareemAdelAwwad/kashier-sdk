---
type: initiative
title: "Kashier TypeScript SDK v1"
parent: none
sources:
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
companions:
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
after: []
risk: high
---

# Kashier TypeScript SDK v1

## Description

Build and publish `kashier-sdk`, a standalone, zero-dependency, TypeScript-first SDK for the Egyptian payment gateway Kashier across Node.js 20+, Bun, and Cloudflare Workers. Grounded in the finalized Initiative PRD and Architecture Spine, v1.0 covers multi-tenant client transport, Payment Sessions v3, Orders and lifecycle operations, Webhooks verification and management, Saved Cards and CIT/MIT recurring billing, and Payment Links, Customers, and reference lookups.

## Outcome

TypeScript developers and multi-tenant SaaS backends eliminate fragile hand-rolled Kashier HTTP and HMAC glue across platform subscription billing (`UJ-1`) and tenant Bring-Your-Own-Kashier checkout (`UJ-2`), proving `0` custom Kashier glue files in staging and targeting `0` double-charge incidents and `0` signature-verification bugs over the first 30 days in production (`OKR-1`).

## Requirements

- R1 (E01): Developers can instantiate isolated multi-tenant `Kashier` clients across Node 20+, Bun, and Cloudflare Workers with automatic dual-host (`api`/`fep`) routing, mode-vs-prefix credential validation, Web Crypto HMAC-SHA256 engine and `Kashier-Hash` signer, 8-shape secret-redacted errors, optional redacted telemetry hooks (`onRequest`/`onResponse`/`onError`), safe `GET`-only retries, shared base domain types (`ChargeCurrency`, base status unions) and `"NA"` sentinel helpers, clean dual ESM/CJS packaging (replacing starter `package.json`/`tsconfig.json` leaks), opt-in sandbox integration harness, and pre-freeze sandbox probe script — shown by concurrent test/live instantiation with zero global state, passing vector `606a8a13...`, normalizing all 8 error envelopes, passing cross-runtime tests plus `attw`/`publint` and zero-`node:*` checks, and resolving `OQ-1`–`OQ-5`.
- R2 (E02): Backends can create, list, and inspect v3 Payment Sessions (`14` status states plus `"NA"` sentinel handling), configure strict chargeable currencies (`EGP`/`USD`/`GBP`/`EUR`), payment methods, and iframe `postMessage` event types, and verify redirect callback signatures in constant time — shown by creating a session returning `sessionUrl` and verifying return URL signatures with absent fields coerced to literal `'null'` and `mode`/`signature` excluded.
- R3 (E03): Callers can query canonical order status and transactions, assess retry safety unambiguously across HTTP `200` declines, `reconcilation` outcomes, and non-terminal `UNKNOWN`/`INITIATED` states, and execute Refund, Void, Capture, and Reversal lifecycle mutations — shown by reconciling declined or ambiguous orders via retry-safety helpers and executing full/partial refunds, voids, captures, and reversals against Kashier orders.
- R4 (E04): Multi-tenant applications can verify raw payment webhooks (sorted `signatureKeys`, strict RFC 3986 value-only encoding, signed-field integrity guard, ignoring `data.hash`), payout webhooks (`transferApiKey`, unsorted raw), and unified mixed-endpoint dispatches via standalone `kashier-sdk/webhooks` or client methods, and manage `/v2/webhooks` subscriptions, events catalog, delivery logs, `429`-aware resend, and test deliveries — shown by passing vector `9610477b...` and payout vectors in constant time across Node 20+, Bun, and `workerd`, and programmatically registering, testing, and resending tenant webhooks.
- R5 (E05): Applications can vault and manage customer card tokens via customer (`/v3/cards/*`) and merchant admin (`/v3/payment/tokenization/*`) scopes, initiate recurring-consent Payment Sessions, and execute CIT (`ECOMMERCE` plus CVV/3DS) and MIT (`MOTO` and recurring agreement) Pay-with-Token charges — shown by saving a card at checkout, listing masked tokens, executing MIT charges with `agreementId` without CVV/3DS, surfacing `MEEZA_NOT_ALLOWED` cleanly, and revoking tokens.
- R6 (E06): Tenants can create, share, and track fixed and itemized Payment Links (`invoiceItems`, stats, events, `USD_VIRTUAL`), manage reusable `C-...` Customer profiles, and read reference constants, fee calculations, discounts, exchange rates, and bank installment plans — shown by creating and sharing an itemized Payment Link for a Customer, querying live fees/rates/installments (preserving `minimunInstallmentAmount` with helpers), and tracking link status.

## Constraints

- C1 (INV-1, AD-1): Strict tenant isolation — zero module-level mutable state, zero implicit `process.env` reads, and zero credential or config leakage across concurrent `Kashier` instances.
- C2 (INV-2, AD-3): Zero runtime dependencies and Web Standards only — `0` external production dependencies and `0` `node:*` imports under `src/`, relying strictly on Web Standard `fetch`, `crypto.subtle`, `TextEncoder`, and `AbortSignal` with injectable `fetch`.
- C3 (INV-3, AD-6): Fail-closed cryptographic verification — async constant-time `crypto.subtle.verify`, strict 64-char hex validation, literal `'null'` redirect coercion, RFC 3986 value-only payment webhook encoding, raw unsorted payout webhook verification, and mandatory signed-field integrity checks (`status`, `amount`, `currency`, `merchantOrderId`).
- C4 (INV-4, AD-7): No blind retries on financial writes — automatic retry/backoff defaults strictly to idempotent `GET` reads; `POST`/`PUT`/`DELETE` mutations default to `0` retries and never emit fabricated `Idempotency-Key` headers.
- C5 (INV-5, AD-4, AD-8): No secret leakage in errors or logs — `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, and `api-key` are always redacted in `KashierError`, serialized JSON, and swallowed-error telemetry hooks; HTTP `200` business declines return typed payloads rather than throwing.
- C6 (INV-6, AD-5, AD-9): Strict public types and verified dual-format package — zero `any` in exported `.d.mts`/`.d.cts`, raw-faithful wire keys with explicit companion helpers, dual ESM/CJS exports (`.` and `./webhooks`), passing `attw --pack .` and `publint`.

## Done when

- **Multi-tenant SaaS adoption (`OKR-1` — baseline: custom hand-rolled code per project; owners: `E01`–`E06`):** Both `UJ-1` (platform SaaS recurring subscriptions) and `UJ-2` (multi-tenant BYOK checkout) run end-to-end in staging with `0` custom Kashier HTTP/HMAC glue files (Passable), targeting `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production (Good), instrumented via `E01` redacted telemetry hooks (`AD-8`) and consumer logs.
- **Cross-runtime & packaging quality (`OKR-2` — baseline: new empty starter repo; owners: `E01`, `E04`, plus per-epic opt-in sandbox tests across `E02`–`E06`):** `100%` of offline unit and contract tests pass identically on Node 20+ and Bun, `0` `node:*` imports exist in `dist/`, `0` `attw --pack .` and `publint` errors occur (Passable), and the Cloudflare Workers (`workerd` via Miniflare) smoke suite plus opt-in Kashier sandbox integration suite pass (Good).
- **Security & wire fidelity (`OKR-3` — baseline: 5 open spec-vs-doc drifts in Phase 0 audit; owners: `E01`–`E06`):** `100%` of official HMAC vectors (`606a8a13...`, `9610477b...`, redirect `'null'`, payout raw/unsorted) pass, all `8` Kashier error shapes normalize cleanly, and all `5` sandbox probes (`OQ-1`–`OQ-5`) resolve against Kashier sandbox (or are confirmed/safe-union-typed where account-gated) before `v1.0` type freeze (Passable), with the test-mode E2E sandbox suite green across sessions, orders, refunds/voids, tokens, webhooks, and links (Good).
- **Package integrity counter-metrics:** Published `kashier-sdk` tarball ships `0` external runtime dependencies, `0` `any` types in exported `.d.mts`/`.d.cts`, and `0` unprobed spec assumptions in v1.0 wire serializers.

## Boundaries

- Deferred to v1.1+: Payouts & Beneficiaries (`v1.1`), Balance/Settlements & Direct API payment rails (`v1.2`), Payment Pages/Catalog/Bulk XLSX Batches (`v1.3`), and POS & Terminals `kashier-sdk/pos` (`v1.4`).
- Non-goals (never in v1.0): Legacy query-string HPP / `kashier-checkout.js` and Fawry; fake managed Subscriptions or native Split Payments; UI/React/Next.js checkout components; built-in DB/ORM/cron schedulers; global singleton client or `process.env` loading; framework-specific middleware wrappers.
- Touch point: Kashier Core API (`[test-]api.kashier.io`) — consumed via raw-auth JSON REST transport; owner: `epic-01-core-client`.
- Touch point: Kashier FEP (`[test-]fep.kashier.io`) — consumed via raw-auth and `Kashier-Hash` JSON REST transport for order mutations, Pay-with-Token, and `/v3/cards/*`; owner: `epic-01-core-client`.
- Touch point: Kashier Hosted Checkout (`payments.kashier.io`) — consumed externally via `sessionUrl` redirects, return URL query strings, and iframe `postMessage` contracts; owner: `epic-02-payment-sessions`.
- Touch point: Consuming Application (author's Bun/Elysia + Next.js multi-tenant SaaS staging and production environments measuring `OKR-1`) — consumes `kashier-sdk` and redacted telemetry hooks externally; owner: consuming application (instrumented via `epic-01-core-client`).
- Touch point: npm packaging, TypeScript module-resolution toolchain, and GitHub Actions CI (`package.json`, `tsconfig.build.json`, `tsdown.config.ts`, `attw`, `publint`, Miniflare `workerd`) — configured for dual ESM/CJS distribution and cross-runtime verification; owner: `epic-01-core-client` (`./webhooks` subpath extended by `epic-04-webhooks`).
- Tracer path: Instantiate an isolated per-tenant `Kashier` client (`E01`), create a Payment Session and verify its redirect callback (`E02`), register and verify signed payment webhooks (`E04`), reconcile order truth and run refunds/voids or recurring MIT token charges (`E03`, `E05`), and issue itemized Payment Links with customer and reference lookups (`E06`).

## References

- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Scope and non-goals, Invariants, Shared nouns and seams, Journeys, Epic map, Deferred decisions and risks
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-10), Consistency conventions, Stack, Structural seed and operations, Contract index, Capability map

## Notes

- Open question: OQ-1 — Confirm via E01 sandbox probe whether `POST /v3/payment/sessions` expects `connectedAccount` as `string` or `{ merchantId }`; `epic-02-payment-sessions` waits before type freeze.
- Open question: OQ-2 — Confirm via E01 sandbox probe whether `GET /v3/cards/customer` and `DELETE /v3/cards/tokens/{token}` require `Authorization` + `Kashier-Hash` or `Kashier-Hash` only (plus `DELETE` `merchantId` param); `epic-05-tokens-recurring` waits before type freeze.
- Open question: OQ-3 — Confirm via E01 sandbox probe Payment Session `customer` optionality, accepted `type` values (`"external"` vs. `"one-time"`), raw vs. URI-encoded `merchantRedirect`, and `order` vs. `merchantOrderId` on recurring sessions; `epic-02-payment-sessions` and `epic-05-tokens-recurring` wait before type freeze.
- Open question: OQ-4 — Confirm via E01 sandbox probe Pay-with-Token `CONTAUTH` vs. `RECURRING` and `installments.planId` vs. `plandId`; `epic-05-tokens-recurring` waits before type freeze.
- Open question: OQ-5 — Confirm via E01 sandbox probe dedicated `PUT api/v3/payment/{refund,void,capture,reversal}/{orderId}` vs. unified `PUT fep/v3/orders/{orderId}`, FEP `REVERSAL` acceptance, and `autoVoid`/`targetTransactionId` behavior; `epic-03-orders-reconciliation` waits before type freeze.
- Parked: OKR-1 Excellent (reuse unchanged across `2+` separate projects), OKR-2 Excellent (zero breaking public API changes across v1.x minor releases), and OKR-3 Excellent (automated CI OpenAPI drift check) — post-v1.0 adoption and release-governance targets outside v1.0 epic scope (see Architecture Spine `Explicitly deferred decisions`).
- Decision: 2026-11-29 — Package name locked as `kashier-sdk`; PRD `OQ-6` (wire-typo and sentinel ergonomics) resolved by Architecture Spine `AD-5` (raw-faithful wire keys + companion helpers), and `createOrderHash` `amount` locked as strictly `string` by `AD-6`.
- Decision: 2026-11-29 — Approved verbatim 6-epic split from PRD Epic Map in build order `1`–`6`; kept flat dependency fan-out (`E02`, `E03`, `E04`, `E06` after `E01`; `E05` after `E01`, `E02`, `E04`) with `E01` owning shared `src/types/` and `"NA"` sentinel helpers (declined serializing `E05` after `E03`).
- Decision: 2026-11-29 — `epic-01-core-client` owns the GitHub Actions CI and release verification workflow (extended by `epic-04-webhooks` for `./webhooks`).
