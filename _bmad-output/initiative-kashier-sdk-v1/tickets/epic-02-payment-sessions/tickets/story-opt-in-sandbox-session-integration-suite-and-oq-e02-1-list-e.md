---
id: 3
type: story
title: "Opt-in sandbox session integration suite and OQ-E02-1 list envelope verification"
parent: epic-02-payment-sessions
covers: [R5]
after: [2]
refined: true
hitl: true
risk: medium
---

# Opt-in sandbox session integration suite and OQ-E02-1 list envelope verification

## Description

Completes the live sandbox verification half of `R5` by adding opt-in test-mode integration tests in `test/integration/` exercising Story 1 and Story 2's `client.sessions` (`create`, `getStatus`, `list`) against `test-api.kashier.io`, settling external wire observation `OQ-E02-1` (live pagination keys and `page`/`limit` query acceptance), tightening `PaymentSessionListResponse` if narrowed by live evidence, and recording a secret-scrubbed contract fixture under `test/contract/fixtures/`. A person provides local gitignored `KASHIER_TEST_*` credentials, runs the live sandbox integration suite, and confirms the sanitized fixture before Epic 02 closes.

## Requirements

1. **Deterministic credential-absent skip in offline environments** (R5)
   **Given** an environment where `KASHIER_TEST_*` variables (and local `.env` entries) are absent
   **When** `vitest run test/integration` executes
   **Then** the Payment Sessions sandbox integration suite skips cleanly with exit code `0` and issues zero network requests.

2. **Live test-mode Payment Session creation and status lookup** (R5)
   **Given** valid test-mode `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` credentials supplied locally by a person
   **When** the opt-in integration suite runs against `test-api.kashier.io`
   **Then** `client.sessions.create()` creates a real test-mode session returning a valid `sessionUrl`, `_id`, and `status: 'CREATED'`
   **And** `client.sessions.getStatus(session._id)` returns a typed `PaymentSessionDetails` payload with matching `sessionId`, a valid `SessionStatus`, and `"NA"` sentinel fields preserved without throwing or leaking credentials in any error or output.

3. **Live `GET /v3/payment/sessions` confirmation (`OQ-E02-1`), type tightening, and sanitized fixture** (R5)
   **Given** the same live test-mode credentials running against `test-api.kashier.io`
   **When** the integration suite exercises `client.sessions.list()` (both with omitted query params and with `{ page: 1, limit: 1 }`)
   **Then** the live pagination envelope structure and `page`/`limit` query-parameter acceptance are empirically confirmed (settling `OQ-E02-1`), `PaymentSessionListResponse` and `ListPaymentSessionsParams` handling are tightened if the live contract narrows them without breaking raw wire fidelity, and a sanitized JSON fixture is saved under `test/contract/fixtures/` containing zero raw API keys, secret keys, live MIDs, or personal data
   **And** an offline contract test verifies `client.sessions.list()` against the recorded fixture without double-nesting `.data.data`.

4. **Post-sandbox regression and packaging integrity** (R5)
   **Given** the recorded `OQ-E02-1` fixture, new integration test coverage, and any `PaymentSessionListResponse` refinement
   **When** the full offline Node 20+ and Bun Vitest suites, strict Web-Standard build typecheck, Biome check, `tsdown` build, `audit:dist`, `attw --pack .`, `publint`, Miniflare `workerd` smoke suite, and `npm pack --dry-run` run
   **Then** all verification gates pass `100%` green and `npm pack --dry-run` confirms only `dist/` ships (no `test/`, `scripts/`, or `.env` files included in the tarball).

## Boundaries

- Must not change: Existing Epic 01 sandbox smoke tests in `test/integration/`, Story 1's `create`/`getStatus`/iframe contracts, or Story 2's redirect callback verifier and root public exports (other than optional non-breaking tightening of `PaymentSessionListResponse` confirmed by `OQ-E02-1`).
- Out of scope for this story: Live browser automation through Kashier Hosted Checkout UI, live card/wallet payment submission, or webhook delivery testing (`epic-04-webhooks`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/epic-02-payment-sessions.md, sections Requirements (R5), Constraints (C1, C2, C4, C5, C6), Done when, Boundaries, Notes
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-5, AD-10)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md, sections Codebase grounding, Verification & Packaging Gates (R5), Invariants and decisions (AD-19), Open questions (OQ-E02-1)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml, sections sessions_resource (create, list, getStatus), domain_types (ListPaymentSessionsParams, SessionPagination, PaymentSessionListResponse)

## Notes

- HITL steps: (1) Supply local gitignored `KASHIER_TEST_*` sandbox credentials via `.env` or shell environment; (2) execute `vitest run test/integration` against `test-api.kashier.io` and confirm `OQ-E02-1` live list envelope / `page` & `limit` acceptance; (3) visually confirm the recorded fixture in `test/contract/fixtures/` contains zero unredacted secrets, live merchant IDs, or personal data.
