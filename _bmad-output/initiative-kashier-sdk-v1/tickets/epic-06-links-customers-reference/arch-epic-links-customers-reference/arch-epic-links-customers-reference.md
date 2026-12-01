---
title: "Epic 06: Payment Links, Customers & Reference Helpers — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-12-01"
updated: "2026-12-01"
sources:
  - "../epic-06-links-customers-reference.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
  - "../../../../research-kashier-payment-gateway-api/digests/d3-r1-1.md"
  - "../../../../research-kashier-payment-gateway-api/digests/d4-r1-1.md"
  - "../../../../research-kashier-payment-gateway-api/imports/openapi.yaml"
  - "../../epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md"
  - "../../epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml"
  - "../../../../../AGENTS.md"
---

# Epic 06: Payment Links, Customers & Reference Helpers — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, and binding parent/sibling decisions
- [Codebase grounding](#codebase-grounding) — Live `E01`–`E05` modules inspected, duplicated validation primitives (`E05` `F-06`), and exact `E06` extension seams
- [Story seam contracts](#story-seam-contracts) — Shared `src/core/validation.ts`, modular `payment-links/`/`customers/`/`reference/` layout, endpoint/auth matrices, wire quirks, and `audit-dist.mjs` OXC AST guards (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — End-to-end Customer → Payment Link invoicing & sharing flow, plus Reference `auth: 'none'` vs. `secretKey` routing and installment normalization
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-35`–`AD-40`) verified against OKRs and invariants
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index and Capability Map updates plus details deferred to `bmad-build` and `v1.3`
- [Open questions](#open-questions) — Settled live wire observations (`OQ-E06-1`–`OQ-E06-5`) verified against `test-api.kashier.io`

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-06-links-customers-reference.md`](../epic-06-links-customers-reference.md) (`R1`–`R5`, `C1`–`C6`; no `prd-epic` needed per epic Notes)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md) (`UJ-2`, `OKR-1`–`OKR-3`, `INV-1`–`INV-6`)
- Phase 0 Research & OpenAPI 3.1.0 spec: [`research-kashier-payment-gateway-api.md`](../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md), [`d3-r1-1.md`](../../../../research-kashier-payment-gateway-api/digests/d3-r1-1.md), [`d4-r1-1.md`](../../../../research-kashier-payment-gateway-api/digests/d4-r1-1.md), [`openapi.yaml`](../../../../research-kashier-payment-gateway-api/imports/openapi.yaml)
- Sibling precedent: Saved Cards & Recurring [`arch-epic-tokens-recurring.md`](../../epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md) & [`contract.yaml`](../../epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml) (including `E05` `F-06` shared validation extraction)
- Repository engineering rules: [`AGENTS.md`](../../../../../AGENTS.md) (§1–§6)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass, all `8` error shapes normalized, and live wire contracts verified before `v1.0` freeze; `Good` = Passable + opt-in test-mode sandbox integration suite green.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent & sibling decisions (inherited read-only):**
- From [Architecture Spine](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions): **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Safe `GET`-only retries & protected auth headers (`AD-7`)**, **Redacted telemetry hooks (`AD-8`)**, **Dual ESM/CJS packaging with `./webhooks` subpath (`AD-9`)**, and **Pre-freeze sandbox probe gate (`AD-10`)**.
- From sibling epics: **Private resource encapsulation & public interface projection (`AD-16`)**, **Modular resource layout (`AD-20`)**, **Fail-closed dual root/resource companion helpers (`AD-22`)**, **Acyclic `src/webhooks/` subpath isolation (`AD-24`)**, and **Hardened OXC AST `audit:dist` subpath verification (`AD-28`)**.

## Codebase grounding

Direct inspection of the shipped `E01`–`E05` codebase confirms the exact duplication (`E05` `F-06`) and extension seams `E06` builds on:

