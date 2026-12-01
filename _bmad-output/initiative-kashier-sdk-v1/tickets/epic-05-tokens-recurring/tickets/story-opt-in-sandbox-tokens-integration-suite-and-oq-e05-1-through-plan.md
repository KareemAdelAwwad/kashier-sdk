---
title: 'Opt-in sandbox tokens integration suite and OQ-E05-1 through OQ-E05-5 wire verification'
type: feature
ticket: '3'
created: '2026-12-01'
status: built
baseline_revision: '3262ed90bea0f7fd26ad73a082feccf6c280cbd5'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
  - docs/decisions/adr-webhooks-live-wire-contracts.md
  - AGENTS.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Epic 05's `client.tokens` and recurring `client.sessions` implementations have only been verified offline and in `workerd`; five unprobed live wire observations (`OQ-E05-1`–`OQ-E05-5`) plus account-gated `OQ-4` (`CONTAUTH` vs. `RECURRING` MIT recurring charging) remain unverified against `test-api.kashier.io` and `test-fep.kashier.io`.

**Approach:** Extend `loadSandboxEnv()` with optional vaulted test token variables (`KASHIER_TEST_CARD_TOKEN`, `KASHIER_TEST_AGREEMENT_ID`, `KASHIER_TEST_CUSTOMER_REFERENCE`), add an opt-in host-guarded `test/integration/tokens.sandbox.test.ts` suite that safely settles `OQ-E05-1`–`OQ-E05-5` and `OQ-4` without ever deleting the vaulted token, align any diverging SDK wire types/unwrapping cleanly, commit strictly scrubbed fixtures passing `sandbox-fixtures.test.ts`, publish `docs/decisions/adr-tokens-live-wire-contracts.md` registered in `AGENTS.md` §5, and sync `contract.yaml`, `arch-epic-tokens-recurring.md`, and parent `arch-spine-kashier-sdk-v1.md`.

## Boundaries & Constraints

**Always:** Reuse and extend `loadSandboxEnv()` from `test/integration/_env.ts`; skip cleanly with exit code `0` and `0` network calls when base `KASHIER_TEST_*` credentials are absent (and skip vaulted-only tests cleanly when vaulted vars are absent); force `mode: 'test'` with a host-guarded `fetch` wrapper rejecting any URL outside `https://test-api.kashier.io/` and `https://test-fep.kashier.io/`, any `Bearer ` auth prefix, and any `Idempotency-Key` header; assert `0` retries (`1` attempt) on all mutating calls and zero secret/hash/CVV/raw-PAN leakage; treat `KASHIER_TEST_CARD_TOKEN` and `KASHIER_TEST_AGREEMENT_ID` as strictly read/charge-only (exercise `delete`/`deleteByCustomer` only on synthetic nonexistent token IDs or a disposable token created during the same test run); never silently swallow unexpected `403` or API error responses; scrub all committed fixtures of real UUIDs, `cardToken`, `agreementId`, `customerReference`, unmasked PAN, CVV, `ksk_*`, merchant PII (`storeName`, `store`, real emails), real HMACs, and unmasked `MID-*`; keep offline suites 100% network-free, zero `process.env` reads under `src/`, zero runtime dependencies, and 100% `kashier-sdk/webhooks` isolation.

