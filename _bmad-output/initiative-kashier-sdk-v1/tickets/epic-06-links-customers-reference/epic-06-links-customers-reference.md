---
type: epic
title: "Payment Links, Customers & Reference Helpers"
parent: initiative-kashier-sdk-v1
covers:
  - R6
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - _bmad-output/research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md
  - AGENTS.md
companions: []
after:
  - epic-01-core-client
refined: true
risk: medium
---

# Payment Links, Customers & Reference Helpers

## Description

Deliver fixed and itemized Payment Links (`/v2/payment-link` CRUD, share, re-share, create-and-share, stats, events, `invoiceItems`, `USD_VIRTUAL`), reusable `C-...` Customer profile management (`/v2/customers` CRUD, customer payment links, audit logs), and read-only reference helpers (`/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate`, and `/merchant/installments/*` bank/plan lookups preserving `minimunInstallmentAmount` with companion helpers), alongside shared internal validation extraction (`src/core/validation.ts`), `dist/webhooks.*` subpath isolation hardening, and cross-runtime plus opt-in sandbox integration coverage.

## Outcome

Tenants create, share, and track fixed or itemized invoice Payment Links tied to reusable Customer profiles and query live fees, exchange rates, discounts, and bank installment plans without hand-rolled glue (`OKR-1`, `OKR-3`).

## Requirements

