# ADR: Empirical Orders & Transactions Live Wire Contracts (`OQ-E03-1`–`OQ-E03-4`)

## Context

Epic 03 (`epic-03-orders-reconciliation`) designed `client.orders` against Kashier's OpenAPI 3.1.0 specification and `OQ-5` mutation probes, leaving four unprobed live wire observations (`OQ-E03-1`–`OQ-E03-4`) unconfirmed against `test-api.kashier.io` and `test-fep.kashier.io`:

1. Empty-match `data` shape, `pagination` keys, and `"NA"` sentinels on `GET api/v3/payment/orders`.
2. `pagination` placement, numeric vs. string amount fields, `{ body, message }` wrapping, and `404` envelope on `GET api/v2/aggregator/transactions[/{id}]`.
3. Test-mode behavior and optional query params on `GET api/v3/payment/export`.
4. Whether `PUT api/v3/payment/reversal/{orderId}` accepts `{ apiOperation: 'REVERSAL', reason }` without HTTP `400`.

## Decision

Based on forced-`test` live sandbox integration runs in `test/integration/orders.sandbox.test.ts` (commit `26dc050`, API wire responses recorded in `test/contract/fixtures/oq-e03-orders-wire-contracts.json`, FEP mutation baselines recorded in `test/contract/fixtures/oq-5-order-mutations.json`), `kashier-sdk` locks the following Orders & Transactions wire contracts:

- **`OQ-E03-1` (`GET api/v3/payment/orders`):** Empty matches return HTTP `200` `{ status: "SUCCESS", message: "Orders retrieved successfully", data: [], pagination: { total: 0, page: 1, limit: 20, pages: 0 } }` (no `lastPage` key on v3), and `page`/`limit` are enforced when supplied. Top-level `reconcilation` may be omitted on live orders while nested `transactions[]` carry single-`i` `reconcilation` (including `"NA"` on 3DS pre-steps `3dsecure_verify`, `authenticate_payer`, and `3dsecure_process_acs_result`, and `"Pending"` on unsettled `pay` rows) alongside two-`i` `merchantWebhookReconciliation: "NA"`. Unset settlement fields (`isSettled`, `settlementWindowId`, `settlementBatchId`) are omitted rather than `"NA"`.
- **`OQ-E03-2` (`GET api/v2/aggregator/transactions[/{id}]`):** List responses place `pagination` at top level (`{ body: TransactionRecord[], pagination: { total, page, limit, pages, lastPage }, message }` with default `limit: 25` and enforced `limit`/`page`) and return numeric `amount`/`totalCapturedAmount`/`totalRefundedAmount` alongside string `totalAuthorizedAmount`. Single-record lookups return `{ body: TransactionDetails, message }` (including `body.amount`, unwrapped cleanly by `getTransaction()`), and nonexistent IDs return HTTP `404` `{ error: "not found", message: "Order <id> was not found" }` normalized to `KashierNotFoundError`.
- **`OQ-E03-3` (`GET api/v3/payment/export`):** Test mode is not `403`-gated and returns HTTP `200` JSON async email acknowledgement `{ messages: { en, ar } }` with both omitted and supplied `status`/`startDate`/`endDate` query params.
- **`OQ-E03-4` (`PUT api/v3/payment/reversal/{orderId}`):** Sending `{ apiOperation: "REVERSAL", reason }` reaches order lookup (`HTTP 404` `{ error: { cause: "resource not found" }, messages: { en: "Order not found", ar }, status: "FAILURE" }`, normalized to `KashierNotFoundError`) rather than HTTP `400`. Live `refund`, `void`, and `capture` runs on `PUT fep/v3/orders/{orderId}` (`test/integration/orders.sandbox.test.ts` & `test/contract/fixtures/oq-5-order-mutations.json`) likewise reach order lookup (`HTTP 404`, single attempt, zero secret leakage).

## Why

Empirically confirming all four open questions against live Kashier sandbox endpoints before `v1.0` freeze validates that `SearchOrdersResponse`, `TransactionListResponse`, `TransactionDetails` (including `amount`), `ExportTransactionsResponse`, `NON_PAYMENT_PRESTEP_OPERATIONS` (including `3dsecure_process_acs_result`), and `reverse()` serialization are raw-faithful and non-breaking (`AD-5`, `AD-21`, `AD-22`, `AD-23`, `OKR-3`).