**Never:** Never delete or mutate `KASHIER_TEST_CARD_TOKEN`; never issue `mode: 'live'` calls or use real production card numbers; never weaken `sandbox-fixtures.test.ts` or commit unredacted live tokens/UUIDs/secrets; never break existing core, sessions, orders, or webhooks offline/sandbox suites.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Missing credentials skip | Base `KASHIER_TEST_*` absent (env + `.env`) | Suite skips via `describe.skipIf(!hasSandboxCredentials)` with exit code `0` and `0` HTTP calls | No failure |
| Partial credentials (no vaulted vars) | Base `KASHIER_TEST_*` present; vaulted vars absent | Base `OQ-E05-1`, `OQ-E05-2`, `OQ-E05-3`, `OQ-E05-5`, and synthetic `OQ-E05-4` tests run; vaulted-token-only `OQ-4` block skips cleanly | No failure |
| `OQ-E05-1` Merchant list & delete (`api`) | `client.tokens.list({ page: 1, limit: 10, sortType: -1 })` + `delete('synthetic-nonexistent-...')` | Captures live `{ message, data, pagination }` envelope, `sortType`, `agreementExpiry`, and nonexistent-token delete behavior (`1` attempt, `0` retries); never touches `KASHIER_TEST_CARD_TOKEN` | Unexpected 403/error fails loudly; all errors verified leak-free |
| `OQ-E05-2` Binary export (`api`) | `client.tokens.export()` | Captures live `Content-Type`, `Content-Disposition`, and `Uint8Array` payload (or honest account-gated error if disabled in sandbox) | Normalized `KashierApiError` verified leak-free; never silently swallowed |
| `OQ-E05-3` Customer `/v3/cards/*` (`fep`) | `listByCustomer(vaultedRef)`, `get(vaultedToken, { customerReference })`, `deleteByCustomer('synthetic-nonexistent-...', vaultedRef)`, and safe `create()` probe | Verifies `Kashier-Hash` auth, `GET /v3/cards/tokens/{token}` shape, synthetic delete `merchantId` requirement (`1` attempt), and whether standalone `create()` is active or PCI-gated (if a disposable token is created, clean it up in `finally` — never touch vaulted token) | Normalized `KashierApiError` verified leak-free (including PAN/CVV redaction) |
| `OQ-E05-4` & `OQ-4` Pay-with-Token (`fep`) | `client.tokens.charge()` with synthetic token + vaulted `KASHIER_TEST_CARD_TOKEN` / `KASHIER_TEST_AGREEMENT_ID` testing `CONTAUTH` vs `RECURRING` MIT recurring charges (minimal test amount) | Empirically settles `CONTAUTH` vs `RECURRING`, `kashierHash`-only vs `secretAndHash`, `cardToken` wire key, and live response/outcome classification (`1` attempt, `0` retries, zero `Idempotency-Key`) | Unexpected errors surface loudly; any wire divergence aligned cleanly in SDK + ADR |
| `OQ-E05-5` Extended recurring session (`api`) | `client.sessions.create()` with `saveCard: 'forced'`, `interactionSource: 'RECURRING'`, extended `SessionAgreement` schedule fields, and `customer.reference` | Confirms live `test-api.kashier.io` acceptance of extended `SessionAgreement` fields (`1` attempt, `0` retries) | Any rejected field documented in ADR and aligned in SDK |
| Scrubbed fixture hygiene | `test/contract/fixtures/oq-e05-tokens-wire-contracts.json` | Contains strictly scrubbed live wire shapes passing `sandbox-fixtures.test.ts` with `0` violations and replayed in `test/contract/tokens.contract.test.ts` | Any raw UUID, token, MID, PII, CVV, PAN, `ksk_*`, or HMAC fails test |

</intent-contract>

## Code Map

