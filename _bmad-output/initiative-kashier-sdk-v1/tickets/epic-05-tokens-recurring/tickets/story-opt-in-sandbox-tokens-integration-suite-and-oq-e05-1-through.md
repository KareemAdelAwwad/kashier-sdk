---
id: 3
type: story
title: "Opt-in sandbox tokens integration suite and OQ-E05-1 through OQ-E05-5 wire verification"
parent: epic-05-tokens-recurring
covers: [R5]
after: [2, '1.3']
refined: true
hitl: true
risk: medium
---

# Opt-in sandbox tokens integration suite and OQ-E05-1 through OQ-E05-5 wire verification

## Description

Completes the live sandbox half of `R5` on top of Story 2's verified `client.tokens` and recurring `client.sessions` surface: extends the shared sandbox environment loader with optional vaulted token variables (`KASHIER_TEST_CARD_TOKEN`, `KASHIER_TEST_AGREEMENT_ID`, `KASHIER_TEST_CUSTOMER_REFERENCE`), verifies live `/v3/cards/*` (`fep`), `/v3/payment/tokenization/tokens*` (`api`, including binary export), recurring `POST api/v3/payment/sessions` extended `SessionAgreement` fields, and `POST fep/v3/orders` against `test-api.kashier.io` and `test-fep.kashier.io`, settles `OQ-E05-1` through `OQ-E05-5` (plus `OQ-4` when a vaulted sandbox token is provided), commits scrubbed fixtures passing `sandbox-fixtures.test.ts` plus an empirical ADR and synced specs, and skips cleanly when credentials are absent. **Human step (`hitl: true`):** a person supplies `KASHIER_TEST_*` sandbox credentials locally (and optionally a vaulted `KASHIER_TEST_CARD_TOKEN` / `KASHIER_TEST_AGREEMENT_ID` / `KASHIER_TEST_CUSTOMER_REFERENCE` from a completed test-mode 3DS checkout) and runs the live sandbox integration suite.

## Requirements

1. **Clean offline credential-absent skip and optional vaulted-token env support** (R5)
   **Given** an environment where `KASHIER_TEST_*` sandbox credentials are absent (both process environment and `.env`), or where base `KASHIER_TEST_*` credentials are present without optional `KASHIER_TEST_CARD_TOKEN` / `KASHIER_TEST_AGREEMENT_ID` / `KASHIER_TEST_CUSTOMER_REFERENCE`
   **When** the tokens sandbox integration suite runs
   **Then** all sandbox tests skip cleanly via the shared `loadSandboxEnv()` loader with exit code `0` and zero network requests when base credentials are absent, and when base credentials are present without optional vaulted token variables, the base `/v3/cards/*`, `/v3/payment/tokenization/*`, recurring session, and synthetic-token error tests run cleanly while vaulted-token-only `OQ-4` checks skip cleanly without failing.

2. **Live test-mode dual-host verification with strict host, header, retry, and redaction guards** (R5)
   **Given** a person supplying valid `KASHIER_TEST_*` sandbox credentials locally (and optional vaulted token credentials) and running the opt-in tokens sandbox suite with forced `mode: 'test'` and a host-guarded `fetch` wrapper rejecting any URL outside `https://test-api.kashier.io/` and `https://test-fep.kashier.io/`, any `Bearer ` auth prefix, and any `Idempotency-Key` header
   **When** the suite exercises live `client.tokens.list()`, `export()`, `delete()` (synthetic nonexistent token), `listByCustomer()`, `get()`, `deleteByCustomer()`, `create()` (probing PCI/sandbox availability safely without touching real card numbers), recurring `client.sessions.create()` with extended `SessionAgreement`, and `client.tokens.charge()` (synthetic error path + vaulted token path when provided)
   **Then** all mutating probes stop after `1` HTTP attempt (`0` retries), `export()` handles live binary/response bytes cleanly, recurring session creation verifies `OQ-E05-5` acceptance, and every normalized `KashierApiError` or payload contains zero raw `secretKey`, `paymentApiKey`, `transferApiKey`, `Kashier-Hash`, `Authorization`, CVV, or unmasked PAN strings in its message, stack, or `toJSON()`.

