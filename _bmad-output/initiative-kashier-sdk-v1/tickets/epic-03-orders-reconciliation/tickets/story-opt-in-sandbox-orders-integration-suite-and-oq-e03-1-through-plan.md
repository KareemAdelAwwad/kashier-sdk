---
title: 'Opt-in sandbox orders integration suite and OQ-E03-1 through OQ-E03-4 wire verification'
type: feature
ticket: 3
created: '2026-11-30'
status: built
baseline_revision: 'b62719dec29cd8537a1485046f210c5117e6ed24'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
  - docs/decisions/adr-sessions-list-wire-contract.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories `3.1` and `3.2` verified `client.orders` offline, leaving live test-mode sandbox verification (`R5`) and four unprobed live wire observations (`OQ-E03-1` through `OQ-E03-4`) unconfirmed against `test-api.kashier.io` and `test-fep.kashier.io`.

**Approach:** Add an opt-in sandbox integration suite in `test/integration/orders.sandbox.test.ts` (reusing `loadSandboxEnv()`), run it live against `test-api.kashier.io` and `test-fep.kashier.io` to empirically settle `OQ-E03-1`–`OQ-E03-4`, tighten any diverging wire types/serialization non-breakingly, record a scrubbed contract fixture and ADR, cover it with offline contract tests, and verify all cross-runtime and tarball packaging gates.

## Boundaries & Constraints

**Always:**
- Reuse `loadSandboxEnv()` (`test/integration/_env.ts`) to gate live tests on `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY`; skip with exit code `0` and zero HTTP requests when absent; never read `process.env` under `src/`.
- Force `mode: 'test'` and guard outbound `fetch` strictly to `https://test-api.kashier.io/` and `https://test-fep.kashier.io/`, rejecting any non-test host; assert zero raw secrets, API keys, or unredacted auth headers in errors or test output (`INV-5`).
- Scrub all recorded JSON fixtures under `test/contract/fixtures/` so `test/contract/sandbox-fixtures.test.ts` passes: zero `ksk_*` keys, zero UUIDs, all MIDs masked to `MID-TEST-REDACTED`, all `PROBE_REDACTED_KEYS` set to `'[REDACTED]'`, and all merchant PII (`storeName`, `store`, real emails, cardholder names, customer refs) anonymized (`AD-15`).
- Preserve raw wire fidelity (`AD-5`), `exactOptionalPropertyTypes: true` (`| undefined` on optionals, `0` `any`), and document all empirical `OQ-E03-1`–`OQ-E03-4` findings in `docs/decisions/adr-orders-live-wire-contracts.md`.

