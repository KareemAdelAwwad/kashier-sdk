# ADR: Empirical Payment Links, Customers & Reference Helpers Live Wire Contracts (`OQ-E06-1`–`OQ-E06-5`)

## Context

Epic 06 (`epic-06-links-customers-reference`) implemented `client.paymentLinks` (`11` routes), `client.customers` (`9` routes), and `client.reference` (`10` `GET` routes + `2` `AD-5` installment helpers) against Kashier's OpenAPI 3.1.0 specification, leaving five live wire observations (`OQ-E06-1`–`OQ-E06-5`) unverified against `test-api.kashier.io`.

## Decision

Based on forced-`test` live sandbox runs in `test/integration/links-customers-reference.sandbox.test.ts` (wire responses strictly scrubbed and recorded in `test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json`), `kashier-sdk` locks the following Epic 06 wire contracts:

- **`OQ-E06-1` (`POST /v2/payment-link` wire `items` key, `paymentType`, `customer`, and `USD_VIRTUAL`):**
  - **Itemized line items:** `POST /v2/payment-link` **rejects** request key `"invoiceItems"` with HTTP `400` (`"\"invoiceItems\" is not allowed"`) and **accepts** request key **`"items"`** (HTTP `201`), echoing the persisted line items back in the response under `data.invoiceItems`. `serializeCreatePaymentLinkBody()` and `serializeUpdatePaymentLinkBody()` therefore map both SDK `params.invoiceItems` and `params.items` to wire key **`items`**.
  - **`paymentType`:** Live `POST /v2/payment-link` requires `paymentType` in `['simple', 'professional']` (rejecting `'FIXED_AMOUNT'` and `'ITEMIZED'` with HTTP `400`: `"\"paymentType\" must be one of [simple, professional]"`). `'simple'` assigns `PR-...` `paymentRequestId` while `'professional'` assigns `INV-...`. `PAYMENT_LINK_TYPES` includes `'simple'` and `'professional'` alongside `'FIXED_AMOUNT'` / `'ITEMIZED'` for OpenAPI/filter compatibility.
  - **`customer` object on `POST /v2/payment-link`:** Passing `customer.emailAddress` on `/v2/payment-link` returns HTTP `400` (`"\"customer.emailAddress\" is not allowed"`); minimal `customer: { name }` succeeds with HTTP `201`.
  - **`USD_VIRTUAL`:** Recognized as a currency code and gated per merchant account — standard sandbox accounts without currency conversion enabled return HTTP `400` (`"Currency conversion feature is not enabled."`, normalized to `KashierValidationError`) after `1` attempt (`0` retries).