- `test/integration/_env.ts` -- Extend `SandboxEnv` and `loadSandboxEnv()` with optional `cardToken` (`KASHIER_TEST_CARD_TOKEN`), `agreementId` (`KASHIER_TEST_AGREEMENT_ID`), `customerReference` (`KASHIER_TEST_CUSTOMER_REFERENCE`), and `hasVaultedTokenCredentials`.
- `test/integration/tokens.sandbox.test.ts` -- New opt-in dual-host sandbox suite (`test-api.kashier.io` / `test-fep.kashier.io`) settling `OQ-E05-1`–`OQ-E05-5` and `OQ-4` while keeping `KASHIER_TEST_CARD_TOKEN` read/charge-only.
- `src/resources/tokens/*` & `src/resources/sessions/*` -- Conditional wire-alignment seam: adjust DTOs, unwrapping, or serialization only if live `OQ-E05-1`–`OQ-E05-5` / `OQ-4` responses empirically diverge from current assumptions.
- `test/contract/fixtures/oq-e05-tokens-wire-contracts.json` -- Strictly scrubbed recorded live wire fixtures for `OQ-E05-1`–`OQ-E05-5` & `OQ-4` (masked MIDs/cards, redacted tokens/agreements/customerRefs/UUIDs/PII/secrets/hashes).
- `test/contract/tokens.contract.test.ts` -- Replay scrubbed `oq-e05-tokens-wire-contracts.json` fixtures offline.
- `test/contract/sandbox-fixtures.test.ts` -- Existing automated scanner verifying zero unredacted secrets, `ksk_*`, UUIDs, or unmasked `MID-*` across every `.json` in `test/contract/fixtures/`.
- `docs/decisions/adr-tokens-live-wire-contracts.md` -- New concise ADR recording empirical `OQ-E05-1`–`OQ-E05-5` & `OQ-4` findings and any wire alignments.
- `AGENTS.md` -- Register `docs/decisions/adr-tokens-live-wire-contracts.md` in §5.
- `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/{contract.yaml,arch-epic-tokens-recurring.md}` & `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` -- Sync settled `OQ-E05-1`–`OQ-E05-5` / `OQ-4` observations and mark `E05` Contract index `Active` + Capability map updated.

## Tasks & Acceptance

**Execution:**
- [x] `test/integration/_env.ts` -- Extend `SandboxEnv` and `loadSandboxEnv()` with optional `cardToken`, `agreementId`, `customerReference`, and `hasVaultedTokenCredentials` -- Reuses shared env loader across all sandbox suites with clean absent-credential skipping.
- [x] `test/integration/tokens.sandbox.test.ts` -- Implement host-guarded `mode: 'test'` dual-host sandbox suite covering `OQ-E05-1`–`OQ-E05-5` and `OQ-4` (`CONTAUTH` vs `RECURRING` on vaulted token), treating `KASHIER_TEST_CARD_TOKEN` as read/charge-only and exercising deletes strictly on synthetic nonexistent IDs (or disposable tokens), asserting `0` mutation retries, no `Bearer `, no `Idempotency-Key`, and zero credential/CVV/PAN leaks -- Empirically verifies all live `E05` wire contracts safely.
- [x] `src/resources/tokens/*` & `src/resources/sessions/*` -- Run the live sandbox suite against `test-api.kashier.io` and `test-fep.kashier.io`, inspect every live wire response, and align SDK wire types/unwrapping/serialization cleanly if any live response diverges from OpenAPI assumptions (without breaking offline contracts) -- Ensures 100% live wire fidelity before `v1.0` freeze.
- [x] `test/contract/fixtures/oq-e05-tokens-wire-contracts.json` & `test/contract/tokens.contract.test.ts` -- Save strictly scrubbed live wire fixtures (zero real UUIDs, `cardToken`, `agreementId`, `customerReference`, PAN, CVV, `ksk_*`, PII, or real HMACs) passing `sandbox-fixtures.test.ts` with 0 violations, and add offline replay tests -- Locks empirical wire shapes into offline CI.
- [x] `docs/decisions/adr-tokens-live-wire-contracts.md`, `AGENTS.md`, `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml`, `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md`, & `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` -- Record empirical `OQ-E05-1`–`OQ-E05-5` & `OQ-4` decisions in the ADR, register it in `AGENTS.md` §5, and synchronize epic + spine architecture artifacts -- Prevents spec-to-implementation drift.
- [x] Verification gates -- Re-run all offline, `workerd`, live sandbox, and packaging gates (`lint`, `typecheck:build`, `typecheck`, Node & Bun Vitest, live `tokens.sandbox.test.ts`, credential-absent skip check, `build`, `audit:dist`, `verify:pack`, `npm pack --dry-run`, `test:runtime`) -- Proves full Epic 05 readiness across all runtimes.

