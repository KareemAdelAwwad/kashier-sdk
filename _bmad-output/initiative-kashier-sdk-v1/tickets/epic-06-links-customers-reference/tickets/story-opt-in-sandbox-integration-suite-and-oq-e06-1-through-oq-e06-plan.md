---
title: 'Opt-in sandbox integration suite and OQ-E06-1 through OQ-E06-5 wire verification'
type: feature
ticket: 4
created: '2026-12-01'
status: built
baseline_revision: '8a576c4b95ecb5113ecce6b812a5e09e963633e9'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml'
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/arch-epic-links-customers-reference.md'
  - 'AGENTS.md'
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Epic 06's five live wire observations (`OQ-E06-1`–`OQ-E06-5`) across `client.paymentLinks`, `client.customers`, and `client.reference` remain unverified against live `test-api.kashier.io`, lacking an opt-in sandbox integration suite, scrubbed offline contract fixtures, an empirical ADR, and spec/spine synchronization.

**Approach:** Implement `test/integration/links-customers-reference.sandbox.test.ts` (reusing `loadSandboxEnv()`, skipping cleanly without credentials, enforcing forced `mode: 'test'`, host/header/retry guards, and mandatory `try`/`finally` cleanup), run it against `test-api.kashier.io` to empirically settle `OQ-E06-1`–`OQ-E06-5`, align any diverging SDK DTOs/serializers, record strictly scrubbed no-PII fixtures (`test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json`) replayed in `test/contract/links-customers-reference.contract.test.ts`, publish `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` registered in `AGENTS.md` §5, and sync `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md`.

## Boundaries & Constraints

**Always:**
- Reuse `loadSandboxEnv()` from `test/integration/_env.ts`; when `KASHIER_TEST_*` credentials are absent, all sandbox tests must skip cleanly with exit code `0` and zero outbound network calls.
- Force `mode: 'test'` with a host-guarded `fetch` wrapper rejecting any URL outside `https://test-api.kashier.io/`, any `Bearer ` auth prefix, any `Idempotency-Key` header, and any auth header (`Authorization`, `api-key`, `Kashier-Hash`) on `auth: 'none'` reference routes.
- Delete every test customer and payment link created during the live run inside `try`/`finally` blocks (even on assertion failure); never delete pre-existing sandbox records not created by this suite.
- Assert all mutating calls (`POST`/`PUT`/`DELETE`) stop after `1` HTTP attempt (`0` retries), and assert zero raw `secretKey`, `paymentApiKey`, `transferApiKey`, or `Authorization` leakage in messages, stacks, or `toJSON()`.
- Strictly scrub `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json`: mask MIDs to `MID-TEST-REDACTED`, redact secrets (`ksk_*`), UUIDs, hashes/signatures, and all real merchant/customer PII (`storeName`, `store`, real emails, phone numbers, real names/IDs); must pass `test/contract/sandbox-fixtures.test.ts` with `0` violations.
- Maintain `0` runtime deps, `0` `node:*` imports, `0` `process.env` reads under `src/`/`dist/`, `0` exported `any`, and `100%` `kashier-sdk/webhooks` isolation (`15` exports).