- R1 (parent R6, AD-2, AD-5, AD-7, OKR-1, OKR-3): Tenants can manage fixed and itemized Payment Links via `client.paymentLinks` on `api` across the full `/v2/payment-link` lifecycle (create fixed or itemized with verified `invoiceItems` and `USD_VIRTUAL` currency support, list/search, get, update, soft-delete, share, re-share, create-and-share, stats, and events) — authenticating with raw `secretKey` (`Authorization: <secretKey>`, no `Bearer ` prefix), validating path segments/URLs/inputs pre-flight with `KashierConfigError`, stripping runtime `undefined` query/body keys, honoring trailing `RequestOptions`, defaulting all `POST`/`PUT`/`DELETE` mutations strictly to `0` retries with zero fabricated `Idempotency-Key` headers (`INV-4`), inheriting safe `GET` retries on reads, and normalizing all `8` error envelopes with secrets redacted — shown by offline unit/contract tests covering all `/v2/payment-link` operations, `invoiceItems`/`USD_VIRTUAL`, `0`-retry mutations, and secret redaction on Node 20+ and Bun.
- R2 (parent R6, AD-2, AD-5, AD-7, OKR-1, OKR-3): Tenants can manage reusable `C-...` Customer profiles via `client.customers` on `api` across the full `/v2/customers` lifecycle (create, list/search, get, update, delete, customer payment links lookup, and customer audit logs) — authenticating with raw `secretKey`, enforcing path-segment traversal guards, stripping runtime `undefined` query/body keys, honoring trailing `RequestOptions`, defaulting `POST`/`PUT`/`DELETE` mutations strictly to `0` retries with zero fabricated `Idempotency-Key` headers (`INV-4`), inheriting safe `GET` retries on reads, and normalizing all `8` error envelopes with secrets redacted — shown by offline unit/contract tests covering all `/v2/customers` operations, `0`-retry mutations, and secret redaction on Node 20+ and Bun.
- R3 (parent R6, AD-2, AD-5, OKR-1, OKR-3): Applications can query read-only reference and catalog endpoints via `client.reference` on `api` — covering constants (`/v2/constants/*`), processing fee calculations (`/v2/payment-fees/calculate`), discounts (`/v2/discounts`), exchange rates (`/v3/payment/exchange-rate`, handling unwrapped success responses vs. standard error envelopes), and bank installment lookups (`/merchant/installments/*`, preserving raw `minimunInstallmentAmount` alongside ergonomic companion helpers per `AD-5`) — supporting both authenticated (`secretKey`) and unauthenticated (`auth: 'none'`) modes (`AD-2`), stripping runtime `undefined` query parameters, honoring trailing `RequestOptions`, inheriting safe `GET` retries on reads, and normalizing all `8` error envelopes with secrets redacted — shown by offline unit/contract tests covering authenticated/unauthenticated modes, unwrapped exchange-rate responses, and `minimunInstallmentAmount` helpers on Node 20+ and Bun.
- R4 (parent R6, AD-1, AD-9, INV-1, INV-2, INV-6, AGENTS.md §1–§2): All three domains are organized in modular, acyclic directories (`src/resources/payment-links/`, `src/resources/customers/`, `src/resources/reference/`, each file `<= ~500` lines, zero sibling cross-imports, superseding the Spine's single-file `payment-links.ts`/`customers.ts`/`reference.ts` scaffold per `AGENTS.md` §1) reusing a newly extracted internal `src/core/validation.ts` (consolidating duplicated string/int/URL/currency guards from `sessions` and `tokens` per `E05` `F-06`), constructed privately inside `Kashier` (`#http`, `#credentials`, frozen via `Object.freeze`, never exporting internal factories or `src/core/validation.ts` from `src/index.ts`), with `scripts/audit-dist.mjs` OXC AST isolation checks extended to ban `/v2/payment-link`, `/v2/customers`, `/v2/constants`, `/v2/payment-fees`, `/v2/discounts`, `/v3/payment/exchange-rate`, `/merchant/installments`, and the new internal resource factories from `dist/webhooks.{mjs,cjs}` and its transitive chunks — shown by static import/size checks, `client.test.ts` manifest assertions, and hardened `audit-dist.test.ts`.
- R5 (parent R6, OKR-2, OKR-3): Developers and CI can verify `epic-06-links-customers-reference` end to end via offline Node 20+ and Bun Vitest unit/contract suites, Miniflare (`workerd`) runtime smoke tests exercising `client.paymentLinks`, `client.customers`, and `client.reference` over Web Standards while keeping `kashier-sdk/webhooks` `100%` isolated, packaging/audit gates (`biome check .`, `typecheck:build`, `typecheck`, `tsdown`, OXC AST `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`), and an opt-in live test-mode sandbox integration suite (`test/integration/links-customers-reference.sandbox.test.ts`, reusing `loadSandboxEnv()`, settling any `OQ-E06-*` live wire observations, recording scrubbed fixtures passing `sandbox-fixtures.test.ts`, publishing `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` registered in `AGENTS.md` §5, syncing `contract.yaml`/`arch-epic`/`arch-spine`, and skipping cleanly when `KASHIER_TEST_*` credentials are absent) — shown by green offline, `workerd`, packaging, and opt-in sandbox gates.

## Constraints

- C1 (INV-1, AD-1, AGENTS.md): Strict tenant isolation and private resource construction — `client.paymentLinks`, `client.customers`, and `client.reference` are constructed privately inside `Kashier` from `#http` and `#credentials`, frozen via `Object.freeze`, and typed strictly as public interfaces (never exporting internal factories, `src/core/validation.ts`, `HttpClient`, or `MerchantCredentials`); zero module-level mutable state and zero `process.env` reads under `src/`.
- C2 (INV-2, AD-3, AD-9, AGENTS.md): Zero runtime dependencies and Web Standards only — `0` external production dependencies, `0` `node:*` or bare Node built-in imports, and `0` `process.env` reads in `src/` and `dist/`, compiling cleanly under `tsconfig.build.json` (`"types": []`, `exactOptionalPropertyTypes: true`) without non-global `this` binding on `globalThis.fetch`; `kashier-sdk/webhooks` subpath must remain `100%` isolated from `E06` modules and `HttpClient`.
- C3 (INV-3, AD-2, AGENTS.md): Explicit per-operation host and auth metadata — every `E06` route specifies `host: 'api'` and exact `auth: 'secretKey' | 'none'` (raw `Authorization: <secretKey>` with no `Bearer ` prefix on authenticated routes, zero auth headers on `auth: 'none'` public reference routes); SDK-managed auth headers cannot be overwritten by caller `options.headers`.
- C4 (INV-4, AD-7, AGENTS.md): No blind retries on mutating Payment Link or Customer writes — all `POST`/`PUT`/`DELETE` routes under `/v2/payment-link*` and `/v2/customers*` default strictly to `0` automatic retries (retrying only on explicit per-call `options.maxRetries > 0`) and never emit fabricated `Idempotency-Key` headers; `GET` reads inherit safe `GET` retries.
- C5 (INV-5, AD-4, AGENTS.md): No secret or PII leakage — `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `api-key`, and sensitive fields are always redacted via `src/core/errors.ts` across `KashierError`, `toJSON()`, and telemetry hooks; committed fixtures under `test/contract/fixtures/*.json` mask MIDs (`MID-TEST-REDACTED`), redact merchant PII (`storeName`, `store`, real emails), secrets (`ksk_*`), UUIDs, and hashes, and pass `test/contract/sandbox-fixtures.test.ts`.
- C6 (INV-6, AD-5, AD-9, AGENTS.md): Modular acyclic layout, DRY reuse, and strict dual-format exports — organize under `src/resources/{payment-links,customers,reference}/` (`<= ~500` lines per file, zero sibling cross-imports); preserve exact Kashier wire keys (`invoiceItems`, `USD_VIRTUAL`, `minimunInstallmentAmount`) with companion helpers (`AD-5`), explicit `| undefined` on all optional public properties (`exactOptionalPropertyTypes: true`), and `0` exported `any` in `.d.{mts,cts}`.

## Done when

- Fixed and itemized Payment Link endpoints (using verified `invoiceItems` and `USD_VIRTUAL` conventions) and `C-...` Customer profile endpoints enforce `0` default retries on mutations and pass offline Node 20+/Bun contract tests and opt-in sandbox tests (`UJ-2`, `OKR-1`, `OKR-3`).
- Read-only reference helpers handle both authenticated (`secretKey`) and unauthenticated (`none`) modes (`AD-2`), unwrap/preserve envelopes accurately (including unwrapped `GET /v3/payment/exchange-rate` success responses), and preserve `minimunInstallmentAmount` with companion helpers (`AD-5`).
- Shared internal `src/core/validation.ts` consolidates duplicated validation primitives (`E05` `F-06`) cleanly across `sessions`, `tokens`, and `E06` without leaking into public exports or `dist/webhooks.*`.
- All exported types compile with `0` `any` under `tsconfig.build.json` (`INV-6`), and Node 20+, Bun, Miniflare `workerd`, hardened `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`, and opt-in sandbox gates all pass (`OKR-2`, `OKR-3`).

## Boundaries

- Belongs to sibling epics: Core client, HTTP transport, auth modes, shared `ChargeCurrency` types, and 8-shape error normalizer (`epic-01-core-client`); Payment Sessions (`epic-02-payment-sessions`); Order reconciliation (`epic-03-orders-reconciliation`); Webhooks (`epic-04-webhooks`); Saved Card tokens scoped by `customerReference` (`epic-05-tokens-recurring`).
- Local non-goals: No standalone Invoices API (Kashier models invoices via `/v2/payment-link`), no Payment Pages or Product Catalog (`v1.3`), and XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/customers/import`) remain deferred to `v1.3`.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R6), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Shared nouns and seams, Journeys (UJ-2), Epic map (E06)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-10), Consistency conventions, Contract index, Capability map
- research — _bmad-output/research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md, sections Payment Links, Customers, Reference / Fees / Discounts / Exchange Rate / Installments
- engineering-rules — AGENTS.md, sections 1–6 (Modular Resource Layout, DRY Helpers, Cross-Runtime Invariants, Secret Redaction & Fixture Hygiene, Wire Fidelity & ADRs, Public API & Verification Gates)

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, HTTP transport, authenticated (`secretKey`) and unauthenticated (`none`) request modes, shared `ChargeCurrency` types, 8-shape error normalizer, and opt-in sandbox harness.
- Decision: 2026-12-01 — No `prd-epic` needed; Initiative PRD (`E06`, `UJ-2`, `OKR-1`–`OKR-3`, `INV-1`–`INV-6`), Architecture Spine (`AD-1`–`AD-10`), Phase 0 Research, live `src/` (`auth: 'none'` in `src/core/auth.ts`, private frozen resources in `src/client.ts`), and `AGENTS.md` already settle all `E06` product flows, business rules, and OKR proof points.
- Decision: 2026-12-01 — Keep XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/customers/import`) deferred to `v1.3`.
- Decision: 2026-12-01 — Bundle `E05` `F-06` (extracting shared internal `src/core/validation.ts` for URL/string/int/currency guards) into `E06` (`R4`) to eliminate duplication across `sessions`, `tokens`, `payment-links`, `customers`, and `reference`, while keeping older deferred items (`E01` `F-11`, `E02` `F-08`, `E03` `F-06`, `E04` `F-07`) outside `E06` scope.
- Decision: 2026-12-01 — Proceeding with Winston (`bmad-agent-architect`, `arch-epic-links-customers-reference`) in a fresh chat to lock `arch-epic-links-customers-reference.md` and `contract.yaml` before slicing `E06` into stories.
- Note: 2026-12-01 — Handoff items for Winston (`arch-epic-links-customers-reference`): (1) lock modular acyclic `src/resources/{payment-links,customers,reference}/` directories (each file `<= ~500` lines, superseding Spine's single-file scaffold per `AGENTS.md` §1) plus shared internal `src/core/validation.ts` (`E05` `F-06`) while preserving `100%` `kashier-sdk/webhooks` isolation and extending `scripts/audit-dist.mjs`; (2) lock exact public method names, `auth: 'secretKey' | 'none'` modes, query/body schemas, and return DTOs across `/v2/payment-link*` (`invoiceItems`, `USD_VIRTUAL`), `/v2/customers*` (`C-...`), and `/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate` (unwrapped success envelope), and `/merchant/installments/*`; (3) lock `AD-5` companion helpers for `minimunInstallmentAmount` (and any sentinel/status helpers) plus any unprobed `OQ-E06-*` live wire observations for the opt-in sandbox story (`R5`).
