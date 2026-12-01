---
id: 4
type: story
title: "Opt-in sandbox integration suite and OQ-E06-1 through OQ-E06-5 wire verification"
parent: epic-06-links-customers-reference
covers: [R5]
after: [3, '1.3']
refined: true
hitl: true
risk: medium
---

# Opt-in sandbox integration suite and OQ-E06-1 through OQ-E06-5 wire verification

## Description

Completes the live sandbox half of `R5` on top of Story 3's verified `client.paymentLinks`, `client.customers`, and `client.reference` surface: runs `test/integration/links-customers-reference.sandbox.test.ts` (reusing `loadSandboxEnv()`, skipping cleanly when credentials are absent) against `test-api.kashier.io`, cleans up every created test customer and payment link inside `try`/`finally` blocks, empirically settles `OQ-E06-1` through `OQ-E06-5`, commits strictly scrubbed no-PII fixtures (`oq-e06-links-customers-reference-wire-contracts.json` passing `sandbox-fixtures.test.ts`) plus `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` registered in `AGENTS.md` §5, and syncs `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md`. **Human step (`hitl: true`):** a person supplies local `KASHIER_TEST_*` sandbox credentials and runs the live sandbox integration suite against `test-api.kashier.io`.

## Requirements

1. **Clean offline credential-absent skip** (R5)
   **Given** an environment where `KASHIER_TEST_*` sandbox credentials are absent (both process environment and `.env`)
   **When** `test/integration/links-customers-reference.sandbox.test.ts` runs
   **Then** all sandbox tests skip cleanly via the shared `loadSandboxEnv()` loader with exit code `0` and zero outbound network requests.

2. **Live test-mode verification with host/header/retry guards and mandatory `try`/`finally` cleanup** (R5)
   **Given** a person supplying valid `KASHIER_TEST_*` sandbox credentials locally and running the opt-in sandbox suite with forced `mode: 'test'` and a host-guarded `fetch` wrapper rejecting any URL outside `https://test-api.kashier.io/`, any `Bearer ` auth prefix, any `Idempotency-Key` header, and any auth header on `auth: 'none'` reference routes
   **When** the suite exercises live `client.customers` (create, list, get, update, listPaymentLinks, listAuditLogs, delete), `client.paymentLinks` (create fixed & itemized/`USD_VIRTUAL` probes, list, get, update, statistics, events, share/re-share probe, delete), and `client.reference` (constants, fees, discounts, exchange-rate, installment banks/plans)
   **Then** every test customer and payment link created during the run is deleted inside `try`/`finally` blocks (even when intermediate assertions fail), all mutating calls stop after `1` HTTP attempt (`0` retries), and every returned payload or normalized `KashierApiError` contains zero raw `secretKey`, `paymentApiKey`, `transferApiKey`, or `Authorization` strings in its message, stack, or `toJSON()`.

3. **Empirical resolution of `OQ-E06-1` through `OQ-E06-5`, ADR publication, and spec/spine synchronization** (R5)
   **Given** live responses captured from `test-api.kashier.io` across `OQ-E06-1` (Payment Links `invoiceItems` vs. `items`, `paymentType`, `USD_VIRTUAL`), `OQ-E06-2` (statistics, events, detail `history`/`exchangeRateServiceAvailable`, soft-delete, share/re-share gating), `OQ-E06-3` (Customers `{id}` `_id` vs. `C-...` semantics and sub-resource envelopes), `OQ-E06-4` (`GET /v3/payment/exchange-rate` unwrapped payload, error envelope, `auth: 'none'` vs. `secretKey`), and `OQ-E06-5` (`/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/merchant/installments/*` wire keys)
   **When** live wire shapes are compared against `contract.yaml`
   **Then** every observation `OQ-E06-1`–`OQ-E06-5` is empirically recorded with concrete live evidence (marking any sandbox-gated routes honestly)
   **And** if any live shape diverges from OpenAPI assumptions, the SDK types/serializers are aligned cleanly, `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` is written and registered in `AGENTS.md` §5, and `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md` (confirming or syncing the `E06` Contract index and Capability map if any live sandbox finding changes them) are synced in the same story so zero spec-to-implementation drift remains.

4. **Strict no-PII fixture scrubbing and full Epic 6 regression gates** (R5)
   **Given** recorded live `E06` responses saved to `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` and replayed in offline contract tests
   **When** `test/contract/sandbox-fixtures.test.ts`, offline Node 20+ and Bun Vitest suites, Miniflare `workerd` smoke tests, `biome check .`, `typecheck:build`, `typecheck`, `tsdown` build, hardened `audit:dist`, `attw --pack .`, `publint`, and `npm pack --dry-run` run
   **Then** the committed fixture contains zero real merchant or customer PII (`storeName`, `store`, real emails, phone numbers, real customer names/IDs), masks merchant IDs to `MID-TEST-REDACTED`, redacts secrets (`ksk_*`), hashes/signatures, and UUIDs, and passes `sandbox-fixtures.test.ts` with `0` violations
   **And** all offline Node 20+/Bun suites, `workerd` runtime smoke tests, and dual-entry packaging/audit gates pass cleanly with `kashier-sdk/webhooks` isolation intact.

## Boundaries

- Must not change: Offline unit/contract suites must remain `100%` runnable without network access or `KASHIER_TEST_*` credentials; published runtime code must contain zero `process.env` reads; existing core, sessions, orders, webhooks, and tokens sandbox suites must not regress; standalone `kashier-sdk/webhooks` subpath isolation must remain intact.
- Out of scope for this story: Live-mode (`mode: 'live'`) mutations, real production merchant/customer data, deleting pre-existing sandbox customers or payment links not created by this suite, and `v1.3` XLSX bulk-import/Payment Pages/Product Catalog endpoints.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/epic-06-links-customers-reference.md, sections Requirements (R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-5, AD-10), Contract index, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/arch-epic-links-customers-reference.md, sections Codebase grounding, Story seam contracts, Spine impact and deferred, Open questions (OQ-E06-1–OQ-E06-5)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml, sections resources, verification_gates, open_questions_for_sandbox

## Notes

- Human step (`hitl: true`): Supply local `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` in `.env` or environment variables and run `test/integration/links-customers-reference.sandbox.test.ts` against `test-api.kashier.io`.
- Cleanup & PII hygiene: Every test customer and payment link created during the live run must be deleted inside `try`/`finally` blocks, and `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` must contain zero real merchant or customer PII.
- Risk reason (medium): Exercises live test-mode `test-api.kashier.io` routes across `3` domains where live wire shapes (`OQ-E06-1`–`OQ-E06-5`) may diverge from OpenAPI, requiring coordinated DTO/ADR/contract/spine updates, guaranteed `try`/`finally` cleanup, and strict PII fixture scrubbing.
