---
title: 'Shared core validation consolidation and reusable Customers resource'
type: feature
ticket: 1
created: '2026-12-01'
status: built
baseline_revision: '644544f69c09bb0a095b71616594463ee13da860'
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
  - 'AGENTS.md'
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Pre-flight validation primitives (`requireTrimmedString`, `hasControlChars`, path-segment guards, HTTP/HTTPS URL checks, integer/number/boolean/sort/currency/ISO-date checks) are duplicated across `src/core/auth.ts` and five `E02`–`E05` resource validators (`E05` `F-06`), and the SDK lacks a reusable `C-...` Customer profile resource (`client.customers`, `R2`) required for Epic 06 invoicing workflows.

**Approach:** Extract one internal `src/core/validation.ts` module consumed by `auth.ts`, existing `E02`–`E05` validators, and the new modular `src/resources/customers/` directory (`types.ts`, `validation.ts`, `index.ts`), then attach a privately constructed, frozen `client.customers` resource covering all `9` `/v2/customers*` routes on `api` with raw `secretKey` auth, strict path/input guards, and `0`-retry mutation safety.

## Boundaries & Constraints

**Always:**
- Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/`, compiling under `tsconfig.build.json` (`types: []`, `exactOptionalPropertyTypes: true`).
- Explicit `| undefined` on all optional public/internal interface properties and `0` exported `any`.
- `client.customers` constructed privately in `Kashier` from `#http`, frozen via `Object.freeze`, typed strictly as `CustomersResource`, using `host: 'api'` and `auth: 'secretKey'` (raw `Authorization: <secretKey>`, no `Bearer `, protected from caller header override).
- All `POST`/`PUT`/`DELETE` customer operations default strictly to `0` retries (retrying only when caller sets `options.maxRetries > 0`) and never emit fabricated `Idempotency-Key` headers; `GET` operations inherit safe `GET` retries.
- `KashierConfigError` messages never echo raw secrets, tokens, or PII; all `8` Kashier error envelopes normalize into `KashierError` subclasses with secrets redacted across messages, `toJSON()`, and telemetry hooks.
- Keep `src/resources/customers/` acyclic with zero sibling imports from other `src/resources/*` directories (`CustomerPaymentLinkRecord` self-contained in `customers/types.ts`) and every file `<= ~500` lines.