3. **Empirical resolution of `OQ-E05-1` through `OQ-E05-5` (and `OQ-4`) and contract synchronization** (R5)
   **Given** live responses captured from `test-api.kashier.io` and `test-fep.kashier.io` across `OQ-E05-1` (`GET`/`DELETE /v3/payment/tokenization/tokens*`), `OQ-E05-2` (`GET /v3/payment/tokenization/tokens/export`), `OQ-E05-3` (`GET`/`POST /v3/cards/tokens*`), `OQ-E05-4` / `OQ-4` (`POST fep/v3/orders`), and `OQ-E05-5` (recurring `POST /v3/payment/sessions` extended `SessionAgreement` fields)
   **When** live wire shapes are compared against `contract.yaml`
   **Then** every observation `OQ-E05-1`–`OQ-E05-5` is empirically recorded with concrete live evidence (marking any account-gated or vaulted-token-gated observations honestly with explicit resolution strategy)
   **And** if any live shape diverges from OpenAPI assumptions, the SDK types/response handling are aligned cleanly, a concise ADR (`docs/decisions/adr-tokens-live-wire-contracts.md`) is recorded and registered in `AGENTS.md` §5, and `arch-epic-tokens-recurring.md` plus `contract.yaml` (and parent Architecture Spine Contract index / Capability map if not yet updated) are synced in the same story so zero spec-to-implementation drift remains.

4. **Sanitized wire fixture hygiene and full Epic 5 regression gates** (R5)
   **Given** recorded live `E05` responses saved as JSON fixtures under `test/contract/fixtures/` and replayed in offline contract tests
   **When** `test/contract/sandbox-fixtures.test.ts`, offline Node 20+ and Bun Vitest suites, Miniflare (`workerd`) smoke tests, `biome check .`, `typecheck:build`, `typecheck`, `tsdown` build, hardened `audit:dist`, `attw --pack .`, `publint`, and `npm pack --dry-run` run
   **Then** every committed fixture masks merchant IDs to `MID-TEST-REDACTED` and card numbers to masked format, redacts merchant PII (`storeName`, `store`, real emails), secrets (`ksk_*`), CVVs, raw PANs, real HMAC hashes/signatures, and UUIDs, and passes `sandbox-fixtures.test.ts` with `0` violations
   **And** all offline Node 20+/Bun suites, `workerd` runtime smoke tests, and dual-entry packaging/audit gates pass cleanly with `kashier-sdk/webhooks` isolation intact.

## Boundaries

- Must not change: Offline unit/contract suites must remain `100%` runnable without network access or `KASHIER_TEST_*` credentials; published runtime code must contain zero `process.env` reads; existing core, sessions, orders, and webhooks sandbox suites must not regress; standalone `kashier-sdk/webhooks` subpath isolation must remain intact.
- Out of scope for this story: Live-mode (`mode: 'live'`) token or charge mutations, real production card numbers, deleting pre-existing live/merchant tokens belonging to real customers, and `v1.2` Direct API rails.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/epic-05-tokens-recurring.md, sections Requirements (R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-5, AD-10)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md, sections Codebase grounding, Story seam contracts, Open questions (OQ-E05-1–OQ-E05-5)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml, sections tokens_resource, wire_dtos, sandbox_integration
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-2, OQ-3, OQ-4

## Notes

- Human step (`hitl: true`): Supply local `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` (plus optional `KASHIER_TEST_CARD_TOKEN`, `KASHIER_TEST_AGREEMENT_ID`, and `KASHIER_TEST_CUSTOMER_REFERENCE` obtained from a completed test-mode 3DS checkout if settling `OQ-4` live) in `.env` or environment variables, and run the opt-in integration suite locally.
- Risk reason (medium): Exercises live test-mode dual-host (`test-api.kashier.io` and `test-fep.kashier.io`) tokenization and charge routes where live wire envelopes may diverge from OpenAPI (requiring coordinated DTO/ADR/contract updates and strict fixture scrubbing of any returned card/token fields).