- **`OQ-E06-2` (`GET`/`PUT`/`DELETE /v2/payment-link*`, statistics, events, and `share`/`re-share`):**
  - `GET /v2/payment-link` returns HTTP `200` `{ envMode, message, data, pagination, exchangeRateServiceAvailable }`.
  - `GET /v2/payment-link/{paymentLinkId}` returns HTTP `200` `{ envMode, message, data, exchangeRateServiceAvailable }` (`history` is absent when no history entries are returned).
  - `PUT /v2/payment-link/{paymentLinkId}` expects the `{ paymentLink: { totalAmount, customer, description, paymentType, state, isManualCapture, ... } }` wrapper, rejects `paymentLink.currency` (`"\"paymentLink.currency\" is not allowed"`), and returns HTTP `200` `{ message: "Payment link updated successfully", data }` after `1` attempt (`0` retries).
  - `GET /v2/payment-link/statistics` returns HTTP `200` `{ message, statistics: { totalPaymentLinks, paidCount, unpaidCount, overdueCount, expiredCount, cancelledCount, outstandingCount, totalPaidAmount } }`.
  - `GET /v2/payment-link/{paymentLinkId}/events` currently returns HTTP `400` (`"Invalid event type"`, normalized to `KashierValidationError`) on `test-api.kashier.io` for both `PL-...` and MongoDB `_id`.
  - `POST /v2/payment-link/share` and `POST /v2/payment-link/re-share` are **active** on sandbox: `share` returns HTTP `200` `{ message: "Payment link email sent succesfully" }` (Kashier's verbatim typo) and `reshare` returns HTTP `200` `{ data: { totalProcessed, successCount, ignoredCount, failedCount } }`, each after `1` attempt (`0` retries).
  - `DELETE /v2/payment-link/{paymentLinkId}` returns HTTP `200` `{ message: "Payment link deleted successfully" }` after `1` attempt (`0` retries); subsequent `GET` returns HTTP `404` `{}`.
- **`OQ-E06-3` (Customers `{id}` semantics & live envelopes):**
  - **Strict MongoDB `_id` requirement:** All `/v2/customers/{id}`, `/v2/customers/{id}/payment-links`, and `/v2/customers/audit-logs/{id}` routes require the MongoDB ObjectId (`_id`), **not** the `C-...` `customerId`. Passing `C-...` fails with HTTP `400` (`"\"id\" with value \"C-...\" fails to match the valid mongo id pattern"` on `GET`/payment-links, `{}` on `PUT`, and `{ message: { cause: "Something went wrong" } }` on `audit-logs`).
  - `POST /v2/customers` returns HTTP `201` `{ body: CustomerProfile, message: "success" }`.
  - `PUT /v2/customers/{_id}` returns HTTP `201` double-wrapped `{ body: { message: "Customer updated successfully", body: CustomerProfile }, message: "success" }`, which `client.customers.update()` normalizes to `{ body: CustomerProfile, message }`.
  - `GET /v2/customers/{_id}/payment-links` returns top-level `{ message, data: [...], pagination: { page, limit, total, totalPages }, statistics: { ... } }` (no outer `body` wrapper). `CustomerPaymentLinksResponse` exposes top-level `data`, `pagination`, and `statistics` while keeping optional `body` for backward compatibility.
  - `GET /v2/customers/audit-logs/{_id}` returns `{ status: 200, data: { success: true, pagination: { page, limit, total, pages }, logs: [...] } }` (no outer `body` array). `CustomerAuditLogsResponse` exposes `status` and `data: { success, pagination, logs }` while keeping optional `body` for backward compatibility.
  - `DELETE /v2/customers/{_id}` returns HTTP `200` `{ message: "Customer deleted successfully" }` after `1` attempt (`0` retries).
- **`OQ-E06-4` (`GET /v3/payment/exchange-rate` auth & unwrapped envelope):**
  - Returns unwrapped HTTP `200` `{ success: true, timestamp, base, date, rates: { [currency]: number } }` under **both** `auth: 'secretKey'` and `auth: 'none'`. `client.reference.getExchangeRate()` retains `auth: 'secretKey'`.
  - Invalid currency codes (e.g., `from=ZZZ&to=EGP`) return HTTP `503` standard Kashier failure envelope `{ error: { cause: "Service unavailable" }, messages: { en, ar }, status: "FAILURE" }`, normalizing cleanly to `KashierServerError` with zero secret leakage.
- **`OQ-E06-5` (Public constants, fees, discounts & `/merchant/installments/*`):**
  - All `5` `/v2/constants/*` routes succeed with HTTP `200` and **zero auth headers** (`auth: 'none'`): `/v2/constants/banks` returns `{ bankNames: [{ ar, en, Abbreviation }], banks: [{ 'Bank Name', 'Arabic Bank Name', Abbreviation, 'Arabic Branch Name', 'English Branch Name', 'Branch Code' }] }`; `/v2/constants/cities` returns `[{ id, governorate_id, city_name_ar, city_name_en, value }]`; `/v2/constants/countries` returns `[{ abbreviation2, abbreviation3, flag, name, phone }]`; `/v2/constants/industries` returns `[{ id: number, en, ar, sectors: [{ ar, en, value }] }]`; `/v2/constants/payment-method-definition` returns `{ [method]: string[] }`.
  - `GET /v2/payment-fees/calculate` (`auth: 'secretKey'`) returns HTTP `200` `{ amount, originalAmount }`.
  - `GET /v2/discounts` (`auth: 'secretKey'`) returns HTTP `200` `{ message, data: [...] }`.
  - `GET /merchant/installments/banks/plans` and `GET /merchant/installments/plans` (`auth: 'none'`, auto-injected `mid`) currently return Kashier HTTP `404` HTML (`The specified URL cannot be found...`) on `test-api.kashier.io` (undeployed on sandbox), normalizing cleanly to `KashierNotFoundError` with zero auth headers emitted. OpenAPI raw-faithful DTOs (`minimunInstallmentAmount`, `banknSystemID`, spaced keys) and `AD-5` helpers (`getMinimumInstallmentAmount`, `normalizeInstallmentBank`) are preserved intact.

## Why

Empirical probing against `test-api.kashier.io` caught critical OpenAPI-vs-live divergences before `v1.0` freeze — most notably `POST /v2/payment-link` requiring wire key `items` (while returning `invoiceItems`) and `paymentType` `'simple' | 'professional'`, `/v2/customers/{id}*` requiring MongoDB `_id` with top-level `data`/`pagination`/`statistics` and `{ status, data: { logs } }` sub-resource envelopes, and the currently undeployed sandbox `/merchant/installments/*` routes — ensuring accurate TypeScript contracts, zero secret leakage, and offline CI determinism (`OKR-3`, `INV-5`).