**Never:**
- Never run `mode: 'live'` mutations or commit real production/merchant/customer PII, secrets, UUIDs, or unmasked MIDs.
- Never break offline testability when `KASHIER_TEST_*` credentials are absent, and never regress `E01`–`E05` or Story `6.1`–`6.3` behavior.
- Never implement `v1.3` deferred XLSX bulk-import, Payment Pages, or Product Catalog endpoints.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| Credential-absent offline run | `KASHIER_TEST_*` unset in env & no `.env` | `links-customers-reference.sandbox.test.ts` skips cleanly with exit `0` and `0` network calls | No errors thrown |
| Live `OQ-E06-3` Customers lifecycle | `create`, `list`, `get`, `update`, `listPaymentLinks`, `listAuditLogs`, `delete` on `test-api.kashier.io` | Empirically verifies `_id` vs `C-...` path semantics and sub-resource envelopes; `POST`/`PUT`/`DELETE` execute `1` attempt (`0` retries); created customer deleted in `try`/`finally` | Normalized `KashierApiError` (if any) leaks zero secrets |
| Live `OQ-E06-1` & `OQ-E06-2` Payment Links lifecycle | Fixed & itemized (`invoiceItems`/`items`, `USD_VIRTUAL`) `create`, `list`, `get`, `update`, `getStatistics`, `listEvents`, `share`/`reshare` probe, `delete` on `test-api.kashier.io` | Empirically settles wire keys, `paymentType`, `USD_VIRTUAL`, detail `history`/`exchangeRateServiceAvailable`, soft-delete, and share gating; every created link deleted in `try`/`finally` | Sandbox-gated or validation errors normalized with zero secret leakage |
| Live `OQ-E06-4` & `OQ-E06-5` Reference routes | `/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate`, `/merchant/installments/{banks/plans,plans}` on `test-api.kashier.io` | Verifies `auth: 'none'` emits zero auth headers, unwrapped HTTP `200` exchange-rate vs error envelope (and `auth: 'none'` vs `secretKey`), and live `minimunInstallmentAmount`/`banknSystemID`/spaced keys | Non-2xx normalizes cleanly with zero secret leakage |
| Scrubbed fixture & offline contract replay | `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` + `test/contract/links-customers-reference.contract.test.ts` | Replays all `OQ-E06-1`–`OQ-E06-5` live shapes offline; passes `sandbox-fixtures.test.ts` with `0` PII/secret/UUID/MID violations | Fails CI immediately if any secret, UUID, or unmasked MID appears |

</intent-contract>

## Code Map

- `test/integration/_env.ts` -- Existing shared `loadSandboxEnv()` loader. Reuse verbatim.
- `test/integration/tokens.sandbox.test.ts` -- Existing Epic 5 opt-in sandbox suite precedent (host guard, secret-leak assertion helper, `describe.skipIf(!hasSandboxCredentials)`).
- `test/integration/links-customers-reference.sandbox.test.ts` -- NEW opt-in live sandbox suite covering `OQ-E06-1`–`OQ-E06-5` with forced `mode: 'test'`, host/header/retry guards, and `try`/`finally` cleanup.
- `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` -- NEW strictly scrubbed live wire fixture covering `OQ-E06-1`–`OQ-E06-5` (checked by `test/contract/sandbox-fixtures.test.ts`).
- `test/contract/links-customers-reference.contract.test.ts` -- NEW offline contract test replaying the scrubbed `OQ-E06-*` fixtures against `client.customers`, `client.paymentLinks`, and `client.reference`.
- `src/resources/{customers,payment-links,reference}/*` -- Update only if live `test-api.kashier.io` responses reveal a wire-shape divergence from OpenAPI assumptions (preserving all Story `6.1`–`6.3` contracts and zero breaking regressions).
- `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` -- NEW ADR recording empirical findings for `OQ-E06-1`–`OQ-E06-5`.
- `AGENTS.md` -- Register `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` in §5.
- `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/{contract.yaml,arch-epic-links-customers-reference.md}` & `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` -- Sync live empirical observations so zero spec-to-implementation drift remains.

## Tasks & Acceptance

