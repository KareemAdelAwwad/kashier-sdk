---
title: 'Fixed and itemized Payment Links resource'
type: feature
ticket: 2
created: '2026-12-01'
status: built
baseline_revision: 'e9bb17c15f9dc0ad4c35cdf4916ae36ba98b6c85'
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

**Problem:** Tenants cannot create, share, update, soft-delete, or track fixed and itemized invoice Payment Links (`/v2/payment-link*`, including `invoiceItems` and `USD_VIRTUAL` currency conversion) through the SDK, leaving the `UJ-2` Customer-to-Payment-Link invoicing flow incomplete.

**Approach:** Build the modular `src/resources/payment-links/` directory (`types.ts`, `validation.ts`, `index.ts`) reusing Story 1's `src/core/validation.ts`, and attach a privately constructed, frozen `client.paymentLinks` resource covering all `11` `/v2/payment-link*` routes on `api` with raw `secretKey` auth, strict pre-flight guards, `{ paymentLink }` `PUT` wrapping, and `0`-retry mutation safety.

## Boundaries & Constraints

**Always:**
- Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/`, compiling under `tsconfig.build.json` (`types: []`, `exactOptionalPropertyTypes: true`).
- Explicit `| undefined` on all optional public/internal interface properties and `0` exported `any`.
- `client.paymentLinks` constructed privately in `Kashier` from `#http`, frozen via `Object.freeze`, typed strictly as `PaymentLinksResource`, using `host: 'api'` and `auth: 'secretKey'` (raw `Authorization: <secretKey>`, no `Bearer `, protected from caller header override).
- All `POST`/`PUT`/`DELETE` payment-link mutations (`create`, `createAndShare`, `update`, `delete`, `share`, `reshare`, `export`) default strictly to `0` retries (retrying only when caller passes `options.maxRetries > 0`) and never emit fabricated `Idempotency-Key` headers; `GET` reads (`list`, `get`, `getStatistics`, `listEvents`) inherit safe `GET` retries.
- `KashierConfigError` never echoes raw secrets, tokens, or PII; all `8` Kashier error envelopes normalize into `KashierError` subclasses with `secretKey` and `Authorization` redacted across messages, `toJSON()`, and telemetry hooks.
- Keep `src/resources/payment-links/` modular (`<= ~500` lines per file), strictly acyclic, with zero sibling imports from `customers` or other `src/resources/*` directories.

