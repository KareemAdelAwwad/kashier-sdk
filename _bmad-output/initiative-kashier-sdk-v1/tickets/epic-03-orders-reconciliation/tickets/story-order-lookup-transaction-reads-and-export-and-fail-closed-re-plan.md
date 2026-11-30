---
title: 'Order lookup, transaction reads and export, and fail-closed reconciliation helpers'
type: feature
ticket: 1
created: '2026-11-30'
status: built
baseline_revision: '5523b25eaaeb8e25e7f096b81dd6e1e2ca7f2726'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Callers lack typed Kashier order lookup, transaction read/export endpoints, and fail-closed reconciliation helpers, risking misread HTTP `200` declines (`reconcilation: "OK"`) or double-charges on ambiguous `UNKNOWN`/`INITIATED` orders (`INV-4`, `OKR-1`).

**Approach:** Deliver modular `src/resources/orders/` read and reconciliation primitives (`search`, `listTransactions`, `getTransaction`, `exportTransactions`, `getReconciliationStatus`, `isSafeToRetry`), attach a private frozen `client.orders` facade on `Kashier`, export standalone helpers/types from `src/index.ts`, and verify offline parity on Node 20+ and Bun.

## Boundaries & Constraints

**Always:**
- Modular acyclic `src/resources/orders/` (`types.ts`, `reconciliation.ts`, `index.ts`), each under ~500 lines (`AD-20`).
- Private `client.orders` built from `#http` + `#credentials`, frozen via `Object.freeze<OrdersResource>`, typed strictly as public `OrdersResource` with `| undefined` on all optional properties and `0` `any` (`INV-1`, `INV-6`).
- Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/`, Web Standards only (`tsconfig.build.json`).
- Raw wire fidelity: preserve single-`i` `reconcilation`, two-`i` `merchantWebhookReconciliation`, `"NA"` sentinels, and HTTP `200` pass-through (`AD-4`, `AD-5`).
- Fail-closed reconciliation: zero I/O, never throws, `isSafeToRetry(x) === getReconciliationStatus(x).safeToRetry`, `safeToRetry: true` only for `FAILED`/`FAILURE`/`REJECTED`/`EXPIRED` + effective `reconcilation === 'OK'` + zero paid/ambiguous/mismatched financial attempts (`AD-22`).

**Never:**
- Modify Epic 01 `Kashier` validation, `client.crypto`, `HttpClient`, errors, frozen `src/types/common.ts`, or Epic 02 `client.sessions`.
- Implement mutations (`refund`, `void`, `capture`, `reverse`, `ORDER_MUTATION_OPERATIONS`), `oq-5` replay, or `workerd`/packaging gates (Story `3.2`), or sandbox integration tests (Story `3.3`).
- Re-export `createOrdersResource`, `HttpClient`, or `MerchantCredentials` from `src/index.ts`.
- Forward unknown/`undefined` query keys, allow `options.headers` to override `Authorization`, or add auto-pagination iterators (`v1.1`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| `search` | Valid `{ search (1..100), status?, startDate?, endDate?, page?, limit? }` + extra/`undefined` keys; HTTP `200` success, decline (`FAILED`), `UNKNOWN`, `data: []` | `GET api/v3/payment/orders` (`secretKey`, safe `GET` retries), 6 whitelisted keys, ISO dates; raw `SearchOrdersResponse` preserving `reconcilation` & `"NA"` | Non-object, blank/`>100` `search`, bad `Date`, `startDate > endDate`, bad `page`/`limit`, blank `status` -> `KashierConfigError`; HTTP `200` declines never throw |
| `listTransactions` | Omitted, all `undefined`, or 12 OpenAPI params (`sortType: 1 \| -1`, numeric/string `amountFrom`/`amountTo`) + extra keys | `GET api/v2/aggregator/transactions`, omits query when empty, stringifies numeric amounts; raw `{ body, pagination, message }` | Bad `page`/`limit`/`sortType`, negative/non-finite amounts, blank strings -> `KashierConfigError` |
| `getTransaction` | Valid ID (URL-encoded) returning `{ body, message }`; malformed `200`; blank or `.`/`..` ID | `GET api/v2/aggregator/transactions/{encoded}` unwrapping `{ body }` to `TransactionDetails` | Blank/`.`/`..` -> `KashierConfigError`; missing plain-object `body` -> `KashierApiError(200)` with scrubbed `rawBody` |
| `exportTransactions` | Omitted or `{ status?, startDate?, endDate? }` + extra keys | `GET api/v3/payment/export` (`responseType: 'json'`), 3 whitelisted keys, omits query when empty; raw `ExportTransactionsResponse` | Invalid `Date`, `startDate > endDate`, blank `status` -> `KashierConfigError` |
| Reconciliation matrix (`12` cases) | Order/tx shapes across `INITIATED`/`PENDING`/`UNKNOWN` (`05/37`), `CAPTURED`/`AUTHORIZED`, tx `SUCCESS`, terminal states, `FAILED`/`FAILURE`/`REJECTED`/`EXPIRED`, 3DS pre-steps (`3dsecure_verify`, `authenticate_payer`), unknown statuses, `null`/malformed | `confirmed_failed` (`safeToRetry: true`) only for confirmed failure + `reconcilation === 'OK'` + clean financial txs; `confirmed_paid`, `terminal_other`, or fail-closed `ambiguous` (`safeToRetry: false`) per `contract.yaml` | Never throws |

</frozen-after-approval>

## Code Map

- `src/types/common.ts` -- Reuse `ChargeCurrency`, `OrderStatus`, `TransactionStatus`, `ReconciliationStatus`, `NotApplicableSentinel`, `isNotApplicableSentinel`, `normalizeSentinel` verbatim.
- `src/core/errors.ts` & `src/core/http.ts` -- Reuse `isPlainRecord`, `redactObject`, `KashierConfigError`, `KashierApiError`, and `HttpClient.request<T>` verbatim.
- `src/resources/sessions/index.ts` -- Precedent for `create*Resource(http, credentials)`, secret list for `redactObject`, ISO date checks, `.`/`..` rejection, and malformed-`200` `KashierApiError`.
- `src/resources/orders/types.ts` (new) -- 3 status constants, 25 read/export/reconciliation DTO types, and 6-method `OrdersResource` interface per `contract.yaml`.
- `src/resources/orders/reconciliation.ts` (new) -- Pure `getReconciliationStatus` and `isSafeToRetry`.
- `src/resources/orders/index.ts` (new) -- Internal `createOrdersResource(http, credentials)`, validators, whitelists, `HttpClient` wiring, `Object.freeze<OrdersResource>`, barrel re-exports.
- `src/client.ts` & `src/index.ts` -- Private `readonly orders: OrdersResource`; root export of 5 values + 26 types (total 31 root values).
- `test/unit/client.test.ts` -- Update public keys (`orders`), frozen checks, isolation, and 31-value manifest.
- `test/unit/orders-reconciliation.test.ts`, `test/unit/orders.test.ts`, `test/contract/orders.contract.test.ts` (new) -- Unit and offline contract suites.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/orders/types.ts` -- Define `RECONCILED_ORDER_STATUSES`, `RECONCILED_TRANSACTION_STATUSES`, `RECONCILIATION_STATUSES`, 25 read/export/reconciliation types, and 6-method `OrdersResource` matching `contract.yaml` -- Strict public type seam without altering `common.ts`.
- [x] `src/resources/orders/reconciliation.ts` -- Implement `getReconciliationStatus` and `isSafeToRetry` for all 12 matrix cases with case-insensitive 3DS pre-step exclusion -- Enforces fail-closed `INV-4`.
- [x] `src/resources/orders/index.ts` -- Implement `createOrdersResource(http, credentials)` with pre-flight guards, query whitelists, `getTransaction` unwrapping, `Object.freeze`, and re-exports -- Wires all 4 `GET` endpoints safely.
- [x] `src/client.ts` & `src/index.ts` -- Attach private `readonly orders` and export the 5 values + 26 types from root (never `createOrdersResource`) -- Exposes Story 3.1 API.
- [x] `test/unit/orders-reconciliation.test.ts` -- Test all 12 matrix cases, order/tx inputs, 3DS pre-steps, sentinels, malformed inputs, and root vs `client.orders` parity -- Proves `AD-22` retry-safety invariant.
- [x] `test/unit/orders.test.ts`, `test/contract/orders.contract.test.ts`, `test/unit/client.test.ts` -- Test validation, whitelisting, HTTP `200` declines, unwrapping, `GET` retries, header protection, tenant isolation, and updated client/root manifests -- Proves `R1`–`R3`.