**Execution:**
- [x] `test/integration/links-customers-reference.sandbox.test.ts` -- Implement opt-in sandbox integration suite reusing `loadSandboxEnv()`, forced `mode: 'test'`, strict host/header/retry guards, `try`/`finally` cleanup for every created customer and payment link, and empirical probes for `OQ-E06-1`–`OQ-E06-5`; run it against `test-api.kashier.io` using local `.env` credentials -- Empirically verifies all live `E06` wire contracts (`R5`).
- [x] `src/resources/{customers,payment-links,reference}/*` -- Align any DTOs, serializers, or response handlers where live `test-api.kashier.io` responses diverge from OpenAPI assumptions, updating unit tests as needed -- Eliminates wire-contract drift (`OKR-3`).
- [x] `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` & `test/contract/links-customers-reference.contract.test.ts` -- Record strictly scrubbed no-PII live wire fixtures for `OQ-E06-1`–`OQ-E06-5` and add offline contract replay tests verifying SDK parsing, `AD-5` helpers, and error normalization -- Locks live shapes into offline CI (`R5`).
- [x] `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` & `AGENTS.md` -- Publish the empirical Epic 06 live wire contracts ADR and register it in `AGENTS.md` §5 -- Preserves institutional wire knowledge (`R5`).
- [x] `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/{contract.yaml,arch-epic-links-customers-reference.md}` & `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` -- Sync settled `OQ-E06-1`–`OQ-E06-5` observations across contract, epic arch, and spine -- Ensures zero spec-to-implementation drift (`R5`).

**Acceptance Criteria:**
- Given an environment without `KASHIER_TEST_*` credentials (and no `.env`), when `test/integration/links-customers-reference.sandbox.test.ts` runs, then all sandbox tests skip cleanly with exit code `0` and zero outbound network requests.
- Given local `KASHIER_TEST_*` sandbox credentials, when `test/integration/links-customers-reference.sandbox.test.ts` runs against `test-api.kashier.io`, then it enforces forced `mode: 'test'`, rejects non-`test-api.kashier.io` URLs, `Bearer ` prefixes, `Idempotency-Key` headers, and auth headers on `auth: 'none'` routes, deletes every created customer and payment link inside `try`/`finally`, verifies `0` retries on mutations and zero credential leakage, and passes cleanly.
- Given live responses captured across `OQ-E06-1`–`OQ-E06-5`, when comparing against `contract.yaml` and inspecting `docs/decisions/adr-links-customers-reference-live-wire-contracts.md`, `AGENTS.md`, `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md`, then all five open questions are empirically documented with concrete evidence, any SDK divergences are aligned, and all docs/specs are synchronized.
- Given `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` and `test/contract/links-customers-reference.contract.test.ts`, when running `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm run test:runtime`, and `npm pack --dry-run`, then `sandbox-fixtures.test.ts` reports `0` PII/secret/UUID/MID violations and every offline, `workerd`, and packaging gate passes cleanly.

## Implementation Notes

- Implemented `test/integration/links-customers-reference.sandbox.test.ts` reusing `loadSandboxEnv()`, forced `mode: 'test'`, strict host/header/`auth: 'none'`/retry/secret-leak guards, and mandatory `try`/`finally` cleanup; ran live against `test-api.kashier.io` (4/4 passed).
- Empirically settled `OQ-E06-1`–`OQ-E06-5` and aligned SDK serializers/DTOs: `payment-links/validation.ts` maps both `invoiceItems` and `items` to wire `items`, `PAYMENT_LINK_TYPES` includes `'professional'`, `customers/types.ts` exposes live top-level `/payment-links` and `{ status, data: { logs } }` `/audit-logs` shapes, and `reference/types.ts` exposes live `/v2/constants/*` and `/v2/payment-fees/calculate` keys.
- Recorded strictly scrubbed fixture `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` (0 PII/secret/UUID/MID violations) and offline replay suite `test/contract/links-customers-reference.contract.test.ts` (5 tests).
- Published `docs/decisions/adr-links-customers-reference-live-wire-contracts.md`, registered it in `AGENTS.md` §5, and synced `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md`.
- Verified all live, offline (Node 20+ & Bun: 277 tests), `workerd` (8 tests), lint, typecheck, build, `audit:dist`, `attw`, `publint`, and `npm pack --dry-run` gates — all green.

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 3 findings — high 0, medium 2, low 1, false 0, maybe-false 0
- findings:
  - `medium` `patch` `test/integration/links-customers-reference.sandbox.test.ts:210-221,364-375` (`finally` cleanup blocks silently swallowed `DELETE` and retry-assertion errors) — Patched to track `primaryErr` and `cleanupFailure`, attempt cleanup for every remaining created ID, run `assertNoCredentialLeak`, and rethrow `cleanupFailure` after `try`/`catch`/`finally` when `primaryErr === undefined`.
  - `medium` `patch` `test/integration/links-customers-reference.sandbox.test.ts:149-156,241-247,261-266` (newly created `createdMongoId`, `simpleId`, `proId` were captured after `expect(...)` assertions) — Patched to capture/push IDs immediately after `await client.*.create(...)` before any assertions.
  - `low` `patch` `contract.yaml:199,208,280,340,349,431` & `arch-epic-links-customers-reference.md:33,122` (pre-sandbox shapes/wording remained unsynchronized with settled `OQ-E06-1`–`OQ-E06-5`) — Patched all cited lines in `contract.yaml` and `arch-epic-links-customers-reference.md` to match settled live wire shapes.

