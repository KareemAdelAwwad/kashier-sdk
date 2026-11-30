---
id: 1
type: story
title: "Order lookup, transaction reads and export, and fail-closed reconciliation helpers"
parent: epic-03-orders-reconciliation
covers: [R1, R2, R3]
after: ['1.1', '1.2']
refined: true
hitl: false
risk: high
---

# Order lookup, transaction reads and export, and fail-closed reconciliation helpers

## Description

Built on Epic 01's `Kashier` client, `HttpClient` transport, 8-shape error normalizer, and shared base status/sentinel types, this story delivers the complete read and reconciliation vertical slice: canonical order lookup (`client.orders.search`), transaction listing/detail inspection/async export (`listTransactions`, `getTransaction`, `exportTransactions`), and pure synchronous fail-closed reconciliation helpers (`getReconciliationStatus`, `isSafeToRetry`) exposed both on `client.orders` and from root `kashier-sdk`. It establishes the modular `src/resources/orders/` layout and frozen private `client.orders` seam on `Kashier` that Story 2 extends with dual-host `OQ-5` lifecycle mutations and cross-runtime packaging gates.

## Requirements

1. **Private `client.orders` attachment, modular layout, and strict tenant isolation** (R1, R2, R3)
   **Given** two concurrent `Kashier` instances configured for distinct `'test'` and `'live'` tenants with no `process.env` variables set
   **When** callers access `client.orders` and inspect each instance via `Object.keys`, `Object.getOwnPropertyNames`, `JSON.stringify`, and runtime inspection
   **Then** each instance exposes a frozen, read-only `orders` resource backed solely by its own private transport and credentials with zero shared module-level state and zero credential exposure
   **And** the resource is organized into focused, acyclic modules under `src/resources/orders/` per `AD-20`, exporting `OrdersResource` strictly as a public TypeScript interface without leaking internal factory, transport, or credential types and without modifying Epic 01's frozen common status or sentinel unions.

2. **Canonical order lookup (`client.orders.search`), strict query whitelisting, and raw wire fidelity** (R1)
   **Given** calls to `client.orders.search(params, options?)` covering valid searches (trimmed `search` `1..100` chars, optional `status`, `Date` or ISO-string `startDate`/`endDate`, positive integer `page`/`limit`, trailing `RequestOptions`, extra unrecognized keys, and runtime `undefined` fields), invalid inputs (non-object `params`, blank or `> 100`-char `search`, invalid `Date` or `startDate > endDate`, non-positive/non-integer `page`/`limit`, blank `status`), and HTTP `200` responses containing successful orders, declined orders (`status: 'FAILED'`), `UNKNOWN`/`INITIATED` outcomes, empty `data: []`, literal single-`i` `reconcilation`, two-`i` `merchantWebhookReconciliation`, and `"NA"` sentinel fields
   **When** `client.orders.search()` validates and executes the request
   **Then** invalid inputs throw `KashierConfigError` pre-flight before issuing any HTTP request, while valid calls send `GET /v3/payment/orders` to the `api` host with raw `secretKey` auth under safe `GET` retry policy, whitelisting strictly `{ search, status, startDate, endDate, page, limit }`, serializing `Date` values to ISO 8601, stripping runtime `undefined` and unrecognized keys, and preventing caller `options.headers` from overriding SDK-managed `Authorization`
   **And** responses preserve the raw `SearchOrdersResponse` (`{ status, message, data, pagination }`) without double-nesting `.data.data`, keep literal `reconcilation` and `"NA"` sentinels intact (interoperating with `isNotApplicableSentinel` and `normalizeSentinel`), and return HTTP `200` declines and empty matches without throwing.

3. **Transaction listing (`client.orders.listTransactions`) with v2 envelope preservation** (R2)
   **Given** calls to `client.orders.listTransactions(params?, options?)` with omitted params, all `undefined` params, valid combinations of the `12` whitelisted OpenAPI parameters (`currency`, `sortBy`, `sortType` [`1 | -1`], `limit`, `page`, `status`, `search`, `amountFrom`, `amountTo`, `channel`, `type`, `method`), unrecognized extra keys, and invalid params (`page`/`limit <= 0` or non-integer, `sortType` outside `{1, -1}`, negative or non-finite `amountFrom`/`amountTo`, blank filter strings)
   **When** `client.orders.listTransactions()` executes
   **Then** invalid inputs throw `KashierConfigError` pre-flight, runtime `undefined` and unknown keys are stripped, numeric `amountFrom`/`amountTo` serialize to strings, and calls with no set parameters omit the query string completely
   **And** valid calls send `GET /v2/aggregator/transactions` to the `api` host with raw `secretKey` auth under safe `GET` retry policy, honor trailing `RequestOptions`, and return the raw v2 `TransactionListResponse` (`{ body, pagination, message }`) without double-nesting.

4. **Transaction detail lookup (`client.orders.getTransaction`) with `{ body, message }` unwrapping** (R2)
   **Given** calls to `client.orders.getTransaction(transactionId, options?)` with blank `transactionId`, path-traversal segments (`'.'` and `'..'`), a valid ID requiring URL encoding returning HTTP `200` `{ body, message }`, and a malformed HTTP `200` response missing a plain-object `body`
   **When** `client.orders.getTransaction()` executes
   **Then** blank or path-traversal IDs throw `KashierConfigError` pre-flight, while valid calls send `GET /v2/aggregator/transactions/{encodeURIComponent(transactionId)}` to the `api` host with raw `secretKey` auth under safe `GET` retry policy and honor trailing `RequestOptions`
   **And** valid `{ body, message }` envelopes unwrap directly to raw-faithful `TransactionDetails`, whereas malformed HTTP `200` payloads throw `KashierApiError` (`httpStatus: 200`, scrubbed `rawBody`).