| Live Repo File | Observed Current State | `E06` Extension Seam |
| :--- | :--- | :--- |
| [`src/core/auth.ts`](../../../../../src/core/auth.ts) & [`src/core/http.ts`](../../../../../src/core/http.ts) | `buildRequestHeaders` already supports `auth: 'secretKey'` (raw `Authorization: <secretKey>`, no `Bearer ` prefix) and `auth: 'none'` (deletes protected auth headers, sends zero auth headers). `HttpClient` defaults all non-`GET` methods to `0` retries, never emits `Idempotency-Key`, and normalizes all `8` error shapes with redaction. | Reused verbatim by all `30` `E06` endpoints across `api` host — zero transport changes required (`AD-2`, `AD-7`). `auth.ts` swaps its local `requireTrimmedString` to `src/core/validation.ts`. |
| [`src/resources/sessions/validation.ts`](../../../../../src/resources/sessions/validation.ts), [`orders/validation.ts`](../../../../../src/resources/orders/validation.ts), [`webhooks/validation.ts`](../../../../../src/resources/webhooks/validation.ts), [`tokens/validation.ts`](../../../../../src/resources/tokens/validation.ts), [`tokens/pay-validation.ts`](../../../../../src/resources/tokens/pay-validation.ts) | `requireTrimmedString` is duplicated `6` times; `hasControlChars` `3` times; path-segment traversal guards `3` times; `validateHttpUrl`/`requireHttpsUrl` `3` times; `requirePositiveInteger` `3` times; `serializeIsoDate` `2` times; `VALID_CHARGE_CURRENCIES` `2` times. | Consolidate into internal `src/core/validation.ts` (`E05` `F-06`, `AD-35`) and refactor `auth.ts` + all existing and new resource validators to import from it. `src/webhooks/*` does **not** import `src/core/validation.ts`. |
| [`src/client.ts`](../../../../../src/client.ts) | `Kashier` holds private `#credentials`, `#config`, `#http`, and attaches frozen `crypto`, `sessions`, `orders`, `tokens`, and `webhooks` (`7` public keys). | Attach frozen `readonly paymentLinks: PaymentLinksResource`, `readonly customers: CustomersResource`, and `readonly reference: ReferenceResource` via private factories (`10` public keys total; `INV-1`, `AD-16`). |
| [`src/index.ts`](../../../../../src/index.ts) & [`test/unit/client.test.ts`](../../../../../test/unit/client.test.ts) | Root `"."` currently exports `50` runtime values; `client.test.ts` pins exact `Object.keys(client)` and root `Object.keys(sdk)`. | Add `9` root value exports (`PAYMENT_LINK_TYPES`, `PAYMENT_LINK_STATES`, `PAYMENT_LINK_STATUSES`, `PAYMENT_LINK_VIRTUAL_CURRENCIES`, `PAYMENT_LINK_SHARE_OPERATIONS`, `CUSTOMER_COMMUNICATION_CHANNELS`, `FEE_INTERACTION_SOURCES`, `getMinimumInstallmentAmount`, `normalizeInstallmentBank` → `59` total) plus `E06` types; never export `src/core/validation.ts` or `create*Resource`. |
| [`scripts/audit-dist.mjs`](../../../../../scripts/audit-dist.mjs) | Uses Rolldown OXC ESTree AST (`parseSync`) to enforce zero Node built-ins, zero `process.env`, zero exported `any`, and transitive `dist/webhooks.{mjs,cjs}` isolation across `E01`–`E05` paths and factories. | Add all `7` `E06` path regexes and `3` internal factory names (`createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`) to `scripts/audit-dist.mjs` and cover them in `test/unit/audit-dist.test.ts` (`AD-40`). |
| [`test/integration/_env.ts`](../../../../../test/integration/_env.ts) & [`test/runtime/workerd.test.ts`](../../../../../test/runtime/workerd.test.ts) | `loadSandboxEnv()` loads `KASHIER_TEST_*` credentials; Miniflare `workerd` mounts compiled `dist/index.mjs` + `dist/webhooks.mjs`. | Reuse `loadSandboxEnv()` verbatim in `test/integration/links-customers-reference.sandbox.test.ts`; extend `workerd.test.ts` to exercise `client.paymentLinks`, `client.customers`, and `client.reference` (including `auth: 'none'`, unwrapped exchange-rate, and installment helpers). |

## Story seam contracts

The canonical machine-readable specification for `src/core/validation.ts`, all `3` modular resource directories, all `30` HTTP routes (`11` Payment Links + `9` Customers + `10` Reference), `2` installment companion helpers, `audit-dist.mjs` OXC AST guards, and `OQ-E06-*` sandbox probes lives beside this document in [`contract.yaml`](./contract.yaml). Every optional property on public interfaces explicitly includes `| undefined` (`exactOptionalPropertyTypes: true`, `INV-6`).

### 1. Shared Core Validation (`src/core/validation.ts`) & Modular Acyclic Layout

Per [`AGENTS.md`](../../../../../AGENTS.md) §1–§2 and `C6`, `E06` introduces internal `src/core/validation.ts` (`E05` `F-06`) and supersedes the Architecture Spine's single-file `payment-links.ts`/`customers.ts`/`reference.ts` scaffold with focused, acyclic directories (each file well under `~500` lines, zero sibling cross-imports across `src/resources/*`, and zero imports into `src/webhooks/*`):