**Never:**
- Never export `src/core/validation.ts` primitives or `createCustomersResource` from `src/index.ts` or `src/webhooks/index.ts`.
- Never import `src/core/validation.ts` or `src/resources/customers/*` from `src/webhooks/*`; `kashier-sdk/webhooks` must remain `100%` isolated (`15` exports).
- Never implement Payment Links (`client.paymentLinks` — Story `6.2`), Reference helpers or `scripts/audit-dist.mjs`/`test/runtime/workerd.test.ts` E06 expansion (Story `6.3`), live sandbox probes/ADRs (Story `6.4`), or deferred `v1.3` XLSX bulk imports (`/v2/customers/import`, `/v2/customers/savecustomers`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| Core validation primitives | Valid trimmed strings, path IDs, `http`/`https` URLs, positive/non-negative ints & finite numbers, booleans, `1 \| -1`, `ChargeCurrency`, ISO 8601 dates & ordered ranges | Returns normalized/trimmed value or `void` | Throws `KashierConfigError` without echoing raw input values/secrets |
| Path traversal / control chars | `id` = `""`, `"   "`, `"."`, `".."`, `"../admin"`, `"id\u0000"`, lone surrogate | Fails pre-flight before `fetch` is called | Throws `KashierConfigError` |
| Customer CRUD (`create`/`list`/`get`/`update`/`delete`) | Valid params & `RequestOptions` (timeout, signal, custom headers attempting `Authorization` override) | Sends `POST/GET/PUT/DELETE` to `api` `/v2/customers*` with raw `Authorization: <secretKey>`; strips runtime `undefined` query/body keys; `update` normalizes nested `{ body: { body, message } }` if returned | `POST/PUT/DELETE` perform `0` retries and emit zero `Idempotency-Key`; `GET` retries safely; explicit `options.maxRetries > 0` retries mutations |
| Customer sub-resources & exports | `listPaymentLinks(id, { page, limit })`, `listAuditLogs(id, { page, limit })`, `export(filters)`, `exportBatch(params)` | Routes to `/v2/customers/{id}/payment-links`, `/v2/customers/audit-logs/{id}`, `/v2/customers/export-async` (`GET`), `/v2/customers/export-batch-async` (`POST`, `0` retries) | Invalid `{id}`, `page`/`limit < 1`, invalid `sortType`, inverted `startDate`/`endDate`, or empty `customerIds` entry throws `KashierConfigError` pre-flight |
| Invalid customer fields | Empty `name`, invalid `preferredCommunicationChannel` (`'whatsapp'`), malformed `customFields` (non-array or empty `name`/non-string `value`), invalid `labels` | Fails pre-flight before `fetch` is called | Throws `KashierConfigError` |
| Error envelopes & redaction | Simulated HTTP `400/401/403/404/409/422/429/500` across all `8` Kashier envelopes + network error with `secretKey` in body/headers | Normalizes to typed `KashierError` subclass; fires `onRequest`/`onError` telemetry hooks | `secretKey`, `Authorization`, and sensitive fields redacted in `message`, `toJSON()`, and telemetry |

</intent-contract>

## Code Map

- `src/core/validation.ts` -- NEW internal shared validation primitives (`AD-35`) importing only `./errors` and type-only `../types/common`.
- `src/core/auth.ts` -- Replace local `requireTrimmedString` (L152–161) and `timeoutMs`/`maxRetries` numeric guards with `src/core/validation.ts` while preserving exact `KashierConfigError` behavior.
- `src/resources/sessions/validation.ts` -- Replace duplicated `requireTrimmedString`, `requirePositiveInteger`, `hasControlChars`, `validateHttpUrl`, `serializeIsoDate`, `VALID_CHARGE_CURRENCIES`, boolean checks with `src/core/validation.ts`.
- `src/resources/orders/validation.ts` -- Replace duplicated `requireTrimmedString`, `requirePathId` (delegate to `requirePathSegment`), `requirePositiveInteger`, `serializeIsoDate`, `validateDateRange`, `sortType`, boolean checks with `src/core/validation.ts`.
- `src/resources/webhooks/validation.ts` -- Replace duplicated `requireTrimmedString`, `hasControlChars`, `requirePathId`, `requireHttpsUrl`, `requireBoolean` with `src/core/validation.ts`.
- `src/resources/tokens/validation.ts` & `src/resources/tokens/pay-validation.ts` -- Replace duplicated `requireNonEmptyString`/`validateCustomerReference`/`validateTokenPathSegment`, `requirePositiveInteger`, `hasControlChars`, `validateHttpUrl`, `VALID_CHARGE_CURRENCIES`, `sortType`, boolean checks with `src/core/validation.ts`.
- `src/resources/customers/types.ts` -- NEW `CUSTOMER_COMMUNICATION_CHANNELS`, `CustomerProfile`, `CustomerDetails`, `CustomerCustomField`, `CustomerTimelineEntry`, `CustomerListPage`, self-contained `CustomerPaymentLinkRecord`, `CustomerPaymentLinksPage`, param/response DTOs, `CustomersResource`.
- `src/resources/customers/validation.ts` -- NEW pre-flight validators & serializers reusing `src/core/validation.ts` and `isPlainRecord`/`KashierConfigError` from `src/core/errors.ts`.
- `src/resources/customers/index.ts` -- NEW internal `createCustomersResource(http)` returning `Object.freeze<CustomersResource>` over `9` `api`/`secretKey` routes + public barrel re-exports.
- `src/client.ts` -- Attach private-factory frozen `readonly customers: CustomersResource` (8 public keys: `crypto`, `customers`, `merchantId`, `mode`, `orders`, `sessions`, `tokens`, `webhooks`).
- `src/index.ts` -- Re-export `CUSTOMER_COMMUNICATION_CHANNELS` (51 root runtime exports) and Customers public types; never export `createCustomersResource` or `src/core/validation.ts`.
- `test/unit/client.test.ts` -- Update `Object.keys(client)`, `Object.keys(client.customers)`, `inspect(client.customers)` secret check, and root export manifest (51 exports, asserting `createCustomersResource` and `requireTrimmedString` are absent).
- `test/unit/core-validation.test.ts` -- NEW unit tests for every primitive in `src/core/validation.ts` (including error-hygiene no-echo checks).
- `test/unit/customers.test.ts` -- NEW unit & contract tests covering all `9` `client.customers` routes, `0`-retry mutations, `RequestOptions`, auth-header protection, pre-flight guards, all `8` error envelopes, and secret redaction.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/validation.ts` -- Implement all `14` internal validation primitives from `contract.yaml` (`requireTrimmedString`, `hasControlChars`, `requirePathSegment`, `requireHttpUrl`, `requireHttpsUrl`, `requirePositiveInteger`, `requireNonNegativeInteger`, `requirePositiveFiniteNumber`, `requireNonNegativeFiniteNumber`, `requireBoolean`, `requireSortType`, `requireChargeCurrency`, `serializeIsoDate`, `validateDateRange`) -- Consolidates `E05` `F-06` (`AD-35`) as single internal source of truth.
- [x] `src/core/auth.ts`, `src/resources/sessions/validation.ts`, `src/resources/orders/validation.ts`, `src/resources/webhooks/validation.ts`, `src/resources/tokens/validation.ts`, `src/resources/tokens/pay-validation.ts` -- Refactor duplicated local guards to import from `src/core/validation.ts` while preserving all existing error behavior and zero regressions -- Eliminates 6-way validator drift (`R4`).
- [x] `src/resources/customers/types.ts` -- Define `CUSTOMER_COMMUNICATION_CHANNELS`, all Customer DTOs, self-contained `CustomerPaymentLinkRecord` (zero sibling imports), param/response envelopes with explicit `| undefined`, and `CustomersResource` -- Establishes strict public contract (`AD-37`, `INV-6`).
- [x] `src/resources/customers/validation.ts` -- Implement pre-flight guards and query/body serializers for all `9` operations, stripping runtime `undefined` keys and validating `id`, `name`, `preferredCommunicationChannel`, `customFields`, `labels`, `sortType`, `page`/`limit`, `startDate`/`endDate`, and `customerIds` -- Prevents malformed requests and path traversal (`R2`).
- [x] `src/resources/customers/index.ts` -- Implement internal `createCustomersResource(http)` wiring all `9` `/v2/customers*` routes on `host: 'api'`, `auth: 'secretKey'`, normalizing nested `PUT` response envelopes, and freezing the facade; re-export public types and `CUSTOMER_COMMUNICATION_CHANNELS` -- Delivers `R2` (`AD-37`).
- [x] `src/client.ts` & `src/index.ts` -- Wire `readonly customers: CustomersResource` privately in `Kashier` and export `CUSTOMER_COMMUNICATION_CHANNELS` + Customers types from root without leaking internal factories or validation helpers -- Exposes `client.customers` while upholding `INV-1` and `AD-16`.
- [x] `test/unit/client.test.ts`, `test/unit/core-validation.test.ts`, `test/unit/customers.test.ts` -- Update client/export manifest tests and add comprehensive unit/contract tests for all I/O matrix cases, all `9` customer endpoints, all `8` error envelopes, redaction, and `kashier-sdk/webhooks` subpath isolation -- Verifies `R2` and `R4` on Node 20+ and Bun.

**Acceptance Criteria:**
- Given existing `E01`–`E05` unit and contract suites and the standalone `kashier-sdk/webhooks` subpath, when `src/core/validation.ts` is consumed by `auth.ts`, `E02`–`E05` validators, and `customers`, then all existing and new offline tests pass on Node 20+ and Bun with zero regressions, zero exported validation primitives or `createCustomersResource` on root or `./webhooks`, and zero imports from `src/core/validation.ts` or `src/resources/customers/*` inside `src/webhooks/*`.
- Given an instantiated `Kashier` client, when invoking `create`, `list`, `get`, `update`, `delete`, `listPaymentLinks`, `listAuditLogs`, `export`, and `exportBatch` on `client.customers`, then `Object.isFrozen(client.customers)` is `true`, every route targets `api` with raw un-prefixed `Authorization: <secretKey>` immune to caller header override, `POST`/`PUT`/`DELETE` default to `0` retries with zero `Idempotency-Key` (retrying only when `options.maxRetries > 0`), `GET` inherits safe retries, and `CUSTOMER_COMMUNICATION_CHANNELS` is exported from root `kashier-sdk`.
- Given invalid customer IDs (empty, `"."`, `".."`, `"../admin"`, control chars) or invalid body/query inputs (empty `name`, invalid channel, malformed `customFields`, invalid `sortType`, inverted date range), when calling any `client.customers` method, then it rejects pre-flight with `KashierConfigError` before issuing any network request and without echoing secrets or PII.
- Given simulated Kashier responses across all `8` error envelopes and network failures during `client.customers` calls, when running `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, and `bunx --bun vitest run`, then all errors normalize to typed `KashierError` subclasses with secrets redacted across messages, `toJSON()`, and telemetry hooks, and every gate passes cleanly with `0` `node:*` imports and `0` exported `any`.

## Implementation Notes

- Created `src/core/validation.ts` with all `14` internal validation primitives (`AD-35`). Added `{ allowSlashes: true }` option on `requirePathSegment` so existing `orders`, `tokens`, and `webhooks` tests covering percent-encoded slash IDs remain compatible while `customers` enforces strict slash-free path segments by default.
- Refactored `src/core/auth.ts`, `src/resources/sessions/validation.ts`, `src/resources/orders/validation.ts`, `src/resources/webhooks/validation.ts`, `src/resources/tokens/validation.ts`, and `src/resources/tokens/pay-validation.ts` to consume `src/core/validation.ts`.
- Created modular `src/resources/customers/{types,validation,index}.ts` (`<= 276` lines each, zero sibling imports), wired frozen `client.customers` in `src/client.ts`, and exported `CUSTOMER_COMMUNICATION_CHANNELS` + Customers types in `src/index.ts` (51 root runtime exports).
- Added `test/unit/core-validation.test.ts` (16 tests), `test/unit/customers.test.ts` (7 suites), and updated `test/unit/client.test.ts`. Verified `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test` (257 tests), `bunx --bun vitest run` (257 tests), `npm run build`, and `npm run audit:dist` (all green).

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: none

## Design Notes

- **Consolidation (`AD-35`):** `src/core/validation.ts` centralizes the `14` primitives listed in `contract.yaml` instead of keeping 6 local copies. `requirePathSegment` rejects empty/whitespace, `"."`, `".."`, any `/` or `\` separator (preventing `"../admin"` traversal in addition to standalone `"."`/`".."`), control chars (`<= 0x1f`, `0x7f`), and invalid Unicode surrogates via `encodeURIComponent`. Existing `orders` and `tokens` tests expecting `"."`/`".."` rejection remain satisfied and gain stricter control-char/slash protection without breaking valid IDs (note: check if any existing `orders`/`tokens`/`webhooks` test passes a slash in an ID — if so, preserve compatibility carefully during refactor!).
- **`PUT /v2/customers/{id}` response envelope:** OpenAPI shows `PUT /v2/customers/{id}` returning `{ body: { message, body: CustomerProfile }, message }`, while `contract.yaml` specifies `CustomerResponse = { body: CustomerProfile; message?: string }`. In `customers/index.ts`, if `response.body` is a plain object containing a nested plain-object `body` (and no `_id`/`customerId`), unwrap to `{ body: nested.body, message: nested.message ?? response.message }` so callers always receive `{ body: CustomerProfile, message? }` cleanly regardless of whether live Kashier returns single- or double-wrapped `body`.
- **`validateDateRange`:** Accept optional `startField = 'startDate'` and `endField = 'endDate'` so Story `6.2` can reuse it for `startDueDate`/`endDueDate` without duplicating range logic.

## Verification

**Commands:**
- `npm run lint` -- expected: `biome check .` exits `0` with zero diagnostics.
- `npm run typecheck:build && npm run typecheck` -- expected: both exit `0` under strict `exactOptionalPropertyTypes: true` and `types: []`.
- `npm test` -- expected: all unit and contract tests pass on Node 20+.
- `bunx --bun vitest run` -- expected: all unit and contract tests pass on Bun.
- `npm run build && npm run audit:dist` -- expected: dual ESM/CJS build succeeds and `dist/webhooks.{mjs,cjs}` remains 100% isolated with `0` exported `any` and `0` `node:*` imports.

## Auto Run Result

Status: built

### Summary

Consolidated `14` duplicated pre-flight validation primitives into internal `src/core/validation.ts` (`AD-35`, `E05` `F-06`), refactored `src/core/auth.ts` and all five `E02`–`E05` resource validators to consume it without leaking into root exports or `kashier-sdk/webhooks`, and implemented the modular, privately constructed, frozen `client.customers` resource (`AD-37`, `R2`) covering all `9` `/v2/customers*` operations on `api` with raw `secretKey` auth, strict path/input guards, and `0`-retry mutation safety.

### Files Changed

- `src/core/validation.ts` -- Internal shared validation primitives (`14` helpers) throwing `KashierConfigError` without echoing secrets or PII.
- `src/core/auth.ts` -- Refactored credential and numeric config validation to use `src/core/validation.ts`.
- `src/resources/sessions/validation.ts` -- Refactored duplicated string, integer, URL, currency, boolean, and ISO-date guards to `src/core/validation.ts`.
- `src/resources/orders/validation.ts` -- Refactored duplicated string, path-segment, numeric, sort, boolean, and ISO-date/range guards to `src/core/validation.ts`.
- `src/resources/webhooks/validation.ts` -- Refactored duplicated string, path-segment, HTTPS URL, and boolean guards to `src/core/validation.ts`.
- `src/resources/tokens/validation.ts` -- Refactored duplicated string, path-segment, integer, and sort guards to `src/core/validation.ts`.
- `src/resources/tokens/pay-validation.ts` -- Refactored duplicated string, HTTP URL, currency, and boolean guards to `src/core/validation.ts`.
- `src/resources/customers/types.ts` -- Public Customers constants (`CUSTOMER_COMMUNICATION_CHANNELS`), DTOs, self-contained `CustomerPaymentLinkRecord`, param/response interfaces, and `CustomersResource`.
- `src/resources/customers/validation.ts` -- Pre-flight `KashierConfigError` guards and query/body serializers stripping runtime `undefined` keys for all `9` customer endpoints.
- `src/resources/customers/index.ts` -- Internal `createCustomersResource(http)` wiring all `9` `/v2/customers*` routes on `api`/`secretKey`, normalizing nested `PUT` responses, and freezing the facade.
- `src/client.ts` -- Privately constructed and attached frozen `readonly customers: CustomersResource`.
- `src/index.ts` -- Exported `CUSTOMER_COMMUNICATION_CHANNELS` (51 root runtime exports) and Customers public types without leaking internal factories or validation helpers.
- `test/unit/client.test.ts` -- Updated client property, frozen resource, secret-inspection, and root export manifest assertions.
- `test/unit/core-validation.test.ts` -- Added `16` unit tests covering all `14` validation primitives and non-echo error hygiene.
- `test/unit/customers.test.ts` -- Added `7` test suites covering all `9` customer routes, `0`-retry mutations, `RequestOptions`, auth-header protection, pre-flight guards, all `8` error envelopes, secret redaction, and `./webhooks` subpath isolation.

### Review Findings Breakdown

- Patches applied: `0` (high `0`, medium `0`, low `0`)
- Deferred: `0`
- Rejected: `0`
- Follow-up review recommended: `false` (patched counts: high `0`, medium `0`, low `0`)

### Verification

- `npm run lint` (`biome check .`, 88 files) -- PASS
- `npm run typecheck:build && npm run typecheck` (`tsconfig.build.json` + `tsconfig.json`) -- PASS
- `npm test` (Node 20+, 23 files, 257 tests) -- PASS
- `bunx --bun vitest run` (Bun, 23 files, 257 tests) -- PASS
- `npm run build && npm run audit:dist` (`tsdown`, 0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated across 4 transitive files) -- PASS
- `npm run verify:pack` (`attw --pack .` + `publint`) -- PASS
- `npm run test:runtime` (Miniflare `workerd`, 7 tests) -- PASS
- `npm pack --dry-run` (18 files: `dist/` + `package.json` + `README.md`) -- PASS

### Residual Risks

- Live sandbox verification of `OQ-E06-3` (`_id` vs `C-...` path semantics and live `/payment-links` pagination shape) remains scoped to Story `6.4` per `contract.yaml`.