**Never:**
- Modify existing Epic 01/02 integration suites (`test/integration/sandbox.test.ts`, `test/integration/sessions.sandbox.test.ts`), Story `3.1`'s reconciliation matrix (`AD-22`), Story `3.2`'s `OQ-5` `fep`/`api` host split and `0`-retry enforcement (except non-breaking wire-shape or `OQ-E03-4` body tightening directly backed by live evidence), or existing fixtures (`probe-summary.json`, `oq-1`..`oq-5`, `oq-e02-1-sessions-list.json`).
- Commit `.env`, perform live browser checkout or live production fund movement, or implement webhook/tokenization suites (`epic-04-webhooks`, `epic-05-tokens-recurring`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| Credential-absent skip | No `KASHIER_TEST_*` env vars and no `.env` in cwd | `vitest run test/integration/orders.sandbox.test.ts` skips cleanly with exit code `0` and zero HTTP requests | No error expected |
| Live `OQ-E03-1` (`orders.search`) | Empty-match query + existing/broad query against `test-api.kashier.io` | Empirically confirms zero-match `data` shape, `pagination` keys, and `"NA"` sentinels; asserts `test-api.kashier.io` only | Zero credential leakage on any error |
| Live `OQ-E03-2` (`listTransactions` & `getTransaction`) | Omitted / paginated `listTransactions()` + `getTransaction(liveId)` (when available) + nonexistent ID `404` | Empirically confirms `pagination` placement, numeric vs string amounts, `{ body, message }` unwrapping, and `404` envelope | Nonexistent ID throws `KashierNotFoundError` / `KashierApiError` with zero secret leakage |
| Live `OQ-E03-3` (`exportTransactions`) | Live call to `GET test-api.kashier.io/v3/payment/export` | Confirms JSON async email ack (`{ messages: { en, ar } }`) OR test-mode gating (`403` `KashierAuthError`/`KashierApiError`); records observed outcome cleanly | Zero credential leakage on gating error |
| Live `OQ-E03-4` & `OQ-5` mutations | Nonexistent-ID calls to `refund`, `void`, `capture` (`test-fep.kashier.io`) and `reverse` (`test-api.kashier.io`) | Confirms `fep` routing (`404 Order not found`) and whether `reverse` accepts `{ apiOperation: 'REVERSAL', reason }` (`404` vs `400`, tightening `reverse()` body if rejected) | Normalized `KashierApiError` subclasses with zero secret leakage |
| Offline fixture replay & packaging | Sanitized `test/contract/fixtures/oq-e03-orders-wire-contracts.json` + ADR + full gates | `sandbox-fixtures.test.ts`, offline contract replay, Node/Bun/workerd/packaging gates 100% green; `npm pack --dry-run` ships only `dist/`, `package.json`, `README.md` | Any leak or gate failure blocks completion |

</frozen-after-approval>

## Code Map

- `test/integration/_env.ts` -- Reuse `loadSandboxEnv()` verbatim.
- `test/integration/sessions.sandbox.test.ts` -- Precedent for `describe.skipIf(!hasSandboxCredentials)`, `assertNoCredentialLeak`, `guardedFetch` host check, and `[...new Set(requestedUrls)]` retry-tolerant URL assertions. Do not modify.
- `scripts/probe-sandbox.ts` -- Reuse `sanitizeProbeData`, `REDACTED_VALUE`, `REDACTED_MERCHANT_ID`, `PROBE_REDACTED_KEYS` when scrubbing captured fixtures (also manually scrub UUIDs, `storeName`, emails, and PII).
- `test/contract/sandbox-fixtures.test.ts` -- Automatically validates every `.json` in `test/contract/fixtures/` for `ksk_*`, UUIDs, unmasked `MID-*`, and `PROBE_REDACTED_KEYS`.
- `test/integration/orders.sandbox.test.ts` (new) -- Opt-in live sandbox integration suite covering `search`, `listTransactions`, `getTransaction`, `exportTransactions`, and nonexistent-ID `refund`/`void`/`capture`/`reverse` guarded strictly to `test-api.kashier.io` and `test-fep.kashier.io`.
- `test/contract/fixtures/oq-e03-orders-wire-contracts.json` (new) -- Fully sanitized recorded live responses settling `OQ-E03-1` through `OQ-E03-4`.
- `docs/decisions/adr-orders-live-wire-contracts.md` (new) -- Concise ADR (matching `adr-sessions-list-wire-contract.md`) recording live `OQ-E03-1`–`OQ-E03-4` findings and any wire tightening.
- `src/resources/orders/types.ts` & `src/resources/orders/index.ts` -- Tighten wire types or `reverse()` serialization ONLY if live `OQ-E03-1`–`OQ-E03-4` evidence requires non-breaking alignment.
- `test/contract/orders.contract.test.ts` -- Add offline contract replay assertions against `test/contract/fixtures/oq-e03-orders-wire-contracts.json`.

## Tasks & Acceptance

**Execution:**
- [x] `test/integration/orders.sandbox.test.ts` -- Create opt-in live test-mode integration suite reusing `loadSandboxEnv()`, enforcing strict `test-api.kashier.io` / `test-fep.kashier.io` host guards and `assertNoCredentialLeak`, covering `OQ-E03-1` (`search`), `OQ-E03-2` (`listTransactions`, `getTransaction`), `OQ-E03-3` (`exportTransactions`), and `OQ-E03-4` (`refund`, `void`, `capture`, `reverse`) -- Delivers Requirements 1–3.
- [x] Live execution, `test/contract/fixtures/oq-e03-orders-wire-contracts.json`, `src/resources/orders/*` (if needed), & `docs/decisions/adr-orders-live-wire-contracts.md` -- Run `orders.sandbox.test.ts` live against sandbox, capture and thoroughly scrub observed `OQ-E03-1`–`OQ-E03-4` responses (0 secrets/UUIDs/PII, `MID-TEST-REDACTED`), apply any live-evidenced non-breaking type or `reverse()` tightening, and record the ADR -- Settles `OQ-E03-1`–`OQ-E03-4` (Requirements 2–4).
- [x] `test/contract/orders.contract.test.ts` -- Replay `test/contract/fixtures/oq-e03-orders-wire-contracts.json` offline verifying raw wire fidelity and zero secret leakage -- Locks empirical `OQ-E03-*` shapes offline (Requirement 4).
- [x] Full regression, credential-absent skip, & packaging verification -- Verify credential-absent skip (`exit 0`, 0 network calls), live sandbox suite green, Node 20+ & Bun offline suites, `typecheck:build`, `typecheck`, `lint`, `build`, `audit:dist`, `verify:pack`, `test:runtime`, and `npm pack --dry-run` -- Verifies Requirements 1 & 5.

**Acceptance Criteria:**
- Given absent `KASHIER_TEST_*` credentials and `.env`, when `vitest run test/integration/orders.sandbox.test.ts` runs, then it skips cleanly with exit code `0` and zero network requests; given valid test-mode credentials, it passes against `test-api.kashier.io`/`test-fep.kashier.io`, settles `OQ-E03-1`–`OQ-E03-4`, and produces a sanitized fixture passing `sandbox-fixtures.test.ts` plus `docs/decisions/adr-orders-live-wire-contracts.md`.
- Given all committed Story 3.3 artifacts and any live-backed wire refinements, when all offline Node/Bun, typecheck, lint, `build`, `audit:dist`, `verify:pack`, `workerd`, and `npm pack --dry-run` gates execute, then 100% pass with only `dist/`, `package.json`, and `README.md` in the tarball.

## Implementation Notes

- Delivered opt-in dual-host sandbox integration suite (`test/integration/orders.sandbox.test.ts`), empirically verified `OQ-E03-1`–`OQ-E03-4` against `test-api.kashier.io` and `test-fep.kashier.io` (zero `src/resources/orders/*` changes required — `reverse()` `{ apiOperation: 'REVERSAL', reason }` reaches order lookup `404 Order not found`), recorded scrubbed fixture (`test/contract/fixtures/oq-e03-orders-wire-contracts.json`) and ADR (`docs/decisions/adr-orders-live-wire-contracts.md`), and added offline contract replay in `test/contract/orders.contract.test.ts`.
- Patched both `quick` review findings (added live filtered `exportTransactions` test + `oq-e03-3-export-filtered` fixture/replay case, and aligned fixture `"hosts"` to `["api"]`) and re-verified all gates green (9/9 live integration, 4/4 credential-absent skip, 165/165 Node & Bun offline, `lint`, `typecheck:build`, `typecheck`, `build`, `audit:dist`, `verify:pack`, 4/4 `workerd`, 8-file `npm pack --dry-run`).

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`): 0 high / 1 medium / 1 low / 0 false / 0 maybe-false.
  - `test/integration/orders.sandbox.test.ts` / `test/contract/fixtures/oq-e03-orders-wire-contracts.json` / `docs/decisions/adr-orders-live-wire-contracts.md` (`OQ-E03-3` supplied query params claimed in ADR/fixture `observedShape` without test or recorded case) — verdict: `medium`, route: `patch` — Verified: `orders.sandbox.test.ts` only called `exportTransactions()` with omitted params. Patching to exercise and record supplied `{ status, startDate, endDate }` in `orders.sandbox.test.ts`, `oq-e03-orders-wire-contracts.json`, and `orders.contract.test.ts`.
  - `test/contract/fixtures/oq-e03-orders-wire-contracts.json` (`"hosts": ["api", "fep"]` despite all cases targeting `"api"`) — verdict: `low`, route: `patch` — Verified: all recorded `OQ-E03-*` cases target `api` (`fep` mutations live in `oq-5-order-mutations.json`). Patching `"hosts"` to `["api"]`.

## Design Notes

- **Dual-host sandbox guard:** `guardedFetch` in `test/integration/orders.sandbox.test.ts` permits ONLY `https://test-api.kashier.io/` and `https://test-fep.kashier.io/` and records deduplicated method+URL entries (`[...new Set(requestedUrls)]`) so safe `GET` retries never cause flaky assertions.
- **Single consolidated `OQ-E03` fixture:** Store scrubbed live observations for `OQ-E03-1` through `OQ-E03-4` in `test/contract/fixtures/oq-e03-orders-wire-contracts.json` (capped to 1–2 sample items per list, all UUIDs/MIDs/PII scrubbed) so `sandbox-fixtures.test.ts` and `orders.contract.test.ts` validate them cleanly without modifying `probe-summary.json`.

## Verification

**Commands:**
- `npm run test:integration` -- expected: live sandbox suite passes (`orders.sandbox.test.ts` + Epic 01/02 suites)
- Credential-absent skip check (run `vitest run test/integration/orders.sandbox.test.ts` with `KASHIER_TEST_*` unset from a temp cwd containing no `.env`) -- expected: exit `0`, all tests skipped
- `npm run lint` -- expected: Biome exits 0 cleanly
- `npm run typecheck:build && npm run typecheck` -- expected: Web-Standard and workspace typechecks exit 0
- `npm test` & `bunx --bun vitest run` -- expected: 100% offline pass on Node 20+ and Bun (including `sandbox-fixtures.test.ts` and `oq-e03` replay)
- `npm run build && npm run audit:dist && npm run verify:pack && npm run test:runtime` -- expected: dual ESM/CJS, `attw`, `publint`, and `workerd` gates all pass
- `npm pack --dry-run` -- expected: tarball contains only `dist/*`, `package.json`, and `README.md`

**Manual checks (HITL step 3):**
- Visually inspect `test/contract/fixtures/oq-e03-orders-wire-contracts.json` to confirm zero unredacted secrets, live merchant IDs, UUIDs, or personal data before committing.