## Design Notes

- **Fixture scrubbing:** Never commit raw `storeName`, `store`, real emails, phone numbers, real customer names/IDs, UUIDs, `ksk_*` keys, or unmasked `MID-*` values in `oq-e06-links-customers-reference-wire-contracts.json`. Replace any real IDs/UUIDs/ObjectIds with deterministic synthetic placeholders (e.g. `507f1f77bcf86cd799439001`, `C-TEST-REDACTED`, `PL-TEST-REDACTED`, `MID-TEST-REDACTED`, `test-merchant@example.com`, `01000000000`, `Test Store`) and sensitive keys with `"[REDACTED]"`.
- **Credential-absent skip proof:** Verify skip behavior explicitly by running the integration suite with `KASHIER_TEST_MERCHANT_ID=""` or from a temp cwd without `.env` (or mocking `loadSandboxEnv`) so both credential-present and credential-absent paths are proven.

## Verification

**Commands:**
- `npx vitest run test/integration/links-customers-reference.sandbox.test.ts` -- expected: passes live against `test-api.kashier.io` with `.env` credentials and cleans up all created records.
- `npm run lint` -- expected: `biome check .` exits `0`.
- `npm run typecheck:build && npm run typecheck` -- expected: both exit `0`.
- `npm test` -- expected: all unit and contract tests (including `sandbox-fixtures.test.ts` and `links-customers-reference.contract.test.ts`) pass on Node 20+.
- `bunx --bun vitest run` -- expected: all unit and contract tests pass on Bun.
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: build, OXC AST `audit:dist`, `attw --pack .`, and `publint` all exit `0`.
- `npm run test:runtime` -- expected: Miniflare `workerd` smoke suite passes.
- `npm pack --dry-run` -- expected: tarball ships only `dist/`, `package.json`, and `README.md`.

## Auto Run Result

Status: built

### Summary

Implemented the opt-in Epic 06 sandbox integration suite (`test/integration/links-customers-reference.sandbox.test.ts`) reusing `loadSandboxEnv()`, forced `mode: 'test'`, strict host/header/`auth: 'none'`/retry/secret-leak guards, and mandatory `try`/`finally` cleanup. Ran live verification against `test-api.kashier.io` to empirically settle `OQ-E06-1` through `OQ-E06-5`, aligned diverging SDK serializers and DTOs (`items` wire key, `'professional'` `paymentType`, live Customer sub-resource envelopes, live Reference catalog/fee keys), recorded strictly scrubbed no-PII fixtures (`test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json`) and offline contract replay tests (`test/contract/links-customers-reference.contract.test.ts`), published `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` registered in `AGENTS.md` §5, and synchronized `contract.yaml`, `arch-epic-links-customers-reference.md`, and `arch-spine-kashier-sdk-v1.md`.

### Files Changed