**Never:**
- Never export `createPaymentLinksResource` or `src/core/validation.ts` primitives from `src/index.ts` or `src/webhooks/index.ts`.
- Never import `src/resources/payment-links/*` from `src/webhooks/*`; `kashier-sdk/webhooks` must remain `100%` isolated (`15` exports).
- Never alter Story `6.1`'s `src/core/validation.ts` contract or `client.customers` behavior, and never implement Reference helpers (`client.reference` — Story `6.3`), `scripts/audit-dist.mjs`/`test/runtime/workerd.test.ts` E06 expansion (Story `6.3`), live sandbox probes/ADRs (Story `6.4`), or deferred `v1.3` XLSX bulk imports (`/v2/paymentRequest/import`, `/v2/paymentRequest/saveInvoice`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| Fixed & itemized create (`create`, `createAndShare`) | Valid fixed or itemized payload with `invoiceItems`, `extraFees`, `dueDate` (ISO/Date), `labels`, `USD_VIRTUAL` currency; `createAndShare` with `customer.emailAddress` or `customer.phoneNumber` | `POST /v2/payment-link` or `/v2/payment-link/create-and-share` on `api` with raw `Authorization: <secretKey>`, `0` retries, zero `Idempotency-Key`; strips runtime `undefined` keys; preserves `virtualAmount`/`virtualCurrency`/`virtualExchangeRate`/`virtualRateRecordedAt` | Non-positive `totalAmount`, simultaneous `invoiceItems` + `items`, invalid `invoiceItems` entry, invalid `dueDate`, non-boolean `isManualCapture`, or `createAndShare` missing both `customer.emailAddress` & `customer.phoneNumber` throws `KashierConfigError` pre-flight |
| Read, update (`{ paymentLink }`), soft-delete | `list(filters)`, `get(id)`, `update(id, fields)`, `delete(id)` | `list` whitelists 13 filters & strips `undefined` (`GET` retries); `get` validates/encodes `{paymentLinkId}` (`GET` retries); `update` wraps validated fields in `{ paymentLink: { ... } }` (`PUT`, `0` retries); `delete` calls `DELETE /v2/payment-link/{id}` (`0` retries, handles `204`) | Traversal/empty/control-char `{paymentLinkId}` (`"../admin"`, `""`, `"."`, `".."`, `"\u0000"`), empty update object, inverted date/dueDate/amount ranges, or invalid `page`/`limit` throws `KashierConfigError` pre-flight |
| Share & re-share | `share({ operation: 'email' \| 'sms', urlIdentifier, key })`, `reshare({ paymentLinkIds })` | `POST /v2/payment-link/share` and `POST /v2/payment-link/re-share` with `0` retries, zero `Idempotency-Key` | Invalid `operation`, empty `urlIdentifier`/`key`, empty/non-array `paymentLinkIds`, or blank entry throws `KashierConfigError` pre-flight |
| Statistics, events, export | `getStatistics(filters)`, `listEvents(id, { page, limit })`, `export(filters)` | `GET /v2/payment-link/statistics` & `GET /v2/payment-link/{id}/events` inherit safe `GET` retries; `POST /v2/payment-link/export` sends whitelisted filter query params with `0` retries & zero `Idempotency-Key` | Invalid `{paymentLinkId}`, `page`/`limit < 1`, invalid `sortType`, inverted `startDate`/`endDate` or amount range throws `KashierConfigError` pre-flight |
| Error envelopes, auth protection & redaction | Simulated HTTP `400/401/403/404/409/422/429/500` across all `8` Kashier envelopes + network failure + caller `Authorization`/`api-key` override attempt | Normalizes into typed `KashierError` subclasses; SDK `Authorization: <secretKey>` immune to caller override; fires telemetry hooks | `secretKey`, `Authorization`, and sensitive fields redacted in `message`, `toJSON()`, and telemetry |

</intent-contract>

## Code Map

