---
title: 'Client-bound webhook verification, /v2/webhooks management resource, and cross-runtime gates'
type: feature
ticket: '2'
created: '2026-11-30'
status: built
baseline_revision: '2a6a1e5ad6bfc1acb6ecb73adf73d315a25d8d9b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - 'quick'
review_loop_iteration: 0
followup_review_recommended: false
context:
  - 'AGENTS.md'
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml'
warnings:
  - 'oversized'
deferred: []
---

<intent-contract>

## Intent

**Problem:** `Kashier` lacks the privately constructed `client.webhooks` resource for tenant-bound webhook verification/finality parity and all `9` `/v2/webhooks` management routes, leaving root type exports (`13` management types) and cross-runtime `client.webhooks` verification incomplete.

**Approach:** Implement modular, acyclic `src/resources/webhooks/` (`types.ts`, `validation.ts`, `index.ts`), attach frozen `client.webhooks` privately on `Kashier`, re-export all `13` management types from `src/index.ts`, and verify offline (Node 20+ & Bun), packaging (`audit:dist`, `attw`, `publint`, `npm pack`), and Miniflare `workerd` gates.

## Boundaries & Constraints

**Always:**
- Construct `client.webhooks` privately inside `Kashier` via `createWebhooksResource(this.#http, this.#credentials)`, freeze via `Object.freeze<WebhooksResource>`, and never export `createWebhooksResource`, `HttpClient`, `MerchantCredentials`, or `default` from `src/index.ts`.
- Route all `9` `/v2/webhooks` calls to `host: 'api'` with `auth: 'secretKey'` (raw `secretKey`, no `Bearer ` prefix), passing trailing `RequestOptions`; keep `5` mutations (`create`, `update`, `delete`, `resendRecord`, `test`) strictly at `0` default retries with zero `Idempotency-Key` headers and `4` `GET` reads on safe `GET` retries.
- Reuse `isPlainRecord`, `redactObject`, `KashierApiError`, `KashierConfigError` from `src/core/errors.ts` and standalone verifiers/finality helpers from `src/webhooks/index.ts`; declare every optional public property with `| undefined` (`exactOptionalPropertyTypes: true`, `0` exported `any`).
- Preserve zero runtime dependencies, zero `node:*`/bare built-ins, zero `process.env`, and `100%` `dist/webhooks.{mjs,cjs}` transitive isolation from `HttpClient` and `/v2/webhooks` REST code.