| File | Responsibility | Allowed Imports (Strictly Acyclic) |
| :--- | :--- | :--- |
| `src/core/validation.ts` | Internal shared pre-flight guards (`requireTrimmedString`, `hasControlChars`, `requirePathSegment`, `requireHttpUrl`, `requireHttpsUrl`, `requirePositiveInteger`, `requireNonNegativeInteger`, `requirePositiveFiniteNumber`, `requireNonNegativeFiniteNumber`, `requireBoolean`, `requireSortType`, `requireChargeCurrency`, `serializeIsoDate`, `validateDateRange`). Never exported from `src/index.ts` or imported by `src/webhooks/*`. | `./errors`, `../types/common` (type-only) |
| `src/resources/payment-links/types.ts` | Readonly constants (`PAYMENT_LINK_*`), fixed & itemized DTOs (`invoiceItems`, `extraFees`, `USD_VIRTUAL`), query/body params, response envelopes, `PaymentLinksResource`. | `../../core/types` (type-only), `../../types/common` (type-only) |
| `src/resources/payment-links/validation.ts` | Path-segment guards, create/update serializers (`PUT` `{ paymentLink }` wrapper, `invoiceItems`, `USD_VIRTUAL`, `dueDate` ISO), share/reshare guards, list/stats/export/events query serializers stripping `undefined`. | `../../core/errors`, `../../core/validation`, `./types` |
| `src/resources/payment-links/index.ts` | Internal `createPaymentLinksResource(http)` returning `Object.freeze<PaymentLinksResource>` + public barrel re-exports. | `../../core/http`, `../../core/types`, `./types`, `./validation` |
| `src/resources/customers/types.ts` | Readonly constants (`CUSTOMER_COMMUNICATION_CHANNELS`), `C-...` Customer DTOs, audit timeline entries, self-contained `CustomerPaymentLinkRecord` (zero cross-import from `payment-links`), `CustomersResource`. | `../../core/types` (type-only) |
| `src/resources/customers/validation.ts` | Customer `id` path-segment guard, create/update body serializers (`customFields`, `labels`, `preferredCommunicationChannel`), list/paymentLinks/auditLogs/export/exportBatch serializers stripping `undefined`. | `../../core/errors`, `../../core/validation`, `./types` |
| `src/resources/customers/index.ts` | Internal `createCustomersResource(http)` returning `Object.freeze<CustomersResource>` + public barrel re-exports. | `../../core/http`, `../../core/types`, `./types`, `./validation` |
| `src/resources/reference/types.ts` | Readonly constants (`FEE_INTERACTION_SOURCES`), constants catalog DTOs, fees, discounts, unwrapped `ExchangeRateResponse`, raw bank installment DTOs (`minimunInstallmentAmount`, `banknSystemID`), `NormalizedInstallmentBank`, `ReferenceResource`. | `../../core/types` (type-only), `../../types/common` (type-only) |
| `src/resources/reference/validation.ts` | Fee calculation query validation, ISO 4217 exchange-rate currency guards, installment banks query (`mid` auto-injection), installment plans query (`EGP`-only + mutually exclusive `fiId` vs. `cardBin`). | `../../core/errors`, `../../core/validation`, `./types` |
| `src/resources/reference/helpers.ts` | Pure sync `AD-5` helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()`. | `./types` |
| `src/resources/reference/index.ts` | Internal `createReferenceResource(http, credentials)` returning `Object.freeze<ReferenceResource>` + public barrel re-exports. | `../../core/http`, `../../core/types`, `./helpers`, `./types`, `./validation` |

### 2. `client.paymentLinks` Contract (`11` Routes — `api` Host, `auth: 'secretKey'`)

All `POST`/`PUT`/`DELETE` mutations default strictly to `0` retries and never emit `Idempotency-Key` (`INV-4`, `AD-7`). All `GET` reads inherit safe `GET` retries (`config.maxRetries`, default `2`). XLSX bulk import (`/v2/paymentRequest/import`, `/v2/paymentRequest/saveInvoice`) remains deferred to `v1.3`.

| Method (`client.paymentLinks.*`) | HTTP Route | Retries | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- |
| `create(params, options?)` | `POST /v2/payment-link` | **`0`** | Fixed or itemized (`invoiceItems`, `extraFees`, `dueDate`, `USD_VIRTUAL`). Rejects simultaneous `invoiceItems` + `items`. |
| `createAndShare(params, options?)` | `POST /v2/payment-link/create-and-share` | **`0`** | Same create body + requires `customer.emailAddress` or `customer.phoneNumber` pre-flight. |
| `list(params?, options?)` | `GET /v2/payment-link` | `GET` (`2`) | Whitelisted filters (`currency`, `state`, `paymentStatus`, `paymentType`, date/dueDate/amount ranges, `search`, `page`, `limit`). Strips `undefined`. |
| `get(paymentLinkId, options?)` | `GET /v2/payment-link/{paymentLinkId}` | `GET` (`2`) | `requirePathSegment`; returns `{ message?, data, exchangeRateServiceAvailable?, history? }`. |
| `update(paymentLinkId, params, options?)` | `PUT /v2/payment-link/{paymentLinkId}` | **`0`** | `requirePathSegment`; wraps validated editable fields in `{ paymentLink: { ... } }` per OpenAPI `PaymentLinkUpdateRequest`. |
| `delete(paymentLinkId, options?)` | `DELETE /v2/payment-link/{paymentLinkId}` | **`0`** | `requirePathSegment`; performs Kashier soft-delete (`isDeleted: true`). |
| `share(params, options?)` | `POST /v2/payment-link/share` | **`0`** | Requires `operation: 'email' \| 'sms'`, `urlIdentifier`, and `key`. |
| `reshare(params, options?)` | `POST /v2/payment-link/re-share` | **`0`** | Requires non-empty `paymentLinkIds: string[]`. |
| `getStatistics(params?, options?)` | `GET /v2/payment-link/statistics` | `GET` (`2`) | Optional `currency`, `startDate`, `endDate`, `search`; returns open counter record (`OQ-E06-2`). |
| `listEvents(paymentLinkId, params?, options?)` | `GET /v2/payment-link/{paymentLinkId}/events` | `GET` (`2`) | `requirePathSegment` + optional `page`, `limit`; returns `{ message?, records }`. |
| `export(params?, options?)` | `POST /v2/payment-link/export` | **`0`** | Async email export ack `{ message }` with whitelisted filter query params. |

### 3. `client.customers` Contract (`9` Routes — `api` Host, `auth: 'secretKey'`)

All `POST`/`PUT`/`DELETE` mutations default strictly to `0` retries with zero `Idempotency-Key` (`INV-4`). XLSX bulk import (`/v2/customers/import`, `/v2/customers/savecustomers`) remains deferred to `v1.3`.

| Method (`client.customers.*`) | HTTP Route | Retries | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- |
| `create(params, options?)` | `POST /v2/customers` | **`0`** | Requires trimmed `name`; optional `emailAddress`, `phoneNumber`, `countryCode`, `preferredCommunicationChannel` (`'sms' \| 'email'`), `customFields`, `labels`. |
| `list(params?, options?)` | `GET /v2/customers` | `GET` (`2`) | Whitelisted `page`, `limit`, `search`, `sortBy`, `sortType` (`1 \| -1`), `startDate`, `endDate`. Returns `{ body: CustomerListPage, message? }`. |
| `get(id, options?)` | `GET /v2/customers/{id}` | `GET` (`2`) | `requirePathSegment(id, 'id')`; returns `{ body: CustomerDetails, message? }` (includes `timeLine`). |
| `update(id, params, options?)` | `PUT /v2/customers/{id}` | **`0`** | `requirePathSegment(id, 'id')`; JSDoc notes `customFields` replaces the stored array on Kashier. |
| `delete(id, options?)` | `DELETE /v2/customers/{id}` | **`0`** | `requirePathSegment(id, 'id')`; returns `{ message? }`. |
| `listPaymentLinks(id, params?, options?)` | `GET /v2/customers/{id}/payment-links` | `GET` (`2`) | `requirePathSegment(id, 'id')` + optional `page`, `limit`. Self-contained `CustomerPaymentLinkRecord` (zero cross-import from `payment-links`). |
| `listAuditLogs(id, params?, options?)` | `GET /v2/customers/audit-logs/{id}` | `GET` (`2`) | `requirePathSegment(id, 'id')` + optional `page`, `limit`; returns `{ status, data: { success, pagination, logs } }` (optional `body`). |
| `export(params?, options?)` | `GET /v2/customers/export-async` | `GET` (`2`) | Async email export ack `{ message }` with whitelisted `search`, `sortBy`, `sortType`, `startDate`, `endDate`. |
| `exportBatch(params?, options?)` | `POST /v2/customers/export-batch-async` | **`0`** | Async batch export of customers with payment links (`customerIds?`, `startDate?`, `endDate?`). |

### 4. `client.reference` Contract (`10` `GET` Routes + `2` Companion Helpers — `api` Host)

All `10` routes are read-only `GET` requests on `host: 'api'` inheriting safe `GET` retries (`config.maxRetries`, default `2`).

| Method (`client.reference.*`) | HTTP Route | Auth | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- |
| `listBanks(options?)` | `GET /v2/constants/banks` | **`none`** | Zero auth headers. Returns `BankConstantsResponse` (`{ bankNames, banks }`). |
| `listCities(options?)` | `GET /v2/constants/cities` | **`none`** | Zero auth headers. Returns `readonly CityConstant[]`. |
| `listCountries(options?)` | `GET /v2/constants/countries` | **`none`** | Zero auth headers. Returns `readonly CountryConstant[]`. |
| `listIndustries(options?)` | `GET /v2/constants/industries` | **`none`** | Zero auth headers. Returns `readonly IndustryConstant[]`. |
| `getPaymentMethodDefinitions(options?)` | `GET /v2/constants/payment-method-definition` | **`none`** | Zero auth headers. Returns `PaymentMethodDefinitions` (`Record<string, readonly string[]>`). |
| `calculateFees(params, options?)` | `GET /v2/payment-fees/calculate` | `secretKey` | Requires positive `amount` (string or number, serialized as string) and `interactionSource` (`'POS' \| 'ECOMMERCE'`); optional `apiVersion`. |
| `listDiscounts(options?)` | `GET /v2/discounts` | `secretKey` | Returns `{ data: readonly DiscountCampaign[] }`. |
| `getExchangeRate(params?, options?)` | `GET /v3/payment/exchange-rate` | `secretKey`* | Optional `from`/`to` (3-letter ISO 4217 uppercase). Returns **unwrapped** `{ success, timestamp, base, date, rates }`; non-2xx errors normalize through standard `normalizeApiError()`. (*Auth verified under `OQ-E06-4`.) |
| `getInstallmentBanks(params, options?)` | `GET /merchant/installments/banks/plans` | **`none`** | Auto-injects `mid = credentials.merchantId` when omitted; requires positive `amount`; optional `clientType`. Preserves raw `minimunInstallmentAmount` & `banknSystemID`. |
| `getInstallmentPlans(params, options?)` | `GET /merchant/installments/plans` | **`none`** | Auto-injects `mid` when omitted; enforces `currency: 'EGP'` (rejects non-EGP pre-flight); enforces mutually exclusive `fiId` vs. `cardBin`. Preserves spaced wire keys (`"Minimum installment amount"`, `"Merchant Plan ID"`, `"Supported BINs"`). |
| `getMinimumInstallmentAmount(input)` | *(pure sync)* | — | Reads `minimunInstallmentAmount` (Step 1) or `'Minimum installment amount'` (Step 2), returning finite `number \| undefined`. Also exported on root `kashier-sdk`. |
| `normalizeInstallmentBank(bank)` | *(pure sync)* | — | Returns `NormalizedInstallmentBank` (`minimumInstallmentAmount`, `bankSystemId`) without mutating raw wire payload. Also exported on root `kashier-sdk`. |

### 5. `scripts/audit-dist.mjs` OXC AST Subpath Isolation Guards

Extend `WEBHOOKS_FORBIDDEN_STRING_MARKERS` and `FORBIDDEN_HTTP_IDENTIFIER_REGEX` in [`scripts/audit-dist.mjs`](../../../../../scripts/audit-dist.mjs) so `dist/webhooks.{mjs,cjs}` and all transitive chunks are mechanically blocked from bundling any `E06` route or factory:
- **String/template literal regexes:** `/\/v2\/payment-link\b/`, `/\/v2\/customers\b/`, `/\/v2\/constants\//`, `/\/v2\/payment-fees\//`, `/\/v2\/discounts\b/`, `/\/v3\/payment\/exchange-rate\b/`, `/\/merchant\/installments\//`.
- **Forbidden factory identifiers:** `createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`.
- **Unit test proof:** Add negative AST test cases in `test/unit/audit-dist.test.ts` for every new marker and identifier.

