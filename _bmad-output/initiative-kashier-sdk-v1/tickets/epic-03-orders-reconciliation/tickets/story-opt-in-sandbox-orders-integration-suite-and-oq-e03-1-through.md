---
id: 3
type: story
title: "Opt-in sandbox orders integration suite and OQ-E03-1 through OQ-E03-4 wire verification"
parent: epic-03-orders-reconciliation
covers: [R5]
after: [2]
refined: true
hitl: true
risk: medium
---

# Opt-in sandbox orders integration suite and OQ-E03-1 through OQ-E03-4 wire verification

## Description

Completes the live sandbox verification half of `R5` by adding opt-in test-mode integration tests in `test/integration/orders.sandbox.test.ts` (reusing `loadSandboxEnv()`) exercising Story 1 and Story 2's complete `client.orders` surface against `test-api.kashier.io` and `test-fep.kashier.io`, settling external wire observations `OQ-E03-1` through `OQ-E03-4`, tightening wire types or recording an ADR if live shapes diverge, and committing sanitized fixtures under `test/contract/fixtures/`. A person supplies local gitignored `KASHIER_TEST_*` credentials, executes the live sandbox integration suite, and confirms the sanitized fixtures before Epic 03 closes.

## Requirements

1. **Deterministic credential-absent skip and strict test-host isolation** (R5)
   **Given** an environment where `KASHIER_TEST_*` variables (and local `.env` entries) are absent, and a live test run where credentials are supplied
   **When** `vitest run test/integration/orders.sandbox.test.ts` executes in both modes
   **Then** the credential-absent run skips cleanly with exit code `0` and issues zero network requests
   **And** the credentialed run forces `mode: 'test'` via `loadSandboxEnv()` and guards outbound `fetch` requests strictly to `test-api.kashier.io` and `test-fep.kashier.io`, rejecting any non-test host.

2. **Live test-mode confirmation of `OQ-E03-1` (order lookup) and `OQ-E03-2` (transaction reads)** (R5)
   **Given** valid test-mode `KASHIER_TEST_*` credentials supplied locally by a person
   **When** `test/integration/orders.sandbox.test.ts` invokes `client.orders.search()` (empty match and existing/test query), `client.orders.listTransactions()`, and `client.orders.getTransaction()` against `test-api.kashier.io`
   **Then** live responses empirically settle `OQ-E03-1` (zero-match `data` shape, exact `pagination` keys, and field-level `"NA"` sentinels) and `OQ-E03-2` (`pagination` placement top-level vs. nested under `body`, numeric vs. string amount fields, and single-record `{ body, message }` wrapping plus `404` envelope)
   **And** no raw secrets, API keys, or unredacted authorization headers appear in test output or thrown errors.

3. **Live test-mode confirmation of `OQ-E03-3` (export) and `OQ-E03-4` (`REVERSAL` payload & `OQ-5` mutation routing)** (R5)
   **Given** the same live test-mode credentials running against `test-api.kashier.io` and `test-fep.kashier.io`
   **When** the suite exercises `client.orders.exportTransactions()` and nonexistent-ID mutation calls via `client.orders.refund()`, `client.orders.void()`, `client.orders.capture()`, and `client.orders.reverse()`
   **Then** `exportTransactions()` empirically settles `OQ-E03-3` — either returning the JSON async email acknowledgement (`{ messages: { en, ar } }`) when enabled in test mode or confirming test-mode account gating (e.g., HTTP `403` normalized as `KashierAuthError`/`KashierApiError`), with either observed behavior recorded cleanly as a verified outcome
   **And** `reverse()` empirically settles `OQ-E03-4` (confirming whether `{ apiOperation: 'REVERSAL', reason }` reaches order lookup `404 Order not found` rather than `400`, tightening serialization if Kashier rejects `apiOperation` on the `api` route), while `refund`, `void`, and `capture` confirm live `fep/v3/orders/{id}` routing and credential-free error normalization.

4. **Wire-contract alignment, sanitized fixtures, and ADR recording** (R5)
   **Given** the empirical live responses observed for `OQ-E03-1` through `OQ-E03-4`
   **When** the findings are reconciled against `contract.yaml` and saved as contract fixtures
   **Then** any confirmed live wire divergence tightens the affected Epic 03 types or request/response handling without breaking raw wire fidelity and is documented in an ADR under `docs/decisions/` (matching `adr-sessions-list-wire-contract.md`)
   **And** sanitized JSON fixtures capturing the observed shapes are committed under `test/contract/fixtures/` (masking MIDs to `MID-TEST-REDACTED` and removing all PII, real emails, hashes, UUIDs, and `ksk_*` keys), passing `test/contract/sandbox-fixtures.test.ts` and offline contract replay tests.

5. **Post-sandbox regression and full packaging integrity** (R5)
   **Given** the committed sandbox integration suite, sanitized fixtures, and any wire-contract refinements
   **When** the full offline Node 20+ and Bun Vitest suites, strict Web-Standard build typecheck, workspace typecheck, Biome check, `tsdown` build, `audit:dist`, `attw --pack .`, `publint`, Miniflare `workerd` smoke suite, and `npm pack --dry-run` execute
   **Then** all verification gates pass `100%` green and `npm pack --dry-run` confirms only `dist/`, `package.json`, and `README.md` ship in the tarball (no `test/`, `scripts/`, or `.env` files).

## Boundaries

- Must not change: Existing Epic 01 and Epic 02 sandbox integration suites in `test/integration/`, Story 1's reconciliation decision matrix (`AD-22`), or Story 2's `OQ-5` `fep`/`api` host split and `0`-retry enforcement (other than non-breaking wire-shape or `OQ-E03-4` body tightening directly backed by live evidence).
- Out of scope for this story: Live browser checkout completion, live card/wallet fund movement on production accounts, webhook delivery testing (`epic-04-webhooks`), or recurring tokenization (`epic-05-tokens-recurring`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/epic-03-orders-reconciliation.md, sections Requirements (R5), Constraints (C1, C2, C4, C5, C6), Done when, Boundaries, Notes
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-5, AD-10)
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, section OQ-5
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md, sections Codebase grounding, 4. Verification & Packaging Gates (R5), Open questions (OQ-E03-1–OQ-E03-4)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml, sections orders_resource, domain_types, unprobed_live_observations

## Notes

- Risk reason (medium): Unprobed live wire envelopes (`OQ-E03-1`–`OQ-E03-4`) could subtly diverge from OpenAPI documentation or leak merchant test data into committed fixtures if not empirically checked and scrubbed (`AD-10`, `INV-5`).
- HITL steps: (1) Supply local gitignored `KASHIER_TEST_*` sandbox credentials via `.env` or shell environment; (2) execute `vitest run test/integration/orders.sandbox.test.ts` against `test-api.kashier.io` and `test-fep.kashier.io` and confirm `OQ-E03-1`–`OQ-E03-4` live findings; (3) visually confirm all recorded fixtures under `test/contract/fixtures/` contain zero unredacted secrets, live merchant IDs, UUIDs, or personal data.