**Never:**
- Alter Story `4.1`'s standalone `kashier-sdk/webhooks` public API (`15` values, `20` types) or import `src/resources/*`/`src/core/http.ts` from `src/webhooks/*`.
- Modify `HttpClient` retry policy, `KashierError` hierarchy, `client.sessions`, or `client.orders`.
- Implement Story `4.3`'s opt-in live sandbox suite (`test/integration/webhooks.sandbox.test.ts`) or empirical `OQ-E04-1`–`OQ-E04-4` probing, Payout REST APIs (`v1.1`), or framework route middleware.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Isolated client-bound parity | Concurrent `Kashier` instances (one with `paymentApiKey` only, one with `paymentApiKey` + `transferApiKey`) calling all `8` bound verification/finality methods | Frozen `client.webhooks` (`17` keys); identical results to standalone `src/webhooks` using each instance's isolated credentials | Client without `transferApiKey`: `verifyPayout` & payout `verify` resolve `false`; `parsePayout` & payout `verifyAndParse` throw `KashierConfigError` with zero secret echo |
| CRUD & events catalog | `list`, `create` (omitted `mode` defaults to `client.mode`, custom `headers` with `undefined` stripped), `listEvents`, `update` (encoded `webhookId`, partial fields only), `delete` (encoded `webhookId`) | `GET/POST/PUT/DELETE` on `api` with raw `secretKey`; `WebhookSubscriptionEvent` autocompletes `10` literals and accepts forward strings; `list`/`listEvents` return raw arrays | Malformed non-array `200` on `list`/`listEvents` throws `KashierApiError(httpStatus: 200)` with secret-scrubbed `rawBody` |
| Delivery logs, `429` resend, & test | `listTransactionRecords`, `listTransferRecords`, `resendRecord` (`200` and `429` with/without `Retry-After`), `test` (omitted `params`, all-`undefined` `params`, ad-hoc `url`/`headers`/`event`) | Logs preserve `{ success, body }` per `AD-5`; `test` emits `{}` when omitted/all-`undefined` or defined overrides only | `429` on `resendRecord` throws `KashierRateLimitError` (`retryAfterMs` when present) after `1` attempt |
| Pre-flight validation | `http://`/malformed URL (`create`/`update`/`test`), blank or `.`/`..` path IDs, blank `name`, empty/blank `events`, invalid `mode`, non-boolean `isActive`, non-string `headers` value, empty/non-object `update` params | Rejects before invoking `fetch` (`0` HTTP calls) | Throws `KashierConfigError` with zero secret echo |
| Retries, headers, & error envelopes | Fault-injected `503`/`429` then `200` on all `5` mutations (default vs. `options.maxRetries: 1`) and `4` `GET` reads; caller `options.headers.Authorization` spoof; all `8` Kashier error envelopes; telemetry hooks | All `5` mutations stop after `1` attempt by default (retry only when `options.maxRetries > 0`), never emit `Idempotency-Key`; `GET` reads retry; SDK `Authorization` preserved | All `8` error shapes normalize to typed `KashierApiError` subclasses; secrets (`secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `api-key`, `x-kashier-signature`) redacted in errors and telemetry |

</intent-contract>

## Code Map

- `src/core/errors.ts` -- Reuse `isPlainRecord`, `redactObject`, `KashierApiError`, `KashierConfigError`; read-only.
- `src/core/http.ts` & `src/core/types.ts` -- Reuse `HttpClient`, `KashierMode`, `MerchantCredentials`, `RequestOptions`; read-only.
- `src/webhooks/index.ts` & `src/webhooks/types.ts` -- Reuse all `8` standalone verification/finality functions and webhook types; read-only (never import `src/resources/*` here).
- `src/resources/orders/index.ts` & `src/resources/orders/validation.ts` -- Reference conventions for private factory encapsulation, secret list for `redactObject`, malformed-200 `KashierApiError`, and `requirePathId`; read-only.
- `src/resources/webhooks/types.ts` -- Create `13` management DTOs/interfaces (`Webhook`, `WebhookEventCatalogEntry`, `WebhookDeliveryStatus`, `WebhookDeliveryAttemptResponse`, `WebhookDeliveryRecord`, `WebhookDeliveryRecordsResponse`, `CreateWebhookParams`, `UpdateWebhookParams`, `DeleteWebhookResponse`, `ResendWebhookRecordResponse`, `TestWebhookParams`, `TestWebhookResponse`, `WebhooksResource`) with JSDoc warnings (`5`-per-mode cap, exact-match events).
- `src/resources/webhooks/validation.ts` -- Create pre-flight validators (`requirePathId`, strict `https:` URL guard, `events`, `headers` stripping `undefined`, `mode`, `isActive`) and request-body serializers for `create`, `update`, and `test`.
- `src/resources/webhooks/index.ts` -- Create internal `createWebhooksResource(http, credentials)` wiring `9` `/v2/webhooks` HTTP methods + `8` bound verification/finality methods into `Object.freeze<WebhooksResource>`, plus type-only barrel re-exports.
- `src/client.ts` -- Attach `readonly webhooks: WebhooksResource` (L27, L74) via `createWebhooksResource(this.#http, this.#credentials)`.
- `src/index.ts` -- Re-export `13` management types from `./resources/webhooks` (zero new runtime values; root stays `44` values, `32` total added `E04` types).
- `scripts/audit-dist.mjs` -- Already enforces `8` entry files, `0` Node built-ins/`process.env`/`any`, and `dist/webhooks.*` isolation (including `/v2/webhooks`); read-only.
- `test/unit/client.test.ts` -- Update `Object.keys(client)` / `Object.getOwnPropertyNames(client)` (L116–129) to `6` keys (adding `'webhooks'`), assert `Object.isFrozen(client.webhooks)` with `17` keys, non-leakage in `inspect(client.webhooks)`, and `'createWebhooksResource' in sdk === false`.
- `test/unit/webhooks-client.test.ts` -- Create unit tests for tenant-bound verification/finality parity, concurrent isolation, missing `transferApiKey`, and pre-flight validation.
- `test/contract/webhooks.contract.test.ts` -- Create offline contract tests for all `9` `/v2/webhooks` endpoints, fault-injected `0`-retry mutations, safe `GET` retries, `429` handling, protected `Authorization`, all `8` error envelopes, and secret redaction.
- `test/runtime/workerd.test.ts` -- Extend `/smoke-webhooks` (or add `/smoke-webhooks-client`) to verify `client.webhooks` management calls + bound verification inside Miniflare `workerd` from compiled `dist/index.mjs` alongside `dist/webhooks.mjs`.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/webhooks/types.ts` -- Define all `13` management DTOs/interfaces (`WebhookDeliveryStatus = 'delivered' | 'failed' | 'pending' | (string & {})`, explicit `| undefined` on all optionals, JSDoc warnings on `5`-per-mode cap & exact-match events) and `WebhooksResource` (`17` methods) -- Establishes strict public resource contract per `contract.yaml`.
- [x] `src/resources/webhooks/validation.ts` -- Implement pre-flight validators (`requirePathId`, strict `https:` URL check, `events`, `headers` with `undefined` stripping, `mode`, `isActive`) and `serializeCreateWebhookBody`, `serializeUpdateWebhookBody`, `serializeTestWebhookBody` -- Prevents malformed inputs before HTTP calls (`KashierConfigError`).
- [x] `src/resources/webhooks/index.ts` -- Implement internal `createWebhooksResource(http, credentials)` combining `9` `/v2/webhooks` routes (`api`, raw `secretKey`, malformed-200 array checks on `list`/`listEvents`, `{ success, body }` preservation on record logs, `{}` fallback on `test`) and `8` bound verification/finality methods (`parsePayout`/`verifyPayout` handling missing `transferApiKey`), returning `Object.freeze<WebhooksResource>` -- Delivers `R1`, `R2`, `R3`.
- [x] `src/client.ts` & `src/index.ts` -- Privately attach `readonly webhooks: WebhooksResource` on `Kashier` and re-export all `13` management types from `src/index.ts` (keeping `44` root runtime exports and zero internal leaks) -- Completes Epic 4 public API surface.
- [x] `test/unit/client.test.ts` & `test/unit/webhooks-client.test.ts` -- Update client key/freeze/manifest assertions (`6` client keys, `17` frozen `client.webhooks` methods, `44` root values, zero `createWebhooksResource`) and add client-bound parity, tenant isolation, missing `transferApiKey`, and pre-flight validation tests -- Verifies `R1`, `R2`, `R3` pre-flight & `R5` manifests.
- [x] `test/contract/webhooks.contract.test.ts` -- Add offline contract tests covering all `9` `/v2/webhooks` endpoints, URL encoding, default `client.mode`, malformed-200 array errors, `429` `KashierRateLimitError`, fault-injected `503`/`429`→`200` `0`-retry enforcement on all `5` mutations, safe `GET` retries, protected `Authorization`, all `8` error envelopes, and secret redaction across errors/telemetry -- Verifies `R3` and high-risk mutation safety.
- [x] `test/runtime/workerd.test.ts` -- Add `client.webhooks` management + bound verification smoke route against compiled `dist/index.mjs` alongside existing `dist/webhooks.mjs` smoke checks -- Verifies `R5` Cloudflare Workers parity.

**Acceptance Criteria:**
- Given two concurrent isolated `Kashier` instances (with and without `transferApiKey`), when offline Vitest suites run on both **Node 20+** and **Bun**, then `100%` pass identically, confirming `6` client keys (`['crypto', 'merchantId', 'mode', 'orders', 'sessions', 'webhooks']`), frozen `client.webhooks` (`17` methods), `44` root runtime exports, `15` `./webhooks` subpath exports, all `32` added root types, and zero internal leaks (`createWebhooksResource`, `HttpClient`, `MerchantCredentials`, `default`).
- Given fault-injection tests returning `503` or `429` then `200` on each of the `5` mutating methods (`create`, `update`, `delete`, `resendRecord`, `test`), when called without `options.maxRetries`, then each stops after exactly `1` HTTP attempt without emitting `Idempotency-Key`, while `4` `GET` reads retry safely and `429` on `resendRecord` surfaces `KashierRateLimitError` (`retryAfterMs` when present).
- Given the compiled dual ESM/CJS package after wiring `client.webhooks` onto `Kashier`, when `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm pack --dry-run`, and `npm run test:runtime` run, then all exit `0`, `dist/webhooks.{mjs,cjs}` and transitive chunks remain `100%` isolated from `HttpClient` and `/v2/webhooks`, `0` exported `any`, `0` runtime dependencies, tarball contains only `dist/`, `package.json`, and `README.md`, and Miniflare `workerd` passes for both `dist/webhooks.mjs` and `dist/index.mjs` `client.webhooks`.

## Implementation Notes

- Kept `src/resources/webhooks/validation.ts` self-contained (zero cross-resource imports from `orders/validation.ts`) with strict `https://` URL validation, path-traversal guards (`.`/`..`), prototype-key rejection on custom `headers`, and `undefined`-entry stripping while allowing explicit `{}` header clearing on `update()`.
- `list()` and `listEvents()` guard against malformed non-array HTTP `200` bodies by throwing `KashierApiError(httpStatus: 200)` with `redactObject(response, secrets)`.
- Mounted `/smoke-webhooks-client` in `test/runtime/workerd.test.ts` to exercise all `9` `/v2/webhooks` routes and tenant-bound verification (both with and without `transferApiKey`) inside Miniflare `workerd` from compiled `dist/index.mjs`, keeping `dist/webhooks.mjs` isolated across `4` transitive files.

## Plan Change Log

## Review Triage Log

### 2026-11-30 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: (none)

## Design Notes

- **Local validation module (keep separate from `orders/validation.ts`):** `src/resources/webhooks/validation.ts` defines its own small `requirePathId` / `requireTrimmedString` helpers (~15 lines) rather than importing from `src/resources/orders/validation.ts`, preserving strict sibling resource isolation (no cross-resource imports) per `AGENTS.md` §1.
- **Custom `headers` serialization:** When `params.headers` is provided, validate `isPlainRecord(params.headers)`, iterate `Object.entries(params.headers)`, skip `value === undefined`, reject blank/prototype keys or non-string defined values with `KashierConfigError`, and emit the cleaned `Record<string, string>` (so `{ headers: {} }` on `update` cleanly clears headers while `{ 'X-A': '1', 'X-B': undefined }` strips `X-B`).
- **Bound `transferApiKey` handling:** `verifyPayout` returns `Promise.resolve(false)` when `credentials.transferApiKey === undefined`; `parsePayout` throws `KashierConfigError` without echoing any secret; `verify` and `verifyAndParse` pass `{ paymentApiKey: credentials.paymentApiKey, transferApiKey: credentials.transferApiKey }` directly to `verifyWebhook` / `parseWebhook`.

## Verification

**Commands:**
- `npm run lint` -- expected: 0 Biome errors/warnings
- `npm run typecheck:build && npm run typecheck` -- expected: 0 TypeScript errors under both configs
- `npm test` -- expected: 100% offline unit + contract pass on Node 20+
- `bunx --bun vitest run` -- expected: 100% offline unit + contract pass on Bun
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: all 8 `dist/{index,webhooks}.*` files built, hardened audit passes with webhooks isolation intact, 0 `attw`/`publint` errors
- `npm run test:runtime` -- expected: all Miniflare `workerd` smoke tests pass (both `dist/webhooks.mjs` and `dist/index.mjs` `client.webhooks`)
- `npm pack --dry-run` -- expected: tarball ships strictly `dist/`, `package.json`, and `README.md`

**Manual checks (if no CLI):**
- Inspect compiled `dist/index.d.{mts,cts}` and `dist/webhooks.{mjs,cjs,d.mts,d.cts}` after wiring `client.webhooks` to confirm zero `any`, zero `HttpClient`/`MerchantCredentials`/`createWebhooksResource` leaks, and intact subpath isolation.

## Auto Run Result

Status: built

### Summary of Implemented Change
Implemented the privately constructed, frozen `client.webhooks` resource (`src/resources/webhooks/{types,validation,index}.ts`) combining all `9` `/v2/webhooks` management routes with `8` tenant-bound verification and payout finality helpers, attached it to `Kashier` (`src/client.ts`), re-exported all `13` management types from root `src/index.ts`, and verified the full surface across Node 20+, Bun, dual ESM/CJS packaging audits, and Miniflare `workerd`.

### Files Changed
- `src/resources/webhooks/types.ts` — Defined all `13` `/v2/webhooks` management DTOs/interfaces and `WebhooksResource` (`17` methods) with explicit `| undefined` optionals and operational JSDoc warnings (`5`-per-mode cap, exact-match events).
- `src/resources/webhooks/validation.ts` — Added sibling-isolated pre-flight validators (`requirePathId`, strict `https:` URL guard, `events`, `mode`, `isActive`, `headers` with `undefined` stripping and prototype-key rejection) and body serializers for `create`, `update`, and `test`.
- `src/resources/webhooks/index.ts` — Implemented internal `createWebhooksResource(http, credentials)` returning frozen `WebhooksResource` wiring `9` `api`/`secretKey` routes (with malformed-200 array guards and `{ success, body }` preservation) and `8` bound verification/finality methods (missing `transferApiKey` handling).
- `src/client.ts` — Attached `readonly webhooks: WebhooksResource` privately via `createWebhooksResource(this.#http, this.#credentials)`.
- `src/index.ts` — Re-exported all `13` management types from `./resources/webhooks` (keeping `44` root runtime exports and zero internal leaks).
- `test/unit/client.test.ts` — Updated client key assertions to `6` keys, verified frozen `client.webhooks` (`17` methods), secret non-leakage in `inspect(client.webhooks)`, and absence of `createWebhooksResource`/`HttpClient`/`MerchantCredentials`/`default`.
- `test/unit/webhooks-client.test.ts` — Added unit tests for concurrent isolated tenant parity, missing `transferApiKey` handling, full pre-flight validation (`0` HTTP calls, zero secret echo), and root management type exports.
- `test/contract/webhooks.contract.test.ts` — Added offline contract tests covering all `9` `/v2/webhooks` endpoints, URL encoding, default `client.mode`, malformed-200 scrubbing, `429` `KashierRateLimitError`, fault-injected `503`/`429` `0`-retry enforcement on all `5` mutations, safe `GET` retries, protected `Authorization`, all `8` error envelopes, and secret redaction across errors and telemetry.
- `test/runtime/workerd.test.ts` — Added `/smoke-webhooks-client` testing all `9` `client.webhooks` management routes and bound verification inside Miniflare `workerd` from compiled `dist/index.mjs`.

### Review Findings Breakdown
- **Patches applied (0):** none
- **Items deferred (0):** none
- **Rejected findings (0):** none

### Follow-Up Review Recommendation
- `followup_review_recommended: false` (patched counts by verdict: `high: 0`, `medium: 0`, `low: 0`).

### Verification Performed
- `npm run lint` (`biome check .`): passed (`63` files checked, `0` errors/warnings).
- `npm run typecheck:build && npm run typecheck`: passed (`0` errors under both `tsconfig.build.json` and `tsconfig.json`).
- `npm test` (Node 20+): `17/17` test files, `189/189` tests passed.
- `bunx --bun vitest run` (Bun): `17/17` test files, `189/189` tests passed.
- `npm run build && npm run audit:dist && npm run verify:pack`: all `8` `dist/{index,webhooks}.*` entry files built; `audit:dist` passed (`0` Node built-ins, `0` `process.env`, `0` exported `any`, `0` runtime deps, `webhooks` isolated across `4` transitive files); `attw --pack .` `8/8` green; `publint` passed (`All good!`).
- `npm run test:runtime` (Miniflare `workerd`): `6/6` tests passed (both `dist/webhooks.mjs` and `dist/index.mjs` `client.webhooks`).
- `npm pack --dry-run`: tarball ships strictly `dist/`, `package.json`, and `README.md` (`18` files).
- Manual inspection of `dist/index.d.{mts,cts}` and `dist/webhooks.{mjs,cjs,d.mts,d.cts}`: confirmed `readonly webhooks: WebhooksResource`, `0` `any`, `0` `HttpClient`/`MerchantCredentials`/`createWebhooksResource` leaks, and intact `15`-value / `20`-type subpath isolation.

### Residual Risks
- Live Kashier sandbox wire shapes for `/v2/webhooks` (`OQ-E04-1`–`OQ-E04-4`: raw-array vs. wrapper on `list`/`listEvents`, `DELETE` response body, delivery record `_id`/`id` field, and `/test` payload behavior) remain intentionally deferred to Story `4.3` (`test/integration/webhooks.sandbox.test.ts`).
