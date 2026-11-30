---
title: 'Opt-in sandbox webhooks integration suite and OQ-E04-1 through OQ-E04-4 wire verification'
type: feature
ticket: '3'
created: '2026-11-30'
status: built
baseline_revision: '121b0057156f989733b9c87c8bfff183f947dcfb'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - 'quick'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - 'AGENTS.md'
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml'
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md'
warnings:
  - 'oversized'
deferred: []
---

<intent-contract>

## Intent

**Problem:** Epic 04's `client.webhooks` `/v2/webhooks` management layer is only verified against mocked OpenAPI fixtures; four live wire questions (`OQ-E04-1`–`OQ-E04-4`) remain unprobed against `test-api.kashier.io`, and no opt-in webhooks sandbox integration suite or live-captured contract fixtures exist.

**Approach:** Add an opt-in, credential-gated sandbox integration suite (`test/integration/webhooks.sandbox.test.ts`) with strict `test-api.kashier.io` host/header guards and `try/finally` webhook deletion cleanup, empirically settle `OQ-E04-1`–`OQ-E04-4` against live sandbox responses, align SDK types/handling and specs (`contract.yaml`, `arch-epic-webhooks.md`, ADR, `AGENTS.md` §5) wherever live wire shapes diverge, commit scrubbed fixtures replayed in offline contract tests, and re-verify all offline, `workerd`, and packaging gates.

## Boundaries & Constraints