**Acceptance Criteria:**
- Given concurrent `'test'` and `'live'` `Kashier` instances without `process.env`, when inspecting `client`, `client.orders`, `JSON.stringify`, and `util.inspect`, then `client.orders` is frozen (6 methods), isolated, and leaks zero credentials.
- Given Node 20+ and Bun offline Vitest runs plus `typecheck:build`, `typecheck`, and `biome check .`, when executed, then 100% pass with zero `any` in public types, zero `node:*` imports, and zero `process.env` reads under `src/`.

## Implementation Notes

- Implemented modular `src/resources/orders/` (`types.ts`, `reconciliation.ts`, `index.ts`), attached private frozen `client.orders` on `Kashier`, exported 5 values + 26 types from `src/index.ts` (31 total root values), and added unit/contract tests passing identically on Node 20+ and Bun (133/133).

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`): 0 high / 0 medium / 0 low / 0 false / 0 maybe-false — no findings.

## Design Notes

- **Date validation:** Keep a compact local `serializeIsoDate` helper in `src/resources/orders/index.ts` (matching `sessions/index.ts` calendar validation + `Date.parse(start) > Date.parse(end)`) rather than refactoring `sessions/` or `core/`, preserving Epic 01/02 immutability.
- **Effective `reconcilation` resolution:** Exclude case-insensitive `3dsecure_verify` and `authenticate_payer` from `transactions[]` (fail closed if `transactions` has non-plain-record items on a failed order). Set `hasMismatch` if top-level or any financial tx has `'Failed'` or `'Not_Exists'`. Resolve `effectiveReconcilation` as: mismatch value if `hasMismatch`; else trimmed top-level `reconcilation`; else (when `financialTxs.length > 0`) `'OK'` iff all financial txs have `'OK'`, otherwise first non-`'OK'`/`undefined`. Return `confirmed_failed` (`safeToRetry: true`) **only** when status is in `{FAILED, FAILURE, REJECTED, EXPIRED}`, `!hasMismatch`, `effectiveReconcilation === 'OK'`, and every financial tx with a status is itself in `{FAILED, FAILURE, REJECTED, EXPIRED}`.

## Verification

**Commands:**
- `npm run lint` -- expected: Biome exits 0 cleanly
- `npm run typecheck:build && npm run typecheck` -- expected: Web-Standard (`exactOptionalPropertyTypes: true`, `"types": []`) and workspace typechecks exit 0
- `npm test` -- expected: 100% pass on Node 20+
- `bunx --bun vitest run` -- expected: 100% pass identically on Bun

**Manual checks (if no CLI):**
- Audit `src/resources/orders/` for zero `node:*` imports, zero `process.env` reads, zero `any` in public types, literal single-`i` `reconcilation`, and every branch of `getReconciliationStatus` against `contract.yaml`.