## Component and state flows

### 1. Customer-Linked Itemized Payment Link & Sharing Flow (`UJ-2`)

```mermaid
sequenceDiagram
  autonumber
  participant App as Tenant Backend
  participant SDK as Kashier Client (customers / paymentLinks)
  participant API as api.kashier.io

  App->>SDK: customers.create({ name, emailAddress, phoneNumber })
  SDK->>SDK: Validate via src/core/validation.ts (KashierConfigError on invalid input)
  SDK->>API: POST /v2/customers (Authorization: secretKey, 0 retries)
  API-->>SDK: 200 { body: { _id, customerId: "C-..." } }
  SDK-->>App: CustomerResponse

  App->>SDK: paymentLinks.create({ customer: { id, name }, currency: "USD_VIRTUAL", invoiceItems, ... })
  SDK->>SDK: Validate invoiceItems, dueDate, currency (0 retries, no Idempotency-Key)
  SDK->>API: POST /v2/payment-link (Authorization: secretKey, 0 retries)
  API-->>SDK: 200 { data: { paymentLinkId: "PL-...", virtualCurrency: "USD_VIRTUAL", invoiceItems } }
  SDK-->>App: PaymentLinkResponse

  App->>SDK: paymentLinks.share({ operation: "email", urlIdentifier: "PL-...", key: email })
  SDK->>API: POST /v2/payment-link/share (Authorization: secretKey, 0 retries)
  API-->>App: 200 { message }
```