**Acceptance Criteria:**
- Given absent base `KASHIER_TEST_*` credentials, when `test/integration/tokens.sandbox.test.ts` runs, then all sandbox tests skip cleanly with exit code `0` and `0` network calls; when base credentials exist without vaulted token vars, base tests run and vaulted-only tests skip cleanly.
- Given local `KASHIER_TEST_*` plus vaulted `KASHIER_TEST_CUSTOMER_REFERENCE`, `KASHIER_TEST_CARD_TOKEN`, and `KASHIER_TEST_AGREEMENT_ID`, when `test/integration/tokens.sandbox.test.ts` runs against `test-api.kashier.io` and `test-fep.kashier.io`, then all `OQ-E05-1`–`OQ-E05-5` and `OQ-4` observations are empirically settled, `KASHIER_TEST_CARD_TOKEN` is never deleted, all mutations stop after `1` attempt with no `Bearer ` or `Idempotency-Key`, and zero secrets/CVVs/PANs leak.
- Given scrubbed live fixtures committed to `test/contract/fixtures/oq-e05-tokens-wire-contracts.json`, when `test/contract/sandbox-fixtures.test.ts` and `test/contract/tokens.contract.test.ts` run offline, then `0` hygiene violations occur and offline contract replay passes on Node 20+ and Bun.
- Given `docs/decisions/adr-tokens-live-wire-contracts.md`, `AGENTS.md` §5, `contract.yaml`, `arch-epic-tokens-recurring.md`, and `arch-spine-kashier-sdk-v1.md`, when all offline, `workerd`, live sandbox, and packaging gates execute, then every gate exits `0` with zero drift between code, fixtures, ADR, and architecture contracts.

## Implementation Notes

- Implemented by subagent (`d76ddee0-362b-4669-a690-3b5e6de7394e`) across 10 files (`test/integration/_env.ts`, `test/integration/tokens.sandbox.test.ts`, `src/resources/tokens/pay-types.ts`, `test/contract/fixtures/oq-e05-tokens-wire-contracts.json`, `test/contract/tokens.contract.test.ts`, `docs/decisions/adr-tokens-live-wire-contracts.md`, `AGENTS.md`, `contract.yaml`, `arch-epic-tokens-recurring.md`, `arch-spine-kashier-sdk-v1.md`).
- Empirically settled `OQ-E05-1`–`OQ-E05-5` and `OQ-4` against live `test-api.kashier.io` and `test-fep.kashier.io`: `CONTAUTH` confirmed as MIT recurring winner (`HTTP 200 CAPTURED`), `RECURRING` fails MPGS `transaction.source = MERCHANT`, `POST`/`GET`/`DELETE fep/v3/cards/tokens*` active on sandbox, extended `SessionAgreement` verified on `POST api/v3/payment/sessions`, and `api/v3/payment/tokenization/tokens*` & `/export` currently undeployed (`HTTP 404` HTML).
- Verified with `npm run lint` (82 files, 0 issues), `npm run typecheck:build && npm run typecheck`, `npm test` (21/21 files, 234/234 tests on Node 20+ including `sandbox-fixtures.test.ts`), `bunx --bun vitest run` (21/21 files, 234/234 tests on Bun), live `npx vitest run test/integration/tokens.sandbox.test.ts` (6/6 passed), isolated absent-credential skip check, `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run`, and `npm run test:runtime` (7/7 `workerd` tests).

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 2 findings — high 0, medium 0, low 2, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `test/contract/tokens.contract.test.ts:620-791` omitted offline replay of `oq-e05-4-charge-invalid-card-details` — Confirmed in diff; patched by re-engaging implementer subagent (`d76ddee0-362b-4669-a690-3b5e6de7394e`) to replay `oq-e05-4-charge-invalid-card-details` and assert `KashierValidationError` (`httpStatus: 400`).
  - `[low]` `[patch]` `test/integration/tokens.sandbox.test.ts:886-907,942-962` `assertNoCredentialLeak()` did not assert emitted `Kashier-Hash` literal header values were absent from serialized error payloads — Confirmed against `contract.yaml` `safety_guards`; patched by collecting `sentHashes` inside `guardedFetch` and passing `...sentHashes` into every `assertNoCredentialLeak()` call.