5. **Asynchronous transaction export (`client.orders.exportTransactions`)** (R2)
   **Given** calls to `client.orders.exportTransactions(params?, options?)` with omitted params, valid `{ status, startDate, endDate }` (string or `Date`), unrecognized keys, and invalid date ranges (`startDate > endDate` or invalid `Date`)
   **When** `client.orders.exportTransactions()` executes
   **Then** invalid inputs throw `KashierConfigError` pre-flight, valid calls send `GET /v3/payment/export` to the `api` host with raw `secretKey` auth expecting a JSON response (`responseType: 'json'`, not a binary/CSV stream) under safe `GET` retry policy, whitelisting strictly `{ status, startDate, endDate }` and omitting the query string when unset
   **And** it returns the raw `ExportTransactionsResponse` async email acknowledgement (`{ messages?: { en?, ar? } }`) without throwing and honors trailing `RequestOptions`.

6. **Pure fail-closed reconciliation and retry-safety companion helpers** (R3)
   **Given** inputs spanning the complete `12`-case reconciliation decision matrix in `contract.yaml` — order-level and transaction-level shapes, `INITIATED`/`PENDING`/`UNKNOWN` (including sandbox card trigger `05/37`), `CAPTURED`/`AUTHORIZED` with and without `Failed`/`Not_Exists` mismatches, transaction-level `SUCCESS` with `reconcilation: 'OK'` vs. `'NA'`/`'Failed'`/`'Not_Exists'`/absent, terminal non-paid states (`REFUNDED`, `PARTIALLY_REFUNDED`, `VOIDED`, `CANCELLED`, `REVERSED`, `CANCEL`, `REVOKED`), `FAILED`/`FAILURE`/`REJECTED`/`EXPIRED` with `reconcilation: 'OK'` (including HTTP `200` declines) vs. non-`'OK'` or concurrent paid/ambiguous financial attempts, normal card orders containing `3dsecure_verify`/`authenticate_payer` pre-step transactions (`status: 'SUCCESS'`, `reconcilation: 'NA'`), unrecognized status strings, and `null`/malformed inputs
   **When** callers invoke `getReconciliationStatus(input)` and `isSafeToRetry(input)` via either `client.orders` or standalone root exports (alongside `RECONCILED_ORDER_STATUSES`, `RECONCILED_TRANSACTION_STATUSES`, and `RECONCILIATION_STATUSES`)
   **Then** both helpers execute synchronously with zero I/O, never throw, enforce `isSafeToRetry(input) === getReconciliationStatus(input).safeToRetry`, and exclude case-insensitive `3dsecure_verify` and `authenticate_payer` pre-steps when evaluating financial transaction attempts
   **And** they return `outcome: 'confirmed_failed'` with `safeToRetry: true` **only** for confirmed failures (`FAILED`/`FAILURE`/`REJECTED`/`EXPIRED`) with `reconcilation === 'OK'` and zero paid, ambiguous, or mismatched financial attempts, failing closed (`safeToRetry: false`) on every other case.

7. **Cross-runtime offline verification and strict Web-Standard build check** (R1, R2, R3)
   **Given** the Epic 03 Story 1 order reads, reconciliation helpers, and updated client/export manifest tests
   **When** offline Vitest unit and contract suites run on both **Node 20+** and **Bun**, alongside strict Web-Standard build typecheck (`exactOptionalPropertyTypes: true`), workspace typecheck, and Biome check
   **Then** `100%` of offline unit and contract tests pass identically on Node 20+ and Bun with zero `any` in public types, zero `node:*` imports, and zero `process.env` reads in runtime source.

## Boundaries

- Must not change: Existing Epic 01 `Kashier` constructor validation, `client.crypto`, `HttpClient` transport/retry/telemetry behavior, 8-shape error redaction, frozen `OrderStatus`/`TransactionStatus`/`ReconciliationStatus` common types, or Epic 02 `client.sessions` and redirect/iframe contracts.
- Out of scope for this story: Order lifecycle mutations (`refund`, `void`, `capture`, `reverse`, `ORDER_MUTATION_OPERATIONS`), `oq-5-order-mutations.json` fixture replay, full `tsdown`/`audit:dist`/`attw`/`publint` and Miniflare `workerd` packaging gates for the completed Epic 03 surface (Story 2), and opt-in live sandbox integration tests / `OQ-E03-1`–`OQ-E03-4` confirmation (Story 3).
- Out of scope for this epic: Auto-pagination async iterators (`v1.1`), settlement/balance reporting (`v1.2`), webhooks (`epic-04-webhooks`), and saved-card MIT/CIT charging (`epic-05-tokens-recurring`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/epic-03-orders-reconciliation.md, sections Requirements (R1, R2, R3), Constraints (C1, C2, C3, C4, C5, C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-5, AD-7), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-20, AD-22, AD-23)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml, sections module_layout, public_exports_delta, client_attachment, orders_resource (search, listTransactions, getTransaction, exportTransactions, getReconciliationStatus, isSafeToRetry), reconciliation_helpers, domain_types

## Notes

- Risk reason (high): A false-positive `isSafeToRetry` result on an ambiguous or settled order causes merchant backends to double-charge customers (`INV-4`, `OKR-1`).
- High-risk check: Independently audit every branch of `getReconciliationStatus` against the `12`-case matrix in `contract.yaml`, explicitly verifying that no status/reconciliation combination other than `FAILED`/`FAILURE`/`REJECTED`/`EXPIRED` + `reconcilation: 'OK'` with clean financial attempts can ever produce `safeToRetry: true`, and confirm `reconcilation` (single-`i`) is never misread as two-`i` `reconciliation`.