### 2. Reference Auth Routing (`auth: 'none'` vs. `secretKey`), Exchange-Rate & Installment Flow

```mermaid
flowchart LR
  Caller["App / Checkout UI Backend"] --> Ref["client.reference"]
  Ref -->|"listBanks / listCities / listCountries /<br/>listIndustries / getPaymentMethodDefinitions"| PubConst["GET /v2/constants/*<br/>(host: api, auth: none, GET retries)"]
  Ref -->|"getInstallmentBanks /<br/>getInstallmentPlans (EGP + fiId XOR cardBin)"| PubInst["GET /merchant/installments/*<br/>(host: api, auth: none, auto mid)"]
  PubInst --> Helper["getMinimumInstallmentAmount() /<br/>normalizeInstallmentBank() (AD-5)"]
  Ref -->|"calculateFees / listDiscounts"| AuthRef["GET /v2/payment-fees/calculate & /v2/discounts<br/>(host: api, auth: secretKey, GET retries)"]
  Ref -->|"getExchangeRate (ISO 4217)"| Fx["GET /v3/payment/exchange-rate<br/>(200 unwrapped JSON / non-2xx standard error)"]
```

## Invariants and decisions

*(Local `E06` decisions continue above `E05`'s highest ID `AD-34`.)*

### AD-35 — Shared Internal `src/core/validation.ts` (`E05` `F-06`) & Modular Acyclic `E06` Layout `[ADOPTED]`
- **Binds:** `E06` (and refactors duplicated validators in `src/core/auth.ts` and `E02`–`E05` resource validators)
- **Prevents:** Re-duplicating string, URL, path-segment, integer, currency, and ISO-date validation across `3` more resources, creating monolithic `payment-links.ts`/`customers.ts`/`reference.ts` files, or introducing sibling cross-imports between `customers` and `payment-links`.
- **Rule:** Extract shared internal validation primitives into `src/core/validation.ts` (never exported from `src/index.ts`, never imported by `src/webhooks/*`). Organize `E06` under `src/resources/payment-links/`, `src/resources/customers/`, and `src/resources/reference/` (each file `<= ~500` lines, zero sibling cross-imports, `CustomerPaymentLinkRecord` defined locally under `customers/types.ts`). Construct all `3` resources privately in `Kashier` (`Object.freeze`, never exporting `create*Resource`).
- **Why:** Eliminates 6-way validator drift per `AGENTS.md` §1–§2 while preserving `100%` `kashier-sdk/webhooks` isolation.
- **Checks:** Enforces `INV-1`, `INV-2`, `INV-6`; clears `OKR-2` Passable (`0` `attw`/`publint`/`audit:dist` errors).

### AD-36 — Payment Links `USD_VIRTUAL`, Itemized `invoiceItems`, `PUT` Wrapper & `0`-Retry Mutations `[ADOPTED]`
- **Binds:** `E06` (`client.paymentLinks`)
- **Prevents:** Breaking itemized invoice payloads or virtual-currency links, sending unwrapped `PUT` bodies, or blindly retrying mutating link creation/sharing calls.
- **Rule:** Support standard chargeable currencies plus virtual currency codes (`USD_VIRTUAL`, `EUR_VIRTUAL`, `GBP_VIRTUAL`, `SAR_VIRTUAL`, `AED_VIRTUAL`, extensible string), accept itemized `invoiceItems` on create/update (rejecting simultaneous `invoiceItems` + `items`, mapping to the sandbox-verified wire key under `OQ-E06-1`), wrap `PUT /v2/payment-link/{paymentLinkId}` bodies in `{ paymentLink: { ... } }`, enforce `0` default retries and zero `Idempotency-Key` on all `POST`/`PUT`/`DELETE` routes, and inherit safe `GET` retries on reads.
- **Why:** Matches Kashier's invoicing-via-Payment-Links model without fabricating a non-existent `/invoices` API (`UJ-2`).
- **Checks:** Enforces `INV-4`, `INV-5`, `INV-6`; clears `OKR-1` and `OKR-3`.

### AD-37 — Reusable `C-...` Customers Resource with Strict Path Guards & Self-Contained Links DTO `[ADOPTED]`
- **Binds:** `E06` (`client.customers`)
- **Prevents:** Path-traversal injection on `/v2/customers/{id}*` routes, sibling coupling to `src/resources/payment-links/`, or accidental retries on customer creates/updates/deletes.
- **Rule:** Wire all `9` `/v2/customers*` operations on `host: 'api'` with `auth: 'secretKey'`, validate every `{id}` with `requirePathSegment`, keep `CustomerPaymentLinkRecord` self-contained inside `src/resources/customers/types.ts` (zero cross-import from `payment-links`), document `customFields` replacement semantics on `PUT`, and enforce `0` default retries with zero `Idempotency-Key` on `POST`/`PUT`/`DELETE`.
- **Why:** Keeps resource boundaries strictly acyclic while giving tenant apps complete `C-...` profile lifecycle coverage.
- **Checks:** Enforces `INV-1`, `INV-4`, `INV-6`; clears `OKR-1` and `OKR-2`.

### AD-38 — Reference Resource Dual Auth (`auth: 'none'` vs. `secretKey`) & Unwrapped Exchange-Rate Contract `[ADOPTED]`
- **Binds:** `E06` (`client.reference`)
- **Prevents:** Leaking `Authorization` headers onto public unauthenticated catalog/installment endpoints, or failing to parse `GET /v3/payment/exchange-rate`'s unwrapped success JSON while still normalizing its standard error envelope.
- **Rule:** Route all `5` `/v2/constants/*` endpoints and both `/merchant/installments/*` endpoints with `auth: 'none'` (zero auth headers emitted by `HttpClient`); route `/v2/payment-fees/calculate`, `/v2/discounts`, and `/v3/payment/exchange-rate` (auth verified under `OQ-E06-4`) with `auth: 'secretKey'`; type `getExchangeRate()` directly as unwrapped `{ success, timestamp, base, date, rates }` on HTTP 200 while letting `HttpClient` normalize non-2xx standard error envelopes via `normalizeApiError()`. All `10` read-only `GET` routes inherit safe `GET` retries.
- **Why:** Aligns 1:1 with `AD-2` per-operation auth and Kashier's documented exchange-rate envelope anomaly without custom transport hacks.
- **Checks:** Enforces `INV-2`, `INV-3`, `INV-5`; clears `OKR-2` and `OKR-3`.

### AD-39 — Bank Installment Wire-Typo Preservation (`minimunInstallmentAmount`) & Dual Companion Helpers `[ADOPTED]`
- **Binds:** `E06` (`client.reference` + root `kashier-sdk`)
- **Prevents:** Silently mutating or dropping Kashier's raw `minimunInstallmentAmount` / `banknSystemID` / spaced plan keys, sending non-EGP currencies or conflicting `fiId` + `cardBin` parameters to `/merchant/installments/plans`, or forcing callers to hand-parse two inconsistent minimum-amount field names.
- **Rule:** Auto-inject `mid = credentials.merchantId` on both `/merchant/installments/*` calls when omitted; reject non-`'EGP'` currency and missing/both `fiId` & `cardBin` pre-flight with `KashierConfigError`; preserve exact raw wire keys (`minimunInstallmentAmount`, `banknSystemID`, `"Minimum installment amount"`, `"Merchant Plan ID"`) on DTOs (`AD-5`); and expose pure synchronous helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` on both `client.reference.*` and root `kashier-sdk` (`AD-22`).
- **Why:** Balances raw wire fidelity with ergonomic DX across Kashier's 2-step installment discovery API.
- **Checks:** Enforces `INV-6`; clears `OKR-1` and `OKR-3`.

### AD-40 — Extended OXC AST `audit:dist` Guards for `E06` Subpath Isolation `[ADOPTED]`
- **Binds:** `E06` (`scripts/audit-dist.mjs`, `test/unit/audit-dist.test.ts`)
- **Prevents:** Any `E06` route string (`/v2/payment-link`, `/v2/customers`, `/v2/constants/*`, `/v2/payment-fees/*`, `/v2/discounts`, `/v3/payment/exchange-rate`, `/merchant/installments/*`) or resource factory (`createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`) from leaking into `dist/webhooks.{mjs,cjs}` or its transitive chunks.
- **Rule:** Add all `7` `E06` route regexes to `WEBHOOKS_FORBIDDEN_STRING_MARKERS` and all `3` factory names to `FORBIDDEN_HTTP_IDENTIFIER_REGEX` in `scripts/audit-dist.mjs`, backed by negative AST unit tests in `test/unit/audit-dist.test.ts`.
- **Why:** Mechanically enforces `INV-2` and `AD-9` edge-handler bundle isolation at every build.
- **Checks:** Enforces `INV-2`, `INV-6`; clears `OKR-2` Passable (`0` `audit:dist` errors).

## Spine impact and deferred

**Parent `arch-spine-kashier-sdk-v1.md` updates:**
1. **Contract index:** Update the `E06` row (`Payment Links, Customers & Reference Helpers Contract`) status from `Planned` to `Active` pointing to `../tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml`.
2. **Capability map:** Update the `E06` row module location from `src/resources/payment-links.ts`, `customers.ts`, `reference.ts` to `src/core/validation.ts`, `src/resources/payment-links/`, `src/resources/customers/`, `src/resources/reference/` and governing decisions to include `AD-7`, `AD-9`, `AD-10`, `AD-35`–`AD-40` (noting `AD-35` supersedes the Spine's single-file scaffold per `AGENTS.md` §1).

**Deferred to `bmad-build` / `v1.3`:**
- Per-story file edit plans, test fixture scaffolding, and exact error message wording are owned by `bmad-build` per story.
- XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/paymentRequest/saveInvoice`, `/v2/customers/import`, `/v2/customers/savecustomers`), Payment Pages (`/v2/paymentPage*`), Products/Categories, and Bulk Batches remain deferred to `v1.3`.

## Open questions

All five live wire observations (`OQ-E06-1`–`OQ-E06-5`) are **empirically settled** against `test-api.kashier.io` via `test/integration/links-customers-reference.sandbox.test.ts`, recorded in scrubbed offline fixtures (`test/contract/fixtures/oq-e06-links-customers-reference-wire-contracts.json`), and locked in [`docs/decisions/adr-links-customers-reference-live-wire-contracts.md`](../../../../../docs/decisions/adr-links-customers-reference-live-wire-contracts.md):

- **`OQ-E06-1` (`SETTLED`):** `POST /v2/payment-link` requires wire key `items` (rejects `invoiceItems` with HTTP `400`, echoes saved array under `data.invoiceItems`), `paymentType` in `['simple', 'professional']` (rejects `FIXED_AMOUNT`/`ITEMIZED`), minimal `customer` without `emailAddress`, and feature-gates `USD_VIRTUAL` with HTTP `400` (`"Currency conversion feature is not enabled."`) on standard sandbox accounts.
- **`OQ-E06-2` (`SETTLED`):** `GET /v2/payment-link[/{id}]` returns `{ envMode, message, data, exchangeRateServiceAvailable }` (plus `pagination` on list); `PUT` expects `{ paymentLink: { ... } }` without `currency` and returns HTTP `200`; `GET /statistics` returns `{ message, statistics }`; `POST /share` and `POST /re-share` are active on sandbox; `DELETE` returns HTTP `200` and subsequent `GET` returns `404`; `GET /{id}/events` returns HTTP `400` `"Invalid event type"`.
- **`OQ-E06-3` (`SETTLED`):** All `/v2/customers/{id}*` routes strictly require MongoDB `_id` (`C-...` fails with HTTP `400`); `PUT` returns double-wrapped HTTP `201` `{ body: { message, body }, message }` (normalized by SDK); `/payment-links` returns top-level `{ message, data, pagination, statistics }`; `/audit-logs/{id}` returns `{ status: 200, data: { success, pagination, logs } }`.
- **`OQ-E06-4` (`SETTLED`):** `GET /v3/payment/exchange-rate` returns unwrapped HTTP `200` `{ success, timestamp, base, date, rates }` under both `auth: 'secretKey'` and `auth: 'none'`; invalid currencies return HTTP `503` standard Kashier failure envelope.
- **`OQ-E06-5` (`SETTLED`):** All `5` `/v2/constants/*` routes return HTTP `200` with zero auth headers; `/v2/payment-fees/calculate` returns `{ amount, originalAmount }`; `/v2/discounts` returns `{ message, data }`; `/merchant/installments/{banks/plans,plans}` currently return HTTP `404` HTML on `test-api.kashier.io` (undeployed on sandbox) while preserving raw-faithful DTOs and `AD-5` helpers.