## Design Notes

- **Non-destructive vaulted token probing:** `KASHIER_TEST_CARD_TOKEN` and `KASHIER_TEST_AGREEMENT_ID` are passed only to read (`listByCustomer`, `get`) and charge (`charge` with minimal test amount such as `"1"` or `"10"` EGP) probes — never to `delete()` or `deleteByCustomer()`. Delete probes use a clearly synthetic token ID (`probe-nonexistent-e05-token-0000`) so the vaulted token remains intact across repeated runs.
- **Strict fixture scrubbing:** Before writing `test/contract/fixtures/oq-e05-tokens-wire-contracts.json`, scrub all live `merchantId`, `secretKey`, `paymentApiKey`, `transferApiKey`, `cardToken`, `agreementId`, `customerReference`, `cardDataToken`, `cvvToken`, UUIDs, `ksk_*` strings, `storeName`/`store`, real emails, and `Kashier-Hash` / `hash` / `signature` values to deterministic redacted placeholders (`MID-TEST-REDACTED`, `tok_test_redacted`, `agr_test_redacted`, `cust_test_redacted`, `[REDACTED]`).
- **Fresh unique order IDs for `OQ-4`:** Use a distinct unique `order.reference` (e.g. timestamp + probe suffix) for every `client.tokens.charge()` probe (synthetic error, `CONTAUTH`, and `RECURRING`) so duplicate-order-ID rejections never distort the `OQ-4` comparison.
- **Disposable `create()` cleanup:** If the `client.tokens.create()` probe mints a disposable test token on sandbox, delete only that newly minted token in a `try/finally` block (never touching `KASHIER_TEST_CARD_TOKEN`), and ensure no raw PAN, CVV, `cvvToken`, or real UUIDs/tokens ever enter logs or `oq-e05-tokens-wire-contracts.json`.

## Verification

**Commands:**
- `npm run lint` -- expected: 0 Biome errors or warnings
- `npm run typecheck:build && npm run typecheck` -- expected: 0 TypeScript errors
- `npm test` -- expected: 100% pass on Node 20+ (including `sandbox-fixtures.test.ts` and `tokens.contract.test.ts`)
- `bunx --bun vitest run` -- expected: 100% pass on Bun
- `npx vitest run test/integration/tokens.sandbox.test.ts` -- expected: live sandbox suite passes cleanly with all `OQ-E05-1`–`OQ-E05-5` & `OQ-4` verified (and skips cleanly with exit 0 when credentials are absent)
- `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run` -- expected: 0 errors, `attw` 8/8 green, `publint` clean, tarball ships only `dist/`, `package.json`, `README.md`
- `npm run test:runtime` -- expected: 100% pass in Miniflare `workerd`


## Auto Run Result

Status: built