- `src/core/validation.ts` -- Existing Story 1 internal primitives (`requireTrimmedString`, `requirePathSegment`, `requirePositiveInteger`, `requirePositiveFiniteNumber`, `requireNonNegativeFiniteNumber`, `requireBoolean`, `requireSortType`, `serializeIsoDate`, `validateDateRange`). Reuse verbatim.
- `src/resources/payment-links/types.ts` -- NEW readonly constants (`PAYMENT_LINK_TYPES`, `PAYMENT_LINK_STATES`, `PAYMENT_LINK_STATUSES`, `PAYMENT_LINK_VIRTUAL_CURRENCIES`, `PAYMENT_LINK_SHARE_OPERATIONS`), DTOs (`PaymentLinkSummary`, `PaymentLinkDetails`, `PaymentLinkInvoiceItem`, `PaymentLinkExtraFee`, `PaymentLinkCustomer`, `PaymentLinkHistoryRecord`, `PaymentLinkPagination`), param/response interfaces with explicit `| undefined`, `PaymentLinksResource`.
- `src/resources/payment-links/validation.ts` -- NEW pre-flight guards and serializers reusing `src/core/validation.ts` and `isPlainRecord`/`KashierConfigError` from `src/core/errors.ts`.
- `src/resources/payment-links/index.ts` -- NEW internal `createPaymentLinksResource(http)` returning `Object.freeze<PaymentLinksResource>` over all `11` `api`/`secretKey` routes + public barrel re-exports.
- `src/client.ts` -- Attach privately constructed, frozen `readonly paymentLinks: PaymentLinksResource` (`9` public keys: `crypto`, `customers`, `merchantId`, `mode`, `orders`, `paymentLinks`, `sessions`, `tokens`, `webhooks`).
- `src/index.ts` -- Re-export the `5` `PAYMENT_LINK_*` constants (`56` root runtime exports) and Payment Links public types; never export `createPaymentLinksResource`.
- `test/unit/client.test.ts` -- Update `Object.keys(client)`, `Object.keys(client.paymentLinks)`, `inspect(client.paymentLinks)` secret check, and root export manifest (`56` exports, asserting `createPaymentLinksResource` is absent).
- `test/unit/payment-links.test.ts` -- NEW unit & contract tests covering all `11` routes, fixed/itemized `invoiceItems`, `USD_VIRTUAL`, `{ paymentLink }` `PUT` wrapper, `0`-retry mutations + explicit `options.maxRetries > 0` + safe `GET` retries, `RequestOptions`, auth-header protection, pre-flight guards, all `8` error envelopes, redaction, and `./webhooks` isolation.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/payment-links/types.ts` -- Define `PAYMENT_LINK_TYPES`, `PAYMENT_LINK_STATES`, `PAYMENT_LINK_STATUSES`, `PAYMENT_LINK_VIRTUAL_CURRENCIES`, `PAYMENT_LINK_SHARE_OPERATIONS`, all Payment Link DTOs (including `virtualAmount`, `virtualCurrency`, `virtualExchangeRate`, `virtualRateRecordedAt`), param/response interfaces with explicit `| undefined`, and `PaymentLinksResource` -- Establishes strict public contract (`AD-36`, `INV-6`).
- [x] `src/resources/payment-links/validation.ts` -- Implement pre-flight guards and query/body serializers for all `11` operations reusing `src/core/validation.ts` (including mutual exclusion of `invoiceItems` vs `items`, `createAndShare` contact requirement, `PUT` `{ paymentLink }` wrapping, amount/date/dueDate range checks, and `undefined` stripping) -- Prevents invalid wire requests and traversal (`R1`).
- [x] `src/resources/payment-links/index.ts` -- Implement internal `createPaymentLinksResource(http)` wiring all `11` `/v2/payment-link*` routes on `host: 'api'` with `auth: 'secretKey'`, handling `204` `DELETE`, freezing the facade, and re-exporting public types and `PAYMENT_LINK_*` constants -- Delivers `R1` (`AD-36`).
- [x] `src/client.ts` & `src/index.ts` -- Attach privately constructed frozen `client.paymentLinks` and export the `5` `PAYMENT_LINK_*` constants + Payment Links types from root without exporting `createPaymentLinksResource` -- Exposes `client.paymentLinks` while upholding `INV-1` and `AD-16`.
- [x] `test/unit/client.test.ts` & `test/unit/payment-links.test.ts` -- Update client/export manifest tests (`56` root exports, `9` client keys) and add comprehensive unit/contract tests covering every I/O matrix row, all `11` routes, all `8` error envelopes, redaction, and `kashier-sdk/webhooks` isolation -- Verifies `R1` and `R4` on Node 20+ and Bun.

**Acceptance Criteria:**
- Given an instantiated `Kashier` client, when invoking `create` and `createAndShare` with fixed or itemized (`invoiceItems`, `extraFees`, `dueDate`, `labels`, `USD_VIRTUAL`) payloads, then `Object.isFrozen(client.paymentLinks)` is `true`, requests route to `POST /v2/payment-link` and `POST /v2/payment-link/create-and-share` on `api` with raw `Authorization: <secretKey>`, `0` default retries, zero `Idempotency-Key`, and preserved `virtual*` response fields, while invalid payloads (non-positive `totalAmount`, simultaneous `invoiceItems` + `items`, invalid `invoiceItems`/`dueDate`, or `createAndShare` lacking both `customer.emailAddress` and `customer.phoneNumber`) fail pre-flight with `KashierConfigError` before calling `fetch`.
- Given an instantiated `Kashier` client, when invoking `list`, `get`, `update`, `delete`, `share`, `reshare`, `getStatistics`, `listEvents`, and `export`, then `update` wraps validated editable fields in `{ paymentLink: { ... } }`, `export` sends whitelisted filter query params on `POST /v2/payment-link/export`, all `POST`/`PUT`/`DELETE` mutations default to `0` retries (retrying only on explicit `options.maxRetries > 0`) with zero `Idempotency-Key`, all `GET` reads inherit safe retries with stripped `undefined` query params, and invalid IDs or parameters fail pre-flight with `KashierConfigError`.
- Given applications importing from root `kashier-sdk` and `kashier-sdk/webhooks`, when inspecting exports and compiled bundles, then `PAYMENT_LINK_TYPES`, `PAYMENT_LINK_STATES`, `PAYMENT_LINK_STATUSES`, `PAYMENT_LINK_VIRTUAL_CURRENCIES`, and `PAYMENT_LINK_SHARE_OPERATIONS` are exported from root (`56` total runtime exports), `createPaymentLinksResource` is not exported, and `kashier-sdk/webhooks` remains `100%` isolated (`15` exports).
- Given simulated Kashier responses across all `8` error envelopes, caller auth-header override attempts, and network failures during `client.paymentLinks` calls, when running `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build`, and `npm run audit:dist`, then all errors normalize to typed `KashierError` subclasses with secrets redacted across messages, `toJSON()`, and telemetry hooks, every file stays `<= ~500` lines with zero sibling imports, and all gates pass cleanly.

## Implementation Notes

- Created modular `src/resources/payment-links/{types,validation,index}.ts` (`416`, `493`, `273` lines; zero sibling imports), reusing `src/core/validation.ts` and `src/core/errors.ts`.
- Wired privately constructed, frozen `client.paymentLinks` in `src/client.ts` (`9` public client keys) and exported the `5` `PAYMENT_LINK_*` constants + Payment Links types in `src/index.ts` (`56` total root runtime exports, zero internal factory leakage).
- Updated `test/unit/client.test.ts` and added `test/unit/payment-links.test.ts` (7 suites covering all 11 routes, `invoiceItems`/legacy `items` mutual exclusion, `USD_VIRTUAL`, `{ paymentLink }` `PUT` wrapper, `204` `delete`, `0`-retry mutations + explicit `options.maxRetries > 0` + safe `GET` retries, auth-header protection, pre-flight guards, all 8 error envelopes + network redaction, and `./webhooks` isolation).
- Verified `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test` (264 tests), `bunx --bun vitest run` (264 tests), `npm run build`, and `npm run audit:dist` (all green).

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 0 findings — high 0, medium 0, low 0, false 0, maybe-false 0
- findings: none

## Design Notes

- **Itemized line items (`invoiceItems` vs legacy `items`):** `CreatePaymentLinkParams` and `UpdatePaymentLinkParams` accept `invoiceItems?: readonly PaymentLinkInvoiceItem[] | undefined` (preferred SDK name matching `PaymentLinkSummary.invoiceItems`) and optional legacy `items?: readonly PaymentLinkInvoiceItem[] | undefined`, throwing `KashierConfigError` if both are supplied simultaneously. Serializes validated items to `invoiceItems` on the request body (default per `contract.yaml`; live wire key verified under `OQ-E06-1` in Story `6.4`).
- **Currency & `USD_VIRTUAL`:** `currency` accepts `ChargeCurrency | PaymentLinkVirtualCurrency | (string & {})` validated as a non-empty trimmed string so standard currencies (`EGP`, `USD`, `GBP`, `EUR`), virtual currencies (`USD_VIRTUAL`, `EUR_VIRTUAL`, `GBP_VIRTUAL`, `SAR_VIRTUAL`, `AED_VIRTUAL`), and future Kashier virtual codes work cleanly.
- **`PUT /v2/payment-link/{paymentLinkId}` wrapper:** `UpdatePaymentLinkParams` accepts partial editable fields (requiring at least one editable field to be defined) and serializes to `{ paymentLink: { ...validatedFields } }` per OpenAPI `PaymentLinkUpdateRequest`.
- **Amount range filters:** `startAmountRange` / `endAmountRange` accept non-negative finite number or non-negative numeric string, serialized as string, rejecting `startAmountRange > endAmountRange` pre-flight.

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

Implemented the modular, privately constructed, frozen `client.paymentLinks` resource (`AD-36`, `R1`, `R4`) covering all `11` `/v2/payment-link*` operations on `api` with raw `secretKey` auth, fixed and itemized `invoiceItems` support (rejecting simultaneous `invoiceItems` + `items`), `USD_VIRTUAL` virtual currency fields, `{ paymentLink }` `PUT` wrapping, sharing/re-sharing, statistics, events, async export, and `0`-retry mutation safety.

### Files Changed

- `src/resources/payment-links/types.ts` -- Readonly `PAYMENT_LINK_*` constants, Payment Link DTOs (including `virtual*` fields), param/response interfaces with explicit `| undefined`, and `PaymentLinksResource`.
- `src/resources/payment-links/validation.ts` -- Pre-flight `KashierConfigError` guards and query/body serializers reusing `src/core/validation.ts` across all `11` operations.
- `src/resources/payment-links/index.ts` -- Internal `createPaymentLinksResource(http)` wiring all `11` `/v2/payment-link*` routes on `api`/`secretKey`, handling HTTP `204` on `delete`, freezing the facade, and re-exporting public types/constants.
- `src/client.ts` -- Privately constructed and attached frozen `readonly paymentLinks: PaymentLinksResource` (`9` public client keys).
- `src/index.ts` -- Re-exported the `5` `PAYMENT_LINK_*` constants (`56` root runtime exports) and Payment Links public types without leaking internal factories.
- `test/unit/client.test.ts` -- Updated client property, frozen resource, secret-inspection, and root export manifest assertions (`56` exports, `9` client keys).
- `test/unit/payment-links.test.ts` -- Added `7` test suites covering all `11` routes, fixed/itemized `invoiceItems`, `USD_VIRTUAL`, `{ paymentLink }` `PUT` wrapper, HTTP `204` `delete`, `0`-retry mutations + explicit `options.maxRetries > 0` + safe `GET` retries, auth-header protection, pre-flight guards, all `8` error envelopes + network redaction, and `./webhooks` subpath isolation.

### Review Findings Breakdown

- Patches applied: `0` (high `0`, medium `0`, low `0`)
- Deferred: `0`
- Rejected: `0`
- Follow-up review recommended: `false` (patched counts: high `0`, medium `0`, low `0`)

### Verification

- `npm run lint` (`biome check .`, 92 files) -- PASS
- `npm run typecheck:build && npm run typecheck` (`tsconfig.build.json` + `tsconfig.json`) -- PASS
- `npm test` (Node 20+, 24 files, 264 tests) -- PASS
- `bunx --bun vitest run` (Bun, 24 files, 264 tests) -- PASS
- `npm run build && npm run audit:dist` (`tsdown`, 0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated across 4 transitive files) -- PASS
- `npm run verify:pack` (`attw --pack .` + `publint`) -- PASS
- `npm run test:runtime` (Miniflare `workerd`, 7 tests) -- PASS
- `npm pack --dry-run` (18 files: `dist/` + `package.json` + `README.md`) -- PASS

### Residual Risks

- Live sandbox verification of `OQ-E06-1` (`invoiceItems` vs `items`, `paymentType`, `USD_VIRTUAL`) and `OQ-E06-2` (`statistics`/`events`/`history`/share gating) remains scoped to Story `6.4` per `contract.yaml`.