- `test/integration/links-customers-reference.sandbox.test.ts` -- Opt-in live sandbox integration suite covering `OQ-E06-1`–`OQ-E06-5` with forced `mode: 'test'`, strict host/header/`auth: 'none'`/retry/secret-leak guards, immediate ID capture, and propagating `try`/`finally` cleanup.
- `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json` -- Strictly scrubbed live wire fixtures for `OQ-E06-1`–`OQ-E06-5` (0 PII/secret/UUID/MID violations).
- `test/contract/links-customers-reference.contract.test.ts` -- Offline contract replay suite covering all recorded `OQ-E06-1`–`OQ-E06-5` fixtures and `AD-5` installment helpers.
- `src/resources/payment-links/validation.ts` & `src/resources/payment-links/types.ts` -- Serialized SDK `invoiceItems`/`items` to verified wire key `items`, added `'professional'` to `PAYMENT_LINK_TYPES`, and added `envMode` and optional `PaymentLinkMessageResponse.data`.
- `src/resources/customers/types.ts` -- Expanded `CustomerPaymentLinksResponse`, `CustomerAuditLogsResponse`, `CustomerTimelineActor`, and `CustomerTimelineEntry` with live `OQ-E06-3` wire shapes while preserving optional `body`.
- `src/resources/reference/types.ts` -- Expanded `BankConstantsResponse`, `BankConstantShort`, `BankConstantLong`, `CityConstant`, `CountryConstant`, `IndustryConstant`, `IndustrySector`, and `PaymentFeeCalculation` with live `OQ-E06-5` wire keys.
- `test/unit/payment-links.test.ts` & `test/unit/customers.test.ts` -- Updated unit assertions for wire `items` serialization, `'professional'` type, and optional `CustomerPaymentLinksResponse.body`.
- `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` & `AGENTS.md` -- Published empirical Epic 06 ADR and registered it in `AGENTS.md` §5.
- `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/{contract.yaml,arch-epic-links-customers-reference.md}` & `_bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md` -- Synced settled `OQ-E06-1`–`OQ-E06-5` wire contracts across all spec documents.

### Review Findings Breakdown

- Patches applied: `3` (high `0`, medium `2`, low `1`)
  - `medium` `test/integration/links-customers-reference.sandbox.test.ts`: propagated cleanup failures after `try`/`catch`/`finally` when no primary error occurred while attempting all created IDs.
  - `medium` `test/integration/links-customers-reference.sandbox.test.ts`: captured newly created customer and payment link IDs immediately after `create()` before assertions.
  - `low` `contract.yaml` & `arch-epic-links-customers-reference.md`: synced remaining pre-sandbox resource-level response shapes and ToC wording with settled `OQ-E06-1`–`OQ-E06-5`.
- Deferred: `0`
- Rejected: `0`
- Follow-up review recommended: `false` (patched counts: high `0`, medium `2`, low `1`; both medium patches are in the sandbox integration test harness and were re-verified live against `test-api.kashier.io` with zero unverified risk remaining)

### Verification

- `npx vitest run test/integration/links-customers-reference.sandbox.test.ts` (live against `test-api.kashier.io`, 4/4 passed with full cleanup) -- PASS
- `npm run lint` (`biome check .`, 100 files) -- PASS
- `npm run typecheck:build && npm run typecheck` (`tsconfig.build.json` + `tsconfig.json`) -- PASS
- `npm test` (Node 20+, 26 files, 277 tests including `sandbox-fixtures.test.ts` & `links-customers-reference.contract.test.ts`) -- PASS
- `bunx --bun vitest run` (Bun, 26 files, 277 tests) -- PASS
- `npm run build && npm run audit:dist` (`tsdown`, 0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated) -- PASS
- `npm run verify:pack` (`attw --pack .` + `publint`) -- PASS
- `npm run test:runtime` (Miniflare `workerd`, 8 tests) -- PASS
- `npm pack --dry-run` (18 files: `dist/` + `package.json` + `README.md`) -- PASS

### Residual Risks

- On `test-api.kashier.io`, `GET /merchant/installments/{banks/plans,plans}` currently return HTTP `404` HTML (undeployed on sandbox) and `GET /v2/payment-link/{paymentLinkId}/events` returns HTTP `400` `"Invalid event type"`; both are documented in `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` and handled gracefully in `links-customers-reference.sandbox.test.ts` until Kashier enables them on sandbox.