- **Summary:** Implemented Story 5.3 end to end: extended `loadSandboxEnv()` with optional vaulted test token variables, built the opt-in dual-host `test/integration/tokens.sandbox.test.ts` suite (strictly non-destructive toward `KASHIER_TEST_CARD_TOKEN`), empirically settled `OQ-E05-1`–`OQ-E05-5` and `OQ-4` against live `test-api.kashier.io` and `test-fep.kashier.io`, saved strictly scrubbed offline fixtures passing `sandbox-fixtures.test.ts` with 0 violations, published `docs/decisions/adr-tokens-live-wire-contracts.md` registered in `AGENTS.md` §5, synced `contract.yaml`, `arch-epic-tokens-recurring.md`, and `arch-spine-kashier-sdk-v1.md`, and passed all offline, `workerd`, live sandbox, and packaging gates.
- **Files Changed:**
  - `test/integration/_env.ts` — Extended `SandboxEnv` and `loadSandboxEnv()` with `cardToken`, `agreementId`, `customerReference`, and `hasVaultedTokenCredentials`.
  - `test/integration/tokens.sandbox.test.ts` — Added host-guarded opt-in dual-host sandbox suite settling `OQ-E05-1`–`OQ-E05-5` & `OQ-4` with non-destructive vaulted token handling, disposable token `try/finally` cleanup, fresh unique `order.reference` per charge, `0`-retry assertions, and secret/PAN/CVV/`Kashier-Hash` leak checks.
  - `src/resources/tokens/pay-types.ts` — Updated `RECURRING_INTERACTION_SOURCES` JSDoc with empirically settled `OQ-4` finding (`CONTAUTH` captures MIT recurring; `RECURRING` fails MPGS `transaction.source = MERCHANT`).
  - `test/contract/fixtures/oq-e05-tokens-wire-contracts.json` — Committed strictly scrubbed live wire fixtures for `OQ-E05-1`–`OQ-E05-5` & `OQ-4`.
  - `test/contract/tokens.contract.test.ts` — Added offline replay tests for all 12 cases in `oq-e05-tokens-wire-contracts.json`.
  - `docs/decisions/adr-tokens-live-wire-contracts.md` — Recorded empirical `OQ-E05-1`–`OQ-E05-5` & `OQ-4` wire contracts.
  - `AGENTS.md` — Registered `docs/decisions/adr-tokens-live-wire-contracts.md` in §5.
  - `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml` — Synced settled `OQ-E05-1`–`OQ-E05-5` / `OQ-4` observations and linked `oq-e05-tokens-wire-contracts.json`.
  - `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md` — Updated Open questions section with empirical resolutions.
  - `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` — Updated Open questions recording `OQ-1`–`OQ-5` and `OQ-E05-1`–`OQ-E05-5` as empirically settled.
- **Review Findings Breakdown:**
  - Patches applied: `2` (`high`: `0`, `medium`: `0`, `low`: `2`) — Added offline replay of `oq-e05-4-charge-invalid-card-details` in `test/contract/tokens.contract.test.ts` and added emitted `Kashier-Hash` literal leak assertions in `test/integration/tokens.sandbox.test.ts`.
  - Items deferred: `0`
  - Rejected findings: `0`
- **Follow-up Review Recommendation:** `false` (patched counts: `high: 0`, `medium: 0`, `low: 2`).
- **Verification Performed:**
  - `npm run lint` (`biome check .`) — passed (82 files, 0 errors/warnings)
  - `npm run typecheck:build && npm run typecheck` — passed (0 errors)
  - `npm test` (Node 20+) — passed (21/21 files, 234/234 tests, including `sandbox-fixtures.test.ts` 13/13 and `tokens.contract.test.ts` 9/9)
  - `bunx --bun vitest run` (Bun) — passed (21/21 files, 234/234 tests)
  - `npx vitest run test/integration/tokens.sandbox.test.ts` (live sandbox) — passed (6/6 tests across `test-api.kashier.io` & `test-fep.kashier.io`)
  - Isolated absent-credential skip check (`bun --no-env-file` on empty temp dir) — passed (`hasSandboxCredentials: false`, `hasVaultedTokenCredentials: false`)
  - `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run` — passed (`attw` 8/8 green, `publint` clean, `audit:dist` 4 transitive webhook files isolated, 18 tarball files)
  - `npm run test:runtime` (Miniflare `workerd`) — passed (7/7 tests)
- **Residual Risks:** `OQ-E05-1` and `OQ-E05-2` (`/v3/payment/tokenization/tokens*` and `/export`) currently return HTTP `404` HTML on Kashier's sandbox (`test-api.kashier.io`); `tokens.sandbox.test.ts` will automatically validate `HTTP 200` payloads once Kashier deploys those routes on sandbox.
