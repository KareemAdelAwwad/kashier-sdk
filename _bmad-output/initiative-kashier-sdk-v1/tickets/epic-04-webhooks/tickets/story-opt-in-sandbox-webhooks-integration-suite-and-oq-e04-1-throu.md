---
id: 3
type: story
title: "Opt-in sandbox webhooks integration suite and OQ-E04-1 through OQ-E04-4 wire verification"
parent: epic-04-webhooks
covers: [R5]
after: [2, '1.3']
refined: true
hitl: true
risk: medium
---

# Opt-in sandbox webhooks integration suite and OQ-E04-1 through OQ-E04-4 wire verification

## Description

Completes the live sandbox half of `R5` on top of Story 2's verified `client.webhooks` surface: developers verify live `/v2/webhooks` reads, events catalog, delivery logs, and `create`/`update`/`test`/`delete` lifecycle behavior against `test-api.kashier.io` (with `try/finally` cleanup protecting Kashier's `5`-webhooks-per-mode limit), settle `OQ-E04-1` through `OQ-E04-4` empirically, commit sanitized fixtures passing `sandbox-fixtures.test.ts`, and skip cleanly without credentials. **Human step (`hitl: true`):** a person supplies `KASHIER_TEST_*` sandbox credentials locally and runs the live sandbox integration suite.

## Requirements

1. **Clean offline credential-absent skip** (R5)
   **Given** an environment where `KASHIER_TEST_*` sandbox credentials are absent (both process environment and `.env`)
   **When** the webhooks sandbox integration suite runs
   **Then** all sandbox tests skip cleanly via the shared `loadSandboxEnv()` loader with exit code `0` and issue zero network requests.

2. **Live test-mode `/v2/webhooks` verification with mandatory `5`-per-mode cleanup and safety guards** (R5)
   **Given** a person supplying valid `KASHIER_TEST_*` sandbox credentials locally and running the opt-in webhooks sandbox suite with forced `mode: 'test'` and a host-guarded `fetch` wrapper rejecting any non-`test-api.kashier.io` URL, `Bearer ` auth prefix, or `Idempotency-Key` header
   **When** the suite exercises live `client.webhooks.list()`, `listEvents()`, `listTransactionRecords()`, `listTransferRecords()`, and a `create()` → `update()` → `test()` → `delete()` lifecycle (wrapped in `try/finally` deletion cleanup) plus an invalid-ID error path
   **Then** live read, catalog, delivery-log, and lifecycle calls pass against `test-api.kashier.io` (respecting the `5`-webhooks-per-mode cap by cleaning up any created test webhook even on assertion failure)
   **And** any normalized live `KashierApiError` contains zero raw `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, or `x-kashier-signature` strings in its message, stack, or `toJSON()`.

3. **Empirical resolution of `OQ-E04-1` through `OQ-E04-4` and contract synchronization** (R5)
   **Given** live responses captured from `test-api.kashier.io` across `list()`, `listEvents()`, `delete()`, `listTransactionRecords()`, `listTransferRecords()`, and `test()`
   **When** live wire shapes are compared against `contract.yaml` for `OQ-E04-1` (raw array vs. wrapper and mode scoping on `list`/`listEvents`), `OQ-E04-2` (`DELETE` HTTP `200` acknowledgement keys), `OQ-E04-3` (`WebhookDeliveryRecord` `_id`/`id` field name and empty/unknown ID HTTP status), and `OQ-E04-4` (`POST /test` empty `{}` vs. ad-hoc behavior and response field types)
   **Then** every observation `OQ-E04-1`–`OQ-E04-4` is empirically recorded with concrete live evidence
   **And** if any live shape diverges from OpenAPI assumptions, the SDK types/response handling are aligned cleanly, a concise ADR is recorded under `docs/decisions/` (and registered in `AGENTS.md` §5), and `arch-epic-webhooks.md` plus `contract.yaml` are synced in the same story so zero spec-to-implementation drift remains.

4. **Sanitized wire fixture hygiene and full Epic 4 regression gates** (R5)
   **Given** recorded live `/v2/webhooks` responses saved as JSON fixtures under `test/contract/fixtures/` and replayed in offline contract tests
   **When** `test/contract/sandbox-fixtures.test.ts`, offline Node 20+ and Bun Vitest suites, Miniflare (`workerd`) smoke tests, `biome check .`, `typecheck:build`, `typecheck`, `tsdown` build, hardened `audit:dist`, `attw --pack .`, `publint`, and `npm pack --dry-run` run
   **Then** every committed fixture masks merchant IDs to `MID-TEST-REDACTED`, redacts merchant PII (`storeName`, `store`, real emails), secrets (`ksk_*`), real HMAC hashes/signatures, and UUIDs, and passes `sandbox-fixtures.test.ts` with `0` violations
   **And** all offline Node 20+/Bun suites, `workerd` runtime smoke tests, and dual-entry packaging/audit gates pass cleanly.

## Boundaries

- Must not change: Offline unit/contract tests must remain `100%` runnable without network access or `KASHIER_TEST_*` credentials; published runtime code must contain zero `process.env` reads; existing core, sessions, and orders sandbox integration suites and shared `loadSandboxEnv()` behavior must not regress; standalone `kashier-sdk/webhooks` subpath isolation must remain intact.
- Out of scope for this story: Live-mode (`mode: 'live'`) webhook mutations or live production credentials; testing `resendRecord` against live money-moving transactions unless an existing sandbox delivery record ID is safely readable; Payout REST APIs (`v1.1`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/epic-04-webhooks.md, sections Requirements (R5), Constraints (C1, C2, C4–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-5, AD-10)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md, sections Codebase grounding, Story seam contracts, Open questions (OQ-E04-1–OQ-E04-4)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml, sections webhooks_resource, wire_dtos, sandbox_integration

## Notes

- Human step (`hitl: true`): Supply local `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` (and optional `KASHIER_TEST_TRANSFER_API_KEY`) in `.env` or environment variables, ensure the test merchant has at least `1` free slot under Kashier's `5`-webhooks-per-mode limit before running the CRUD/test lifecycle test, and execute the opt-in integration suite locally.
- Risk reason (medium): Exercises live test-mode `/v2/webhooks` endpoints where an unhandled cleanup failure could consume one of the `5` test-mode webhook slots, and live wire responses may differ from OpenAPI (requiring coordinated type/ADR/contract updates without breaking offline or subpath gates).