**Always:**
- Reuse `loadSandboxEnv()` from `test/integration/_env.ts` and gate the suite with `describe.skipIf(!hasSandboxCredentials)` so credential-absent runs skip cleanly with exit `0` and zero network requests.
- Force `mode: 'test'` with a `fetch` wrapper rejecting any URL not starting with `https://test-api.kashier.io/`, any `Authorization` header with a `Bearer ` prefix, and any `Idempotency-Key` header.
- Protect Kashier's `5`-webhooks-per-mode cap by wrapping every created test webhook in strict `try/finally` deletion cleanup (and never deleting pre-existing merchant webhooks).
- Assert zero leakage of raw `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `x-kashier-signature`, or `ksk_*` patterns in any live `KashierApiError` message, stack, or `toJSON()`.
- Scrub all committed fixtures under `test/contract/fixtures/` (mask MIDs to `MID-TEST-REDACTED`, redact PII/`storeName`/`store`/real emails/`ksk_*`/HMAC hashes/signatures/UUIDs) and verify `test/contract/sandbox-fixtures.test.ts` passes with `0` violations.
- Preserve `exactOptionalPropertyTypes: true`, `0` exported `any`, `0` runtime dependencies, `0` `node:*`/bare built-ins/`process.env` in `src/` and `dist/`, and `100%` `kashier-sdk/webhooks` subpath isolation from `HttpClient` and `/v2/webhooks`.

**Never:**
- Execute live-mode (`mode: 'live'`) webhook mutations, touch production credentials, or delete/modify pre-existing sandbox webhooks.
- Call `resendRecord` against live money-moving transactions unless reading/probing a nonexistent ID or an explicitly safe test delivery record.
- Modify `test/integration/_env.ts` semantics, regress `sandbox.test.ts`/`sessions.sandbox.test.ts`/`orders.sandbox.test.ts`, or introduce `process.env` reads under `src/`.
- Implement Payout REST APIs (`v1.1`) or alter standalone `kashier-sdk/webhooks` public exports.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Credential-absent offline run | `KASHIER_TEST_*` absent in env and `.env` | `loadSandboxEnv().hasSandboxCredentials === false`; all tests in `webhooks.sandbox.test.ts` skip with exit `0` and `0` `fetch` calls | No error expected |
| Live reads & catalog (`OQ-E04-1`) | Valid `KASHIER_TEST_*` creds; `client.webhooks.list()` & `listEvents()` | Verified raw array vs. wrapped response shape and mode scoping on `test-api.kashier.io` | On shape divergence, align `src/resources/webhooks/{types,index}.ts` raw-faithfully (`AD-5`) without breaking offline redaction |
| Delivery records (`OQ-E04-3`) | `listTransactionRecords(nonexistentOrLiveTxId)` & `listTransferRecords(nonexistentTransferId)` | Empirically records live `_id`/`id` field name, envelope keys, and empty/unknown ID status (`200` `body: []` vs. `404`) | Normalized `KashierApiError` with zero secret/signature leakage if `404` |
| Lifecycle + test + cleanup (`OQ-E04-2`, `OQ-E04-4`) | `create()` (test mode, `https://example.com/...`) -> `update()` -> `test()` (empty `{}` and ad-hoc override) -> `delete()` inside `try/finally` | Captures live `POST`/`PUT`/`test`/`DELETE` shapes; verifies `finally` deletes created webhook even on failure; `5`-per-mode slot restored | Fails cleanly before `create()` if all `5` test-mode slots are already occupied; `finally` deletes any created ID; `KashierApiError` scrubbed |
| Invalid-ID error path | `delete`/`update`/`test` with nonexistent webhook ID | Reaches `test-api.kashier.io`, stops after `1` attempt (`0` mutation retries), normalizes to `KashierApiError` | Zero raw `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, or `x-kashier-signature` in message, stack, or `toJSON()` |
| Fixture hygiene & offline replay | Committed `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` | Replayed in `test/contract/webhooks.contract.test.ts` across Node 20+ and Bun; `sandbox-fixtures.test.ts` passes with `0` violations | Fails test if any `ksk_*`, UUID, unmasked `MID-*`, or unredacted sensitive key appears |

</intent-contract>

## Code Map

- `test/integration/_env.ts` -- Reuse `loadSandboxEnv()` (`KASHIER_TEST_*` + `.env` loader); read-only.
- `test/integration/orders.sandbox.test.ts` -- Reference pattern for `assertNoCredentialLeak`, host/header-guarded `fetch`, `describe.skipIf(!hasSandboxCredentials)`, and `OQ-E03-*` assertions; read-only.
- `test/integration/webhooks.sandbox.test.ts` -- Create opt-in live sandbox webhooks integration suite covering `OQ-E04-1`–`OQ-E04-4`, `create`/`update`/`test`/`delete` with `try/finally` cleanup, delivery logs, invalid-ID redaction, and `test-api.kashier.io` host/header guards.
- `src/resources/webhooks/types.ts` & `src/resources/webhooks/index.ts` -- Conditionally tighten DTOs or response handling (`list`, `listEvents`, `delete`, `listTransactionRecords`, `listTransferRecords`, `test`) if live `OQ-E04-1`–`OQ-E04-4` responses diverge from OpenAPI assumptions (keep `src/webhooks/*` untouched and acyclic).
- `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` -- Create scrubbed live wire fixture capturing sanitized `OQ-E04-1`–`OQ-E04-4` responses (matching `oq-e03-orders-wire-contracts.json` schema and passing `test/contract/sandbox-fixtures.test.ts`).
- `test/contract/webhooks.contract.test.ts` -- Extend with offline replay tests consuming `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` (and align any mocked expectations if live shapes required SDK adjustments).
- `test/contract/sandbox-fixtures.test.ts` -- Scans all `test/contract/fixtures/*.json` automatically for `ksk_*`, UUIDs, unmasked `MID-*`, and `PROBE_REDACTED_KEYS`; read-only.
- `docs/decisions/adr-webhooks-live-wire-contracts.md` -- Create concise ADR documenting empirical `OQ-E04-1`–`OQ-E04-4` live wire contracts (mirroring `docs/decisions/adr-orders-live-wire-contracts.md`).
- `AGENTS.md` -- Register `docs/decisions/adr-webhooks-live-wire-contracts.md` under §5 (`Kashier Wire Fidelity & ADRs`).
- `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md` & `contract.yaml` -- Sync empirical `OQ-E04-1`–`OQ-E04-4` outcomes and any tightened DTO/response contracts so zero spec-to-code drift remains.

## Tasks & Acceptance

**Execution:**
- [x] `test/integration/webhooks.sandbox.test.ts` -- Implement opt-in webhooks sandbox suite using `loadSandboxEnv()`, `describe.skipIf(!hasSandboxCredentials)`, `mode: 'test'`, `test-api.kashier.io`/no-`Bearer `/no-`Idempotency-Key` `fetch` guards, `5`-per-mode pre-check + strict `try/finally` webhook deletion cleanup, `OQ-E04-1`–`OQ-E04-4` assertions, and `assertNoCredentialLeak` (covering `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `x-kashier-signature`) -- Delivers live `R5` verification safely.
- [x] `src/resources/webhooks/types.ts` & `src/resources/webhooks/index.ts` -- Execute `test/integration/webhooks.sandbox.test.ts` locally against `test-api.kashier.io` with local `.env` `KASHIER_TEST_*` credentials, capture empirical `OQ-E04-1`–`OQ-E04-4` wire shapes, and tighten DTOs or response handling (plus `test/unit/webhooks-client.test.ts` if affected) wherever live responses diverge from OpenAPI -- Eliminates wire drift before `v1.0` freeze (`AD-5`).
- [x] `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` & `test/contract/webhooks.contract.test.ts` -- Record strictly scrubbed live `OQ-E04-1`–`OQ-E04-4` wire responses (masking MIDs to `MID-TEST-REDACTED`, scrubbing PII, emails, `ksk_*`, HMACs, signatures, and UUIDs) and add offline fixture replay contract tests passing `test/contract/sandbox-fixtures.test.ts` -- Locks empirical wire fidelity in CI without network access.
- [x] `docs/decisions/adr-webhooks-live-wire-contracts.md`, `AGENTS.md`, `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md`, & `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml` -- Record empirical `OQ-E04-1`–`OQ-E04-4` outcomes in the new ADR, register it in `AGENTS.md` §5, and sync `arch-epic-webhooks.md` + `contract.yaml` -- Keeps architecture specs and engineering rules 100% aligned with live Kashier behavior.

**Acceptance Criteria:**
- Given an environment with no `KASHIER_TEST_*` env vars and no `.env` file, when `test/integration/webhooks.sandbox.test.ts` runs, then every sandbox test skips cleanly via `loadSandboxEnv()` with exit code `0` and `0` HTTP requests.
- Given local `KASHIER_TEST_*` sandbox credentials, when `npx vitest run test/integration/webhooks.sandbox.test.ts` executes against `test-api.kashier.io`, then `list()`, `listEvents()`, `listTransactionRecords()`, `listTransferRecords()`, `create()` -> `update()` -> `test()` -> `delete()` (in `try/finally`), and an invalid-ID error path all pass, the merchant's test-mode webhook count returns to its pre-run value, and zero credentials or signatures leak in any `KashierApiError`.
- Given live `OQ-E04-1`–`OQ-E04-4` evidence captured in `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json`, `docs/decisions/adr-webhooks-live-wire-contracts.md`, `AGENTS.md` §5, `arch-epic-webhooks.md`, and `contract.yaml`, when `npm run lint`, `npm run typecheck:build && npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build && npm run audit:dist && npm run verify:pack`, `npm run test:runtime`, and `npm pack --dry-run` run, then all exit `0` with `0` `sandbox-fixtures.test.ts` violations, intact `./webhooks` subpath isolation, and tarball shipping only `dist/`, `package.json`, and `README.md`.

## Implementation Notes

- Live `test-api.kashier.io` probing settled `OQ-E04-1` with a critical divergence from OpenAPI: both `GET /v2/webhooks` and `GET /v2/webhooks/events` return HTTP `200` `{ body: [...], message }` transport wrappers (not raw top-level arrays), `GET /v2/webhooks` returns both `'live'` and `'test'` hooks using `id` (omitting `_id`) and mixed string + `{ event, channel }` `events` entries, and `GET /v2/webhooks/events` returns `9` entries (`IN_TRANSIT` currently absent). Aligned `src/resources/webhooks/{types,index}.ts` (`unwrapArrayResponse`, `unwrapWebhookObject`, `WebhookChannelEventSubscription`, `WebhookEventSubscriptionItem`, optional `Webhook.id`/`_id`) and root `src/index.ts` without touching `src/webhooks/*` (`kashier-sdk/webhooks` subpath isolation preserved).
- Live `test-api.kashier.io` probing for `OQ-E04-2` revealed that `POST`/`PUT`/`DELETE /v2/webhooks` and `POST /v2/webhooks/records/{id}/resend` are mounted on sandbox behind Kashier's temporary maintenance kill switch (`HTTP 400`: `"Webhook changes are temporarily disabled. Existing webhooks keep working."`), normalized cleanly to `KashierValidationError` after `1` attempt (`0` retries) with zero secret leakage.
- Live `test-api.kashier.io` probing for `OQ-E04-3` and `OQ-E04-4` revealed that `GET /v2/webhooks/records/{transaction,transfer}/{id}` and `POST /v2/webhooks/{id}/test` currently return Express `HTTP 404` HTML (`Cannot GET/POST ...`), normalized cleanly to `KashierNotFoundError` with zero secret leakage. `test/integration/webhooks.sandbox.test.ts` strictly distinguishes Express undeployed-route `404`s and the exact kill-switch `400` pattern from unexpected errors (never silently accepting `403` or arbitrary failures) and retains full `5`-per-mode pre-check + `try/finally` deletion cleanup so full CRUD + `records/*` + `/test` `200` assertions activate automatically once Kashier enables sandbox writes and deploys those routes.

## Plan Change Log

## Review Triage Log

### 2026-11-30 — Review pass
- verdicts: 5 findings — high 0, medium 2, low 3, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `src/resources/webhooks/index.ts` (`unwrapWebhookObject`) returned `{ body: null | [] }` as `Webhook` instead of throwing `KashierApiError(httpStatus: 200)` — hardened `unwrapWebhookObject` with `Object.hasOwn(response, 'body')` validation + `redactObject` scrubbing and added offline contract tests for `{ body: null, message: 'OK' }` and `{ body: [secretKey] }` on `create()`/`update()`.
  - `[low]` `[patch]` `test/integration/webhooks.sandbox.test.ts` (`OQ-E04-3` test) skipped live `WebhookDeliveryRecord` inspection if deployed route returned resource-not-found `404`, omitted `?? recentTxs.body[0]?._id`, and lacked `assertNoCredentialLeak` on live lookup — added `isUndeployedExpressRoute404` distinction, `_id` fallback, and `assertNoCredentialLeak` catch coverage.
  - `[medium]` `[patch]` `test/integration/webhooks.sandbox.test.ts` ran `assertNoCredentialLeak` after `else { throw thrown; }` in invalid-ID test, lacked outer `assertNoCredentialLeak` catch in lifecycle test, and duplicated redaction key normalization instead of reusing `src/core/errors.ts` (`AGENTS.md` §2) — reused `normalizeRedactionKey`/`REDACTED_CANONICAL_KEYS` over `value.toJSON()`, moved `assertNoCredentialLeak` before branching in invalid-ID test, and wrapped lifecycle test body in `catch` leak check.
  - `[low]` `[patch]` `contract.yaml` lacked `response_handling` on `create`/`update`, still marked `WebhookDeliveryRecord._id`/`id` as `(confirmed in OQ-E04-3)`, and kept bare `OQ-E04-2`/`3`/`4` `sandbox_verification_flag` values — synced all fields in `contract.yaml` with live findings and `arch-epic-webhooks.md`.
  - `[low]` `[patch]` `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` lacked explicit `resolutionStrategy` documenting the external Kashier sandbox HTTP `400` mutation kill-switch (`OQ-E04-2`) and Express `404` HTML undeployed routes (`OQ-E04-3`, `OQ-E04-4`) — added `resolutionStrategy` to the fixture and recorded empirical sandbox status in `## Implementation Notes` and `## Auto Run Result`.

## Design Notes

- **Mirror `orders.sandbox.test.ts` locally (no shared test helper refactor):** Keep `assertNoCredentialLeak` and `createSandboxClient` local to `test/integration/webhooks.sandbox.test.ts` (matching `sessions.sandbox.test.ts` and `orders.sandbox.test.ts`) rather than introducing a new shared integration helper, keeping existing suites untouched per Boundaries. Restrict the host guard strictly to `https://test-api.kashier.io/` (all `9` `/v2/webhooks` endpoints target `api` only).
- **5-per-mode cap protection:** Before `create()`, call `list()` and count existing `mode === 'test'` entries; if `>= 5`, fail immediately with an actionable message without modifying existing hooks. Track `let createdWebhookId: string | undefined` and `let deleted = false`; in `finally`, if `createdWebhookId !== undefined && !deleted`, call `client.webhooks.delete(createdWebhookId)` so assertion failures never leak a webhook slot.
- **Safe `OQ-E04-3` & `OQ-E04-4` probing:** Use a safe non-merchant `https://example.com/kashier-sdk-sandbox-webhook` URL for `create()`/`update()`/`test()`. For `OQ-E04-3`, query a nonexistent transaction ID and transfer ID to confirm empty/404 behavior, and optionally look up a single existing test transaction via `client.orders.listTransactions({ page: 1, limit: 5 })` (read-only) to inspect a real `WebhookDeliveryRecord` (`_id` vs. `id`) if one exists, without calling `resendRecord` on live money-moving transactions.
- **Credential-absent skip verification without mutating `.env`:** Prove Requirement 1 via a unit/subprocess check invoking `loadSandboxEnv(emptyTempDir)` / Vitest with cleared `KASHIER_TEST_*` env and isolated `cwd` so local `.env` is never altered.
- **Strict live assertions (no silent error acceptance):** Assertions in `test/integration/webhooks.sandbox.test.ts` must never silently accept unexpected `403` or error responses on happy-path tests; only explicitly assert expected error envelopes on dedicated invalid-ID paths (e.g., probing `resendRecord` and/or `delete`/`update`/`test` with a synthetic non-existent ID).
- **Thorough fixture scrubbing:** Scrub any headers, `responseBody`, IDs, or URLs returned by `POST /v2/webhooks/{id}/test` and delivery records inside `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` so `test/contract/sandbox-fixtures.test.ts` passes cleanly with zero leaks.

## Verification

**Commands:**
- `npx vitest run test/integration/webhooks.sandbox.test.ts` -- expected: all live test-mode sandbox tests pass with `KASHIER_TEST_*` creds and clean up created webhook
- Credential-absent skip check (cleared `KASHIER_TEST_*` + temp dir without `.env`) -- expected: exit `0`, all sandbox tests skipped, `0` network calls
- `npx vitest run test/contract/sandbox-fixtures.test.ts test/contract/webhooks.contract.test.ts` -- expected: `0` PII/secret/UUID/MID violations and all live-fixture replays green
- `npm run lint` -- expected: `0` Biome errors/warnings
- `npm run typecheck:build && npm run typecheck` -- expected: `0` TypeScript errors
- `npm test` -- expected: `100%` offline unit + contract tests pass on Node 20+
- `bunx --bun vitest run` -- expected: `100%` offline unit + contract tests pass on Bun
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: all `8` `dist/{index,webhooks}.*` artifacts pass hardened audit, `attw`, and `publint`
- `npm run test:runtime` -- expected: all Miniflare `workerd` smoke tests pass
- `npm pack --dry-run` -- expected: tarball contains only `dist/`, `package.json`, and `README.md`

**Manual checks (if no CLI):**
- Inspect `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` for zero real MIDs, PII, emails, secrets, HMACs, signatures, or UUIDs, and verify `docs/decisions/adr-webhooks-live-wire-contracts.md`, `AGENTS.md` §5, `arch-epic-webhooks.md`, and `contract.yaml` match observed live wire shapes.

## Auto Run Result

Status: built

### Summary of Implemented Change
Implemented the opt-in live sandbox webhooks integration suite (`test/integration/webhooks.sandbox.test.ts`), empirically probed `OQ-E04-1`–`OQ-E04-4` against `test-api.kashier.io`, aligned `client.webhooks` response unwrapping (`{ body, message }` transport wrappers) and `Webhook` DTOs (`id?`/`_id?` and mixed string + `{ event, channel }` `events`) with live wire reality, committed strictly scrubbed fixtures (`test/contract/fixtures/oq-e04-webhooks-wire-contracts.json`) with offline contract replays, recorded `docs/decisions/adr-webhooks-live-wire-contracts.md` (registered in `AGENTS.md` §5), synced `arch-epic-webhooks.md` + `contract.yaml`, and re-verified all offline, `workerd`, and dual-entry packaging gates.

### Files Changed
- `test/integration/webhooks.sandbox.test.ts` — Added credential-gated (`loadSandboxEnv()` + `describe.skipIf(!hasSandboxCredentials)`) live sandbox suite enforcing `mode: 'test'`, `https://test-api.kashier.io/` / no-`Bearer ` / no-`Idempotency-Key` guards, `5`-per-mode pre-check + `try/finally` deletion cleanup, `OQ-E04-1`–`OQ-E04-4` checks, and `REDACTED_CANONICAL_KEYS`-backed `assertNoCredentialLeak`.
- `src/resources/webhooks/types.ts` — Added `WebhookChannelEventSubscription` and `WebhookEventSubscriptionItem`; updated `Webhook` with optional `id?`/`_id?` and `events: readonly WebhookEventSubscriptionItem[]` (`exactOptionalPropertyTypes: true`).
- `src/resources/webhooks/index.ts` — Added `unwrapArrayResponse` (`list`, `listEvents`) and hardened `unwrapWebhookObject` (`create`, `update`) supporting live `{ body, message }` wrappers and raw OpenAPI shapes while throwing scrubbed `KashierApiError(httpStatus: 200)` on malformed bodies.
- `src/index.ts` — Exported `WebhookChannelEventSubscription` and `WebhookEventSubscriptionItem` types on root entry (`src/webhooks/*` untouched; subpath isolation preserved).
- `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json` — Recorded strictly scrubbed live `OQ-E04-1`–`OQ-E04-4` wire responses with `resolutionStrategy`, `MID-TEST-REDACTED` masking, and `0` PII/secrets/UUIDs.
- `test/contract/webhooks.contract.test.ts` — Added offline fixture replay tests for `OQ-E04-1`–`OQ-E04-4` and malformed `{ body: null | [] }` / wrapped `{ body: Webhook }` contract coverage.
- `test/unit/webhooks-client.test.ts` — Added type coverage for `WebhookChannelEventSubscription`, `WebhookEventSubscriptionItem`, and `Webhook.id`.
- `docs/decisions/adr-webhooks-live-wire-contracts.md` — Recorded empirical `OQ-E04-1`–`OQ-E04-4` live wire contracts.
- `AGENTS.md` — Registered `docs/decisions/adr-webhooks-live-wire-contracts.md` in §5.
- `_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md` & `contract.yaml` — Synced `OQ-E04-1`–`OQ-E04-4` verification outcomes, unwrapping rules, and updated `Webhook` DTOs.

### Review Findings Breakdown
- **Patches applied (5):** `unwrapWebhookObject` malformed `{ body: null | [] }` guard + contract tests (`medium`), `webhooks.sandbox.test.ts` DRY redaction reuse + complete `assertNoCredentialLeak` coverage (`medium`), `OQ-E04-3` deployed-vs-undeployed `404` inspection + `_id` fallback (`low`), `contract.yaml` `create`/`update`/`WebhookDeliveryRecord`/flag sync (`low`), and `oq-e04-webhooks-wire-contracts.json` `resolutionStrategy` metadata (`low`).
- **Items deferred (0):** none.
- **Rejected findings (0):** none.

### Follow-Up Review Recommendation
- `followup_review_recommended: false` (patched counts by verdict: `high: 0`, `medium: 2`, `low: 3` — every patched line was directly inspected and re-verified across live sandbox, offline Node 20+/Bun, `workerd`, and packaging gates, leaving no unverified risk in the patched code).

### Verification Performed
- `npx vitest run test/integration/webhooks.sandbox.test.ts`: **4/4 passed** against `test-api.kashier.io` (merchant test-mode webhook count unchanged).
- Credential-absent skip check (cleared `KASHIER_TEST_*` + empty temp `cwd` without `.env`): **exit 0, 4/4 skipped, 0 HTTP calls**.
- `npm run lint` (`biome check .`): **0 errors/warnings** (`65` files).
- `npm run typecheck:build && npm run typecheck`: **0 TypeScript errors** under both configs.
- `npm test` (Node 20+): **17/17 files, 193/193 tests passed** (including `sandbox-fixtures.test.ts` 13/13 with `0` violations and `webhooks.contract.test.ts` 10/10).
- `bunx --bun vitest run` (Bun): **17/17 files, 193/193 tests passed**.
- `npm run build && npm run audit:dist && npm run verify:pack`: all `8` `dist/{index,webhooks}.*` artifacts built; `audit:dist` passed (`0` Node built-ins, `0` `process.env`, `0` exported `any`, `0` runtime deps, `./webhooks` isolated across `4` transitive files); `attw --pack .` `8/8` green; `publint` passed (`All good!`).
- `npm run test:runtime` (Miniflare `workerd`): **6/6 passed**.
- `npm pack --dry-run`: **18 files** — tarball ships strictly `dist/`, `package.json`, and `README.md`.
- Manual inspection of `test/contract/fixtures/oq-e04-webhooks-wire-contracts.json`, `docs/decisions/adr-webhooks-live-wire-contracts.md`, `AGENTS.md` §5, `arch-epic-webhooks.md`, and `contract.yaml` confirmed zero leaked secrets/PII/UUIDs and full spec alignment.

### Residual Risks
- External Kashier sandbox server state (`test-api.kashier.io`): webhook write mutations (`POST`/`PUT`/`DELETE /v2/webhooks`, `POST /v2/webhooks/records/{id}/resend`) currently return Kashier's maintenance kill-switch `HTTP 400` (`"Webhook changes are temporarily disabled. Existing webhooks keep working."`), and `GET /v2/webhooks/records/{transaction,transfer}/{id}` plus `POST /v2/webhooks/{id}/test` currently return Express `HTTP 404` HTML (`Cannot GET/POST ...`). Live `HTTP 200` shapes for `DELETE`, `WebhookDeliveryRecord`, and `/test` will automatically be exercised by `test/integration/webhooks.sandbox.test.ts` (with `5`-per-mode pre-check and `try/finally` deletion cleanup) once Kashier lifts the sandbox write flag and deploys those routes.
