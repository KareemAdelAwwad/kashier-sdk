---
id: 3
type: story
title: "Kashier sandbox probe and recorded contract fixtures for OQ-1 through OQ-5"
parent: epic-01-core-client
covers: [R9]
after: [2]
refined: true
hitl: true
risk: high
---

# Kashier sandbox probe and recorded contract fixtures for OQ-1 through OQ-5

## Description

Delivers the dev-only, tarball-excluded sandbox probe script (`scripts/probe-sandbox.ts`) built on Stories 1 and 2's core transport and redaction substrate, executes it against Kashier test hosts to settle `OQ-1` through `OQ-5`, records sanitized JSON fixtures plus `probe-summary.json` under `test/contract/fixtures/`, and adds offline contract tests validating those fixtures to unlock wire-type freeze for `E02`, `E03`, and `E05`. A person supplies `KASHIER_TEST_*` credentials locally (via gitignored environment variables), runs or authorizes the live sandbox probe execution, and confirms any account-gated routes with Kashier support or approves safe union typing where test-mode access is restricted.

## Requirements

1. **Test-mode-only sandbox probe runner covering `OQ-1` through `OQ-5`** (R9)
   **Given** `scripts/probe-sandbox.ts` reading credentials strictly from `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, `KASHIER_TEST_PAYMENT_API_KEY` (and optional `KASHIER_TEST_TRANSFER_API_KEY`)
   **When** executed by a developer against Kashier sandbox
   **Then** the script forces `mode: 'test'` (`test-api.kashier.io` and `test-fep.kashier.io`), fails fast with a clear non-secret error if required env vars are missing, and sequentially probes all five OpenAPI-vs-doc questions:
   - `OQ-1`: `POST /v3/payment/sessions` `connectedAccount` wire shape (`string` vs. `{ merchantId }`)
   - `OQ-2`: `GET /v3/cards/customer` and `DELETE /v3/cards/tokens/{token}` auth headers (`Authorization` + `Kashier-Hash` vs. `Kashier-Hash` only) and `DELETE` `merchantId` parameter
   - `OQ-3`: Payment Session `customer` optionality without `saveCard`, accepted `type` values (`"external"` vs. `"one-time"`), raw vs. URI-encoded `merchantRedirect`, and `order` vs. `merchantOrderId` on recurring sessions
   - `OQ-4`: Pay-with-Token `CONTAUTH` vs. `RECURRING` and `installments.planId` vs. `plandId`
   - `OQ-5`: Dedicated `PUT api/v3/payment/{refund,void,capture,reversal}/{orderId}` vs. unified `PUT fep/v3/orders/{orderId}`, FEP `REVERSAL` acceptance, and `autoVoid`/`targetTransactionId` behavior.

2. **Secret-scrubbed fixture output and `probe-summary.json` schema** (R9)
   **Given** live sandbox probe responses across `OQ-1`–`OQ-5` (including any account-gated `401`/`403` or unsupported sandbox responses)
   **When** the probe script writes `oq-1-connected-account.json`, `oq-2-cards-auth.json`, `oq-3-session-fields.json`, `oq-4-pay-with-token.json`, `oq-5-order-mutations.json`, and `probe-summary.json` into `test/contract/fixtures/`
   **Then** every fixture passes through the SDK redaction utilities (`redactObject`/`redactHeaders`), literal credential scrubbing, and Merchant ID masking (`MID-TEST-REDACTED`) so zero raw keys, tokens, auth headers, or real MIDs appear anywhere on disk
   **And** `probe-summary.json` records every `OQ-1`–`OQ-5` entry with `status` (`'verified' | 'account_gated' | 'unsupported'`), `hosts` (`('api' | 'fep')[]`), `observedShape`, and `fixtureFile`, and any `account_gated`/`unsupported` route is explicitly confirmed by the user (Kashier support confirmation or approved safe union typing per `OKR-3`).

3. **Offline contract fixture verification and npm tarball exclusion** (R9)
   **Given** the recorded fixtures in `test/contract/fixtures/` and the packed npm tarball
   **When** the offline Vitest contract suite runs on Node 20+ and Bun (with zero network access and zero `KASHIER_TEST_*` env vars) and `npm pack --dry-run` plus `attw --pack .` and `publint` run
   **Then** offline contract tests validate `probe-summary.json` schema completeness (`OQ-1`–`OQ-5`), verify every fixture file parses cleanly and contains zero raw secret/MID patterns, and `npm pack --dry-run` confirms `scripts/probe-sandbox.ts` and `test/contract/fixtures/` are excluded from the published npm tarball.

## Boundaries

- Must not change: Published `dist/` bundle contents, zero `process.env` reads inside runtime source, Story 1–2 offline unit/contract/Miniflare CI pass rates, or live production Kashier accounts (`mode: 'live'` is forbidden in the probe script).
- Out of scope for this story: Implementing `E02`, `E03`, or `E05` resource methods or freezing their `arch-epic` contracts (those epics consume the fixtures written here).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/epic-01-core-client.md, sections Requirements (R9), Constraints (C1, C2, C5), Done when, Boundaries, Notes
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, section Deferred decisions and risks (OQ-1–OQ-5)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-10), Open questions
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md, sections Story seam contracts, Invariants and decisions (AD-15), Open questions
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml, sections host_matrix, error_hierarchy, sandbox_probe_contract

## Notes

- Waits on Story 2 because: Uses the core transport (`HttpClient`), `Kashier-Hash` signing, and error/object redaction utilities plus the verified packaging/tarball-exclusion baseline established in Stories 1 and 2.
- Human steps (`hitl: true`): (1) Place `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` (plus optional `KASHIER_TEST_TRANSFER_API_KEY`) strictly in local gitignored `.env` or shell environment — never in tracked files; (2) run or approve executing `scripts/probe-sandbox.ts` against Kashier test hosts; (3) review `probe-summary.json` and confirm Kashier-support or safe-union handling for any `account_gated` route.
- High-risk check: Before committing recorded fixtures, run a case-insensitive pattern scan across `test/contract/fixtures/` confirming zero matches for `ksk_`, UUID API keys, raw `MID-` values (other than `MID-TEST-REDACTED`), or `Authorization` values, and confirm `git status` shows no `.env*` files staged.
