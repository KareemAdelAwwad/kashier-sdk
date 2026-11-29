---
title: 'Technical research: Kashier Payment Gateway API'
type: 'technical'
topic: 'Kashier Payment Gateway API'
decision: 'Lock the Core MVP (v1.0) vs. Extended (v1.x) feature matrix and ground the TypeScript SDK architecture & Client API design for kashier-sdk in verified Kashier API specifications.'
source: 'run'
status: complete
preset: 'standard'
validation: 'normal'
created: '2026-11-29'
updated: '2026-11-29'
claims_total: 24
claims_verified: 23
claims_disputed: 1
claims_unverified: 0
---

# Technical research: Kashier Payment Gateway API

**Decision this research serves:** Lock the Core MVP (v1.0) vs. Extended (v1.x) feature matrix and ground the TypeScript SDK architecture & Client API design for `kashier-sdk` in verified Kashier API specifications.

---

## 1. Executive Summary

**Verdict:** Build `kashier-sdk` as a **zero-dependency, Web-Standard (`fetch` + `crypto.subtle`), dual-host-aware, instantiable TypeScript SDK** targeting **Node 20+, Bun, and Edge/Cloudflare Workers**, shipping a tight **Core MVP (v1.0)** centered on **Payment Sessions v3, Order Reconciliation & Mutations (Refund/Void/Capture/Reversal), Card Tokenization & Recurring (CIT/MIT), Webhooks (Verification + Management), Customers, Payment Links, and Constants/Fees**, while staging Payouts/Beneficiaries, Direct API rails (raw Card/Wallet/InstaPay/BNPL/Kiosk), Balance/Settlements, Product Catalog/Pages/Batches, and POS (`kashier-sdk/pos`) into **Extended (v1.x)**.

**Three findings driving this decision:**
1. **Uncontested ecosystem whitespace:** Kashier maintains **no official Node.js or TypeScript SDK** (its only official `NodeJs-Checkout-Demo` is ~4 years stale from `2022-12-11` on legacy HPP), and npm contains only thin multi-gateway wrappers or abandoned legacy packages [21].
2. **Hidden wire complexity is the SDK's biggest DX differentiator:** Kashier's official OpenAPI 3.1.0 spec spans **159 operations across 21 tags** — 73% still actively served on `/v2`, 25.8% on `/v3`, and 1.3% on `/merchant` [1] — split across **two REST host families** (`api.kashier.io` vs. `fep.kashier.io`) [2], **four incompatible HMAC-SHA256 signing/verification algorithms** (including a live bug in Kashier's own Node.js redirect verification snippet) [5][6][7][8], **no `Idempotency-Key` header** [10], **8+ error JSON shapes** [10], and wire traps like misspelled `reconcilation` [13]. Abstracting these cleanly delivers immediate Stripe/Resend-grade DX.
3. **Several "expected" payment-gateway primitives do not exist natively:** Kashier has **no managed Subscriptions API** (recurring is merchant-driven via saved card tokens) [15], **no standalone Invoices API** (invoicing lives inside Payment Links) [17], and **no native multi-party Split Payments API** (only single-merchant `connectedAccount` + separate Payouts) [17].

**Biggest caveat:** Our landing-time verification uncovered **5 concrete contradictions between Kashier's `openapi.yaml` and its official Markdown guides** (most notably `connectedAccount` typed as `string` vs. `{ merchantId }`, token auth headers on `/v3/cards/*`, and recurring fields on Payment Sessions and Pay-with-Token) plus **10+ docs-only endpoints absent from `openapi.yaml`** [20]. Do **not** blindly codegen the SDK from `openapi.yaml`; run a short sandbox probe script against `test-api.kashier.io` and `test-fep.kashier.io` to lock those 5 contracts before freezing v1.0 types.

---

## 2. Dimension 1 — API Surface, Versioning & Deprecations

*(Dimension stopping condition: **Coverage** — full 159-operation spec indexed and verified against official Markdown docs.)*

### 2.1 Complete Official API Inventory (`openapi.yaml` 3.1.0, `info.version: v3`)

Kashier's official specification exposes **159 operations across 132 unique paths, 21 tags, 174 component schemas, and 3 security schemes** (`secretKey`, `apiKey`, `kashierHash`) [1]. Contrary to a common assumption, **API v2 is not deprecated**: 116 operations (73.0%) live under `/v2`, 41 (25.8%) under `/v3`, and 2 (1.3%) under `/merchant`, with **0 operations marked `deprecated: true`** [1].

| # | Tag / Resource Domain | Ops | Version Prefix | REST Host(s) | Auth Scheme(s) |
| :-: | :--- | :-: | :--- | :--- | :--- |
| 1 | Payment sessions | 3 | `/v3` | `api` (3) | `secretKey` + `apiKey` (create); `secretKey` (reads) |
| 2 | Transactions | 4 | `/v2` (2), `/v3` (2) | `api` (4) | `secretKey` |
| 3 | Order operations | 5 | `/v3` | `api` (4), `fep` (1) | `secretKey` |
| 4 | Tokens | 8 | `/v3` | `fep` (5), `api` (3) | `kashierHash` (`fep`; guides also send `Authorization` [20]), `secretKey` (`api`) |
| 5 | Installments | 2 | `/merchant` | `api` (2) | None (`mid` query param) |
| 6 | Payouts | 12 | `/v2` (10), `/v3` (2) | `api` (10), `fep` (2) | `secretKey` (IPv4 allow-list mandatory on Transfers Read & Write [3]) |
| 7 | Beneficiaries | 7 | `/v2` | `api` (7) | `secretKey` (`type=beneficiary`; IPv4 allow-list mandatory on Read & Write [3]) |
| 8 | Customers | 11 | `/v2` | `api` (11) | `secretKey` |
| 9 | Payment links | 13 | `/v2` | `api` (13) | `secretKey` |
| 10 | Payment pages | 12 | `/v2` | `api` (12) | `secretKey` |
| 11 | Balance and accounts | 14 | `/v2` | `api` (14) | `secretKey` |
| 12 | Settlement reporting | 6 | `/v2` (1), `/v3` (5) | `api` (6) | `secretKey` (**live mode only**) |
| 13 | Bulk batches | 11 | `/v2` | `api` (11) | `secretKey` |
| 14 | Constants | 5 | `/v2` | `api` (5) | None (public cacheable) |
| 15 | Fees and discounts | 2 | `/v2` | `api` (2) | `secretKey` |
| 16 | Instant settlement | 7 | `/v3` | `api` (7) | `secretKey` (feature-flagged) |
| 17 | POS terminals | 9 | `/v3` | `api` (9) | `secretKey` (+ `Kashier-Hash` on `/pos/qr`) |
| 18 | Terminals | 4 | `/v2` | `api` (4) | `secretKey` |
| 19 | Products | 10 | `/v2` | `api` (10) | `secretKey` |
| 20 | Categories | 5 | `/v2` | `api` (5) | `secretKey` |
| 21 | Webhooks | 9 | `/v2` | `api` (9) | `secretKey` |
| | **Total** | **159** | **116 `/v2`, 41 `/v3`, 2 `/merchant`** | **151 `api`, 8 `fep`** | **145 `secretKey`, 7 public, 5 `kashierHash`, 1 dual-key, 1 `secretKey`+hash** |

### 2.2 Multi-Host Routing Matrix

Host selection **cannot** be inferred from `/v2` vs. `/v3` (33 of 41 `/v3` ops run on `api.kashier.io`, not `fep.kashier.io`) [2]. The SDK transport layer must encode host routing as per-endpoint metadata:

| Host Role | Test Host | Live Host | Routed Operations |
| :--- | :--- | :--- | :--- |
| **Core / Dashboard API (`api`)** | `https://test-api.kashier.io` | `https://api.kashier.io` | **151 OpenAPI ops** (all `/v2/*`, `/merchant/*`, Payment Sessions, `/v3/payment/*`, POS, Settlements, Instant Settlement) + docs-only `/v3/payment/exchange-rate`, `/v3/payment/bulk-charge*`, `POST/PUT /v2/account*`, `GET /v2/balance/records/:id` [2][12][19] |
| **Front-End Processor (`fep`)** | `https://test-fep.kashier.io` | `https://fep.kashier.io` | **Exact 8 OpenAPI ops:** `PUT /v3/orders/{orderId}`, `POST /v3/orders`, `GET /v3/cards/customer`, `POST /v3/cards/tokens`, `GET/DELETE /v3/cards/tokens/{token}`, `POST /v3/transfers/single`, `POST /v3/transfers/batch` — plus docs-only Direct API payment rails on `POST/PUT /v3/orders` [2][12] |
| **Hosted Checkout / Web SDK** | `https://payments.kashier.io` | `https://payments.kashier.io` | Same hostname in both modes; mode travels via `?mode=test` / `?mode=live` on `sessionUrl` [2][11] |
| **3DS Redirect Host** | `https://checkout.kashier.io` | `https://checkout.kashier.io` *(confirm live equivalent with Kashier)* | Direct API 3DS challenge iframe (`/3dsRedirect/<orderId>`) [2] |

### 2.3 Legacy / Deprecated vs. Current Recommendations

- **Retired:** Legacy query-string HPP (`checkout.kashier.io` query URLs) and `kashier-checkout.js` are completely removed from `openapi.yaml` and `llms.txt` (legacy doc paths return `404`); **Payment Sessions v3** is the sole official hosted/iframe checkout flow [11].
- **Deprecated field:** Only one schema property (`allowFawry` in `/merchant/installments/banks/plans`) is prose-deprecated ("No longer supported"); Fawry is unsupported [12].
- **Active dual surfaces (not deprecated):**
  - Order mutations exist on both `PUT fep/v3/orders/{orderId}` (guide-canonical) and dedicated `PUT api/v3/payment/{refund|void|capture|reversal}/{orderId}` [14].
  - Token management intentionally splits customer checkout (`/v3/cards/*` on `fep` with `Kashier-Hash`; official guides also send `Authorization` [20]) from merchant-wide governance/audit (`/v3/payment/tokenization/tokens*` on `api` with `secretKey`) [16].
- **Envelope & pagination reality:** Kashier has **no universal response envelope** (mixes `{ body }`, `{ data }`, `{ response }`, flat objects, and raw arrays like `GET /v2/webhooks`) and **5 distinct pagination shapes** across v2/v3 [1]. List endpoints enforce **strict query-string validation** — any unrecognized query parameter returns HTTP `400` [10].

---

## 3. Dimension 2 — Auth, Signing, Webhooks & Security

*(Dimension stopping condition: **Coverage** — all 4 credential roles, 4 HMAC schemes + test vectors, webhook rules, rate limits, idempotency, and error shapes verified.)*

### 3.1 Four-Credential Taxonomy & Secret Key Governance

| Credential | Format | Where Used | Mode-Scoped? | Key Rules |
| :--- | :--- | :--- | :---: | :--- |
| **Merchant ID (`merchantId`)** | `MID-XXXXX-XXX` | Request bodies, query params (`mid`/`merchantId`), hash paths | Shared account ID | `authmerchantid` header unnecessary with Secret Key [3]. |
| **Secret Key (`secretKey`)** | New: `ksk_test_...` / `ksk_live_...` (legacy keys unprefixed) | HTTP header **`Authorization: <SECRET_KEY>` (RAW — NO `Bearer` prefix!)** | **Yes** | Shown once on creation; 16 independent Read/Write permission modules; supports 24h-overlap rolling, Cairo-midnight expiry, and **exact public IPv4 allow-lists** (max 50, no CIDR/IPv6; **mandatory** for Transfers & Beneficiaries) [3]. |
| **Payment API Key (`paymentApiKey`)** | Unprefixed string | (1) `api-key` header on `POST /v3/payment/sessions` **only** [4]; (2) HMAC secret for `Kashier-Hash`, redirect callbacks, and payment webhooks [5][6][7] | **Yes** | Deletion invalidates immediately (no overlap rolling). Never confuse with Secret Key [3]. |
| **Transfer API Key (`transferApiKey`)** | Dashboard API key **literally named `transfer`** | Local HMAC secret for **payout/transfer webhooks only** | **Yes** | Mandatory prerequisite — if missing, Kashier silently suppresses all payout webhooks [8]. |

### 3.2 All Four Incompatible HMAC-SHA256 Schemes (Verified Bit-for-Bit)

Every Kashier signature is **HMAC-SHA256 lowercase hex (64 chars)**, but canonicalization differs across all four contexts:

| Context | Signature Carrier | HMAC Key | Canonicalization Rules | Verified Pitfalls |
| :--- | :--- | :--- | :--- | :--- |
| **1. Request Hash** (`Order` / `3DS` / `Tokenization`) | `Kashier-Hash` header | `paymentApiKey` | Unencoded literal paths:<br>• Order: `/?payment={mid}.{ref}.{amount}.{currency}[.{customerRef}]`<br>• 3DS resume: `/?payment={mid}.{kashierOrderId}`<br>• Token: `/?tokenization={mid}.{customerRef}` [5] | Exact `amount` string must match payload (`"20"` != `"20.00"`). Official vector `606a8a13...` matched bit-for-bit [5]. |
| **2. Redirect URL Callback** | Query param `signature` | `paymentApiKey` | Fixed non-alphabetical 10-field order (`paymentStatus`, `cardDataToken`, `maskedCard`, `merchantOrderId`, `orderId`, `cardBrand`, `orderReference`, `transactionId`, `amount`, `currency`), excludes `signature` & `mode`, unencoded, **absent fields MUST serialize as literal `"null"`** [6]. | **Confirmed Kashier JS doc bug:** Official Node snippet omits `?? 'null'` (emits `"undefined"`), contradicting its own prose and PHP/Python/C# snippets [6]. |
| **3. Payment / Transaction Webhook** | Header `x-kashier-signature` (ignore `data.hash`) | `paymentApiKey` | Sort `data.signatureKeys` **alphabetically (ASCII)**; **RFC 3986 percent-encode VALUES ONLY** (`%20`, `%7C`, escape `!'()*`); join `k=v` with `&` [7]. | **Never use `URLSearchParams`** (emits `+` for spaces, breaking `channel: "online \| e-commerce"`). **Mandatory integrity guard:** reject if `status`, `amount`, `currency`, or `merchantOrderId` are absent from `signatureKeys`. Official vector `9610477b...` matched bit-for-bit [7]. |
| **4. Payout / Transfer Webhook** | Header `x-kashier-signature` | `transferApiKey` (key named `transfer`) | Flat top-level object (no `{ event, data }`). Iterate `payload.signatureKeys` in **EXACT array order (DO NOT SORT)**, **NO URL-encoding** (`k=v&...`) [8]. | Single webhook subscribed to both tx + transfer events requires payload-shape dispatch + dual keys. `TRANSFERRED` with `openForReturn: true` is **not final** [8]. |

### 3.3 Webhook Management, Rate Limits, Idempotency & Error Envelopes

- **Webhook Management (`/v2/webhooks`, 9 endpoints):** Max **5 webhooks per mode** (5 `test`, 5 `live`), HTTPS-only, supports custom headers, delivery logs (`records/transaction`, `records/transfer`), replay (`resend`, rate-limited `429`), and signed test events (`/test`) [9].
  - **Critical traps:** Event subscription is **exact-match** — subscribing to `refund` does **not** deliver `partial_refund`; failed payments still emit `event: "pay"` with `data.status: "FAILURE"` (branch on `data.status`, not `event`); both HTTP **`200`** and **`409 Conflict`** acknowledge delivery (dedupe on `(transactionId, status)`) [9].
- **Rate Limits:** **Zero numeric quotas and zero rate-limit headers** are published anywhere (only `resendWebhookRecord` declares `429` in OpenAPI); official docs simply instruct clients to back off on `429` and `5xx` [10].
- **Idempotency:** **No `Idempotency-Key` header exists** on any endpoint [10]. Deduplication relies on domain keys (`merchantTransferId` uniqueness on payouts, unique `order` reference on sessions, HTTP `409 DUPLICATE_KEY_ERROR` on dashboard creates). **Architectural rule:** Never auto-retry non-idempotent financial `POST`/`PUT` writes on timeout/`5xx` by default; auto-retry `GET` reads safely and surface reconciliation helpers [10].
- **Error Envelopes (8+ distinct JSON shapes):** Branch on **HTTP status code first** (never assume `status: "FAILURE"`). Observed shapes include `ErrorEnvelope` (`{ error: { cause }, messages: { en, ar }, status }`), `InputValidationError` (`{ more_info: [...] }`), `MessageError` (`{ message }`), `AuthorizationError` (`{ error, message }`), `DuplicateKeyError` (`{ status: 409, message, code: "DUPLICATE_KEY_ERROR" }` — numeric `status`!), plus domain-specific envelopes for Tokenization, Instant Settlement, and POS, alongside **~94 payment reason codes** across 5 categories [10].

---

## 4. Dimension 3 — Checkout, Sessions, HPP/iFrame & Payment Methods

*(Dimension stopping condition: **Coverage** — Payment Sessions v3 schema, iframe protocol, Direct API rails, payment method matrix, and currency/Apple Pay/Connected Account rules verified.)*

### 4.1 Payment Sessions v3 (`POST /v3/payment/sessions`)

Payment Sessions v3 is the authoritative, minimal-PCI checkout API [11]:
- **Auth asymmetry:** `POST /v3/payment/sessions` requires **both** `Authorization` (`secretKey`) AND `api-key` (`paymentApiKey`), whereas `GET /v3/payment/sessions` and `GET /v3/payment/sessions/{sessionId}/payment` require `Authorization` only [4].
- **Key options:** `amount` (numeric string), `currency` (`'EGP' | 'USD' | 'GBP' | 'EUR'`), `order`, `merchantId`, `expireAt` (ISO 8601), `maxFailureAttempts`, `display` (`'en' | 'ar'`), `merchantRedirect`, `failureRedirect`, `redirectMethod`, `serverWebhook`, `allowedMethods` (default `"card, bank_installments, wallet, bnpl"`, supports bracket filters like `bnpl[valu]` and `bank_installments[qnb]`), `defaultMethod` (`"bank_installments,NBE"`), `brandColor`, `iframeBackgroundColor`, `metaData.displayNotes`, `manualCapture`, `saveCard` (`'optional' | 'forced'`), `retrieveSavedCard`, `interactionSource`, `enable3DS`, `currencyConversionDefault` (151 display-only ISO 4217 codes), and `connectedAccount` [11][12].
- **Response & lifecycle:** Returns flat `{ _id, sessionUrl, status, history, ... }` with a **14-value `SessionStatus` enum** (`CREATED`, `OPENED`, `PENDING`, `ABANDONED`, `PAID`, `FAILED`, `EXPIRED`, `AUTHORIZED`, `REFUNDED`, `PARTIALLY_REFUNDED`, `REFUND_PENDING`, `VOIDED`, `REVERSED`, `REJECTED`) [11]. `GET .../{sessionId}/payment` wraps in `{ message, data }` and uses literal `"NA"` sentinels for absent fields (`orderId`, `rfsDate`, `lastTransactionType`, `issuerAuthorizationCode`) [11].
- **HPP vs. iFrame:** Redirect to `sessionUrl` or embed in `<iframe src={sessionUrl}>` listening strictly on `e.origin === 'https://payments.kashier.io'` (`contentLoaded`, `paymentSuccess`, `urlRedirection` where host must redirect, `closeIframe`, `merchantStoreRedirect`). Never treat client `paymentSuccess` as settlement — confirm server-side [11].
- **No `feeModel` param:** Customer-borne processing fees are account-configured and previewed via `GET /v2/payment-fees/calculate` [1].

### 4.2 Master Payment Methods & Special Rails Matrix

| Payment Method | Sessions `allowedMethods` | Direct API `paymentMethod.type` | Charge Currencies | Key Rules & Gotchas |
| :--- | :--- | :--- | :--- | :--- |
| **Cards (Visa / Mastercard)** | `card` | `CARD` | `EGP`, `USD`, `GBP`, `EUR` | 3DS on by default (`paymentMethod.card.enable3DS` + mandatory `newPaymentUI: true` in Direct API); supports auth/capture, refund, void, tokenization, recurring [12]. |
| **Meeza** | `card` *(never `meeza`)* | `CARD` *(never `meeza`)* | `EGP` | Identified post-payment by `cardBrand: "MEEZA"`. **Blocked on recurring/subscriptions** (`MEEZA_NOT_ALLOWED`) [12]. |
| **Apple Pay** | Auto on HPP (`sessionUrl`) | `card.applePay = { token }` or `payments.kashier.io/kashier-sdk.js` | Card currencies | Hosted HPP uses Kashier certs automatically; iOS apps require merchant's own Apple Merchant ID + EC P-256 cert. **Google Pay is unsupported** [12]. |
| **Mobile Wallets** | `wallet` | `wallet` | `EGP` | Direct API uses `INITIATE_R2P` + polling `PUT` `RECONCILE_WALLET`; error **`k_5`** is terminal (unregistered number) [12][13]. |
| **Bank Installments** | `bank_installments` / `bank_installments[<abbr>]` | `CARD` + `installments.planId` | **`EGP` only** | 3-step lookup via `/merchant/installments/banks/plans` (wire typo **`minimunInstallmentAmount`**!) -> `/merchant/installments/plans` (`fiId` XOR `cardBin`) -> pay [12]. |
| **Standalone BNPL (7)** | `bnpl` / `bnpl[valu]` | `valu`, `octo`, `souhoola`, `contact`, `mogo`, `tru`, `forsa` | `EGP` | Account-enabled; separate from bank installments (`installments.planId`) [12]. |
| **InstaPay** | Not in default sessions | `instapay` | `EGP` | Docs-only (absent from `openapi.yaml`): `GENERATE_QR`, `INITIATE_R2P`, `REFUND`, `CANCEL`, `TRANSACTION_FORCE_CLOSURE`; 5-digit error codes; **no auth/capture or recurring** [12]. |
| **Kiosk & Cash** | Not in default sessions | `BASATA`, `aman`, `cash` | `EGP` | Docs-only (absent from `openapi.yaml`). Basata `00`/`SUCCESS` = code generated (`INITIATED`), not paid; Aman uses 5-step OTP flow; Cash is offline mark-as-paid [12]. |
| **Fawry** | **UNSUPPORTED** | N/A | N/A | Prose-deprecated (`allowFawry`); do **not** expose as active payment method [12]. |

---

## 5. Dimension 4 — Orders, Tokenization, Links, Payouts & Extended Capabilities

*(Dimension stopping condition: **Coverage** — all order mutations, recurring/tokenization paths, links/pages/customers/catalog, payouts/beneficiaries/balance/settlement, split-payment status, and POS scope verified.)*

### 5.1 Order Reconciliation & Mutations

- **Canonical Reconciliation (`GET api/v3/payment/orders`):** Requires `search` (partial match on `merchantOrderId`), returns full order + every transaction attempt. **Returns HTTP `200` even for declined payments** — callers must inspect order/tx status and **`response.reconcilation`** (wire misspelling with single `i`!) [13].
- **Order Mutations:** Exposed on both **guide-canonical** `PUT fep/v3/orders/{orderId}` (`apiOperation`: `REFUND` | `VOID` | `CAPTURE` | `REVERSAL` — note `openapi.yaml`'s `updateOrder` `oneOf` omits `ReversalRequest`, declaring `REVERSAL` only on the dedicated path [20]) and dedicated `PUT api/v3/payment/{refund|void|capture|reversal}/{orderId}` (raw `Authorization: secretKey`, `Transactions: Write`) [14]:
  - **Refund:** Full or partial (`transaction.amount`, `targetTransactionId?`, `reason?`); debits **available** Kashier balance only; use post-settlement [14].
  - **Void:** Full or partial pre-settlement cancellation; **also acts as Authorization Release** (no separate release operation) [14].
  - **Capture:** Full or partial capture of an authorized hold (`manualCapture: true`); holds expire in **7 or 30 days** depending on merchant config; pass `autoVoid: true` on partial capture to release the remainder [14].
  - **Reversal:** Rail-level undo strictly for **POS and BNPL** (online cards use Void/Refund) [14].

### 5.2 Card Tokenization & Recurring (CIT / MIT)

- **No Native Subscriptions API:** Confirmed explicitly — merchants own the billing schedule and charge saved card tokens on `POST fep/v3/orders` [15].
- **3 Card-Saving Paths:** (a) Payment Session (`saveCard: "optional" | "forced"`, plus `interactionSource: "RECURRING"` + `agreement` for recurring — token arrives on webhook); (b) Direct API `POST fep/v3/orders` (`card.save: true`); (c) Standalone `POST fep/v3/cards/tokens` (`createToken`, OpenAPI-only, PCI-scoped) [15][16].
- **CIT vs. MIT Charging (`POST fep/v3/orders`, `Kashier-Hash` with `.{customerReference}`):**
  - **CIT (Checkout):** `interactionSource: "ECOMMERCE"`, mandatory `paymentMethod.card.securityCode` (CVV) + 3DS. **`ccvToken` does NOT exist** in Kashier v3 [15].
  - **MIT (MOTO vs. Recurring):** `MOTO` uses `cardToken` + `enable3DS: false` without CVV or an agreement; recurring MIT adds `card.agreement.id` + `enable3DS: false` without CVV (`CONTAUTH` in `recurring.md` vs. `RECURRING` in `pay-with-token.md` — sandbox probe needed [20]) [15].
- **Dual Token Management Surfaces:** Checkout per-customer routes on `fep` (`/v3/cards/*`, `Kashier-Hash` in OpenAPI; official guides also send `Authorization` [20]) vs. merchant-wide audit/export/delete on `api` (`/v3/payment/tokenization/tokens*`, `secretKey`) [16].

### 5.3 Payment Links (Invoicing), Pages, Customers, Catalog & Batches

All live on `api.kashier.io` with `Authorization: secretKey`:
- **Payment Links (`/v2/payment-link`, 13 ops) = Kashier's Invoicing Layer:** No standalone `/invoices` API exists [17]. Supports `FIXED_AMOUNT` and `ITEMIZED` invoices (`invoiceItems`, `extraFees`, `dueDate`, `PAID`/`UNPAID`/`OVERDUE`/`EXPIRED`), sharing (`email`/`sms`), create-and-share, statistics, events, virtual currencies (`USD_VIRTUAL`, `EUR_VIRTUAL`, `GBP_VIRTUAL`, `SAR_VIRTUAL`, `AED_VIRTUAL` — verified uniform underscore format across OpenAPI and docs!), and 2-step XLSX import (`/v2/paymentRequest/import` -> `/saveInvoice`) [17].
- **Connected Dashboard Domains:** Customers (`/v2/customers`, `C-...` IDs, 11 ops), Payment Pages (`/v2/paymentPage`, `PP-...` regular/product pages, 12 ops), Products & Categories (`/v2/products`, `/v2/category`, 15 ops), and Bulk Billing Batches (`/v2/batch*`, 11 ops) [1][17].

### 5.4 Payouts, Beneficiaries, Balance, Settlement, Marketplace & POS

- **Payouts (12 ops):** Split across `api` (reads, `fee-inquiry`, `merchant-transfer-id`, schedulers, batch reads) and `fep` (`POST /v3/transfers/single`, `POST /v3/transfers/batch`) with **mandatory IPv4 allow-list** on any Transfers key (Read or Write) [3][18]. Supports `wallet`, `card`, `bank`, and `instant wallet` [18].
- **Beneficiaries (7 ops, `/v2/parties`):** Requires `type=beneficiary` on **every call** and **mandatory IPv4 allow-list** on any Beneficiaries key (Read or Write) [3][18]. Notable DX quirks: `customerId` is `B-...` but **`_id`** is used as `partyId`; input takes `method` while output returns `transferMethod`; list wraps in `body.customers`; immediate pay after create can hit `PARTY_NOT_FOUND` (use `saveBeneficiary: true` on `POST /v3/transfers/single`) [18].
- **Balance, Settlement & Instant Settlement:** 14 read-only OpenAPI balance/hold routes (+ 4 docs-only account write & ledger routes absent from OpenAPI [19]); Settlement Reporting (6 ops) is **strictly live-mode only** (`403` in test) [19]; Instant Settlement (7 ops) is feature-flagged [19].
- **No Native Split Payments:** Zero multi-party split or platform-commission endpoints exist; **Connected Accounts** (`connectedAccount`) lets a platform collect on behalf of **one** authorized live Kashier merchant, while marketplace splits require collecting + disbursing via Payouts [17].
- **POS & Terminals (13 REST ops + Android `.aar`):** Self-contained card-present vertical (`/v3/payment/pos/*`, `/v2/terminals/*`), ideal for a dedicated optional subpath `kashier-sdk/pos` in v1.x [19].

---

## 6. Dimension 5 — Integration Reality, Sandbox Gotchas & Ecosystem Health

*(Dimension stopping condition: **Coverage** — GitHub/npm ecosystem audited, official sandbox/live traps verified, and 2026 Web Crypto & SDK packaging benchmarks confirmed.)*

### 6.1 Ecosystem Health & Competitive Whitespace

Auditing all 19 public repos under `github.com/Kashier-payments` and the entire npm registry (`kashier` search = **7 packages total**) confirms a wide-open gap [21]:
- **Official Kashier JS/TS SDK:** **None.** `Kashier-payments/NodeJs-Checkout-Demo` (8 stars) was last pushed **`2022-12-11`** (~4 years stale, legacy HPP/iFrame); active 2026 official repos focus on WooCommerce/OpenCart plugins and native iOS Swift [21].
- **Community npm packages:** Only thin multi-gateway abstractions (`@sarrafjs/kashier` v0.2.1, 142 dl/30d; `egypt-pay` v1.0.1, 34 dl/30d) and one abandoned legacy wrapper (`kashier-gateway` v1.0.0 from `2024-01-15`, 33 dl/30d) [21]. **Zero dedicated, full-surface Kashier v3 TypeScript SDK exists.**

### 6.2 Real-World Sandbox, Go-Live & Production Traps

1. **Literal card expiry triggers (`testing.md`):** Sandbox matches expiry dates as literal strings (not calendar dates): `06/25` = `APPROVED`, `05/25` = `DECLINED`, `04/27` = `EXPIRED_CARD`, `08/28` = `TIMED_OUT`, `01/37` = `ACQUIRER_SYSTEM_ERROR`, `02/37` = `UNSPECIFIED_FAILURE`, **`05/37` = `UNKNOWN`** (rolls up to `INITIATED` — **never auto-retry without reconciliation or you risk double-charging**) [13].
2. **Misspelled `reconcilation` + `OK` on failure:** Wire field is literally `reconcilation` (one `i`), and `reconcilation: "OK"` means "reconciled and consistent" — **confirmed failures also return `reconcilation: "OK"`**. Safe check requires inspecting `status` AND `reconcilation` together [13].
3. **Live 2026 wallet redirect bug (`windegp/wind-cloudflare#64`):** Mobile wallet redirect `orderId` query param can contain Kashier's internal UUID instead of the merchant's order ID, breaking thank-you pages that key off `orderId` [22].
4. **Serverless / Edge IP allow-list outage trap:** Secret keys with Transfers or Beneficiaries permissions (Read or Write) **mandate** static public IPv4 allow-lists (no CIDR, no IPv6), and Kashier strongly recommends/commonly enforces them on live keys — flagging forgotten egress IPs as a top go-live outage cause [3]. Edge/serverless apps (Cloudflare Workers, Vercel) calling payouts or IP-restricted live keys require a static egress proxy.
5. **Payout sandbox masking trap:** Card payout tests require literal masked strings (`5123********2346`–`2349`) plus `cardToken` and `recipientBank` [18].
6. **Sandbox gaps:** Settlements never run in test mode (`403`); bank installments and kiosk payments may be untestable in sandbox [19].

### 6.3 Verified Runtime & npm Packaging Benchmarks (2026)

- **Timing-Safe Web Crypto (`crypto.subtle.verify`):** Global `crypto.subtle.importKey` + `crypto.subtle.verify("HMAC", ...)` works natively and in constant time across **Node 20+, Bun, Deno, and Cloudflare Workers** with **zero `node:crypto` imports**, while avoiding `timingSafeEqual`'s equal-byte-length runtime throw hazard [23]. Because `SubtleCrypto` is async, SDK signing/verification helpers should be `async` (`Promise<string>` / `Promise<boolean>` / `Promise<VerifiedEvent>`) with strict hex validation before decoding [23].
- **Dual ESM/CJS Packaging:** Both `resend@6.41.0` (`tsdown src/index.ts --format esm,cjs --dts`, paired `.d.mts`/`.d.cts` in conditional `exports`) and `stripe@23.2.0` target **`node >=20`** with dual ESM/CJS [24]. Using pure Web Standards (`fetch`, `crypto.subtle`, `TextEncoder`, `AbortSignal.timeout`) eliminates the need for separate `.node.js` vs. `.worker.js` bundles; validate packed tarballs in CI with `@arethetypeswrong/cli --pack .` [24].

---

## 7. Cross-Dimension Insights

1. **The "Four-Key, Dual-Host, Four-HMAC" Triangle makes a typed SDK essential — and prevents naive OpenAPI codegen:** Combining D1 (151 `api` vs. 8 `fep` routes), D2 (4 credentials + 4 incompatible HMAC canonicalizations + raw `Authorization` + 8+ error shapes), and D4/D5 (10+ docs-only endpoints + 5 spec-vs-doc contradictions) proves that auto-generating a client straight from `openapi.yaml` would ship broken recurring flows, broken redirect verification, broken payout webhooks, and missing Direct API / account routes [1][2][6][8][20]. Hand-crafted typed resource modules over a clean internal `HttpClient` + `KashierCrypto` layer is strictly superior.
2. **Idempotency absence + `UNKNOWN`/`INITIATED` + `reconcilation: "OK"` require a "Reconcile-First" Resilience Policy:** Because Kashier provides **no `Idempotency-Key` header** (D2) [10] and ambiguous upstream failures leave orders in `INITIATED` with `UNKNOWN` (D5) [13], a Stripe-style automatic retry loop on `POST`/`PUT` financial mutations would **actively cause double-charges**. Safe retries must default to `GET` reads only (plus opt-in `429` retry), paired with first-class reconciliation helpers (`orders.search`, `orders.isSafeToRetry`, `payouts.getByMerchantTransferId`).
3. **Edge-Compatibility vs. Static IPv4 Allow-Lists is a deployment nuance to document upfront:** While zero-dep `fetch` + `crypto.subtle` makes `kashier-sdk` 100% compatible with Cloudflare Workers and Bun/Elysia (D5) [23], Kashier's Secret Key IPv4 allow-list requirement (mandatory for Payouts/Beneficiaries and recommended on live keys, D2) [3] means multi-tenant SaaS apps running on dynamic-IP serverless platforms need a static egress proxy when enabling IP-restricted keys or payouts. Supporting an injectable custom `fetch` option in `new Kashier({ fetch })` handles proxies, testing, and custom instrumentation cleanly.

---

## 8. Recommendations — Feature Matrix & Proposed SDK Architecture

*(Downstream BMad bindings: feeds **PRD** (`bmad-agent-pm`), **Architecture Spine** & **Public API Design** (`bmad-agent-architect`), and **Epic Slicing** (`bmad-agent-po`).)*

### 8.1 Comprehensive Feature Matrix: Core MVP (v1.0) vs. Extended (v1.x)

*Confidence basis: High — grounded directly in verified `openapi.yaml` (159 ops) and official Kashier Markdown docs [1]–[19]; 5 contract-drift items flagged for pre-freeze sandbox probe [20].*

| Domain / Capability | Primary Endpoints & Hosts | Target Phase | Rationale & Notes |
| :--- | :--- | :---: | :--- |
| **Core Transport, Auth & Error Hierarchy** | Dual-host (`api`/`fep`), raw `Authorization`, `api-key`, `Kashier-Hash`, mode-vs-key-prefix guard, typed `KashierError` hierarchy, safe `GET` retries + timeouts | **Core MVP (v1.0)** | Foundation for every multi-tenant, runtime-agnostic call [2][3][10][23]. |
| **Crypto & Verification (`webhooks` / `crypto`)** | Order hash, 3DS resume hash, Tokenization hash, Redirect callback verification (fixes JS `'null'` bug), Payment webhook verification (RFC 3986 + signed-field guard), Payout webhook verification (`transferApiKey`, unsorted/raw), unified dispatcher | **Core MVP (v1.0)** | Highest security impact & top developer pain point [5][6][7][8][23]. |
| **Payment Sessions v3 (HPP / iFrame)** | `POST/GET /v3/payment/sessions`, `GET .../payment` (`api`), iframe `postMessage` typed event definitions | **Core MVP (v1.0)** | Official primary checkout path; supersedes retired legacy HPP [11]. |
| **Orders & Reconciliation** | `GET /v3/payment/orders`, `GET /v2/aggregator/transactions[/{id}]`, `GET /v3/payment/export`, `isSafeToRetry` helper for `reconcilation` + `status` | **Core MVP (v1.0)** | Canonical post-payment truth; prevents `UNKNOWN` double-charges & wallet UUID redirect bugs [13][22]. |
| **Order Mutations (Refund / Void / Capture / Reversal)** | `PUT fep/v3/orders/{orderId}` (default; verify dedicated `api/v3/payment/*` routes in sandbox) | **Core MVP (v1.0)** | Essential payment lifecycle operations [14]. |
| **Card Tokenization & Recurring (CIT / MIT)** | `POST fep/v3/orders` (Pay with Token), `/v3/cards/*` (`fep`), `/v3/payment/tokenization/tokens*` (`api`) | **Core MVP (v1.0)** | Only path to SaaS recurring billing (no native Subscriptions API) [15][16]. |
| **Webhook Management** | `/v2/webhooks*` (9 ops: CRUD, events catalog, tx/transfer delivery logs, resend, test) | **Core MVP (v1.0)** | Essential for programmatic multi-tenant SaaS onboarding & ops [9]. |
| **Payment Links (Invoicing) & Customers** | `/v2/payment-link*` (CRUD, share, re-share, create-and-share, stats, events, `USD_VIRTUAL`), `/v2/customers*` (CRUD, links, audit logs) | **Core MVP (v1.0)** | High-value core commerce & invoicing primitives (defer XLSX bulk imports to v1.1 if needed) [17]. |
| **Constants, Fees, Exchange Rate & Installment Reads** | `/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate`, `/merchant/installments/*` | **Core MVP (v1.0)** | Lightweight, high-DX read helpers (handles `minimunInstallmentAmount` typo) [12]. |
| **Payouts & Beneficiaries** | `/v2/transfers*`, `POST fep/v3/transfers/single\|batch`, schedulers, `/v2/parties` (`type=beneficiary` auto-injected) | **Extended (v1.1)** | High value for marketplaces/disbursements; requires IP allow-list & `transferApiKey` setup [18]. |
| **Balance, Accounts, Holds & Settlement Reporting** | `/v2/account*`, `/v2/balance/*`, `/v2/hold/*`, `/v3/payment/settlement/*` (live-only), `/v3/payment/instant-settlements/*` | **Extended (v1.2)** | Finance/reconciliation tier; settlements are live-only (fixture-tested) and instant settlement is feature-flagged [19]. |
| **Direct API Payment Rails** | Direct Card Form + 3DS, Wallet R2P + Reconcile (`k_5`), InstaPay, Kiosk/Cash (Basata, Aman, Cash), Standalone BNPL (7 providers), Apple Pay PassKit token | **Extended (v1.2)** | High PCI burden (card form) & docs-only routes absent from OpenAPI; needs dedicated sandbox verification [12]. |
| **Payment Pages, Products, Categories & Bulk Batches** | `/v2/paymentPage*` (12), `/v2/products*` (10), `/v2/category*` (5), `/v2/batch*` (11), XLSX bulk imports | **Extended (v1.3)** | No-code storefront & bulk-billing operations [1][17]. |
| **POS & Terminals (`kashier-sdk/pos`)** | `/v3/payment/pos/*` (9) + `/v2/terminals/*` (4) as optional tree-shakeable subpath export | **Extended (v1.4)** | Card-present hardware vertical; cleanly isolated via subpath export [19]. |
| **Legacy Query-String HPP / Fawry / Native Subscriptions / Split Payments** | N/A | **Out of Scope** | Retired (`HPP`, `Fawry`) or non-existent in Kashier's API [11][12][15][17]. |

### 8.2 Proposed SDK Architecture & Client API Design

*Confidence basis: High — aligns with verified Web Standard crypto/fetch support [23] and Resend/Stripe 2026 packaging standards [24].*

#### A. Instantiable Multi-Tenant Client API (Brief Examples)

```ts
import { Kashier, KashierApiError, KashierSignatureError } from 'kashier-sdk';

// 1. Multi-tenant instantiation (zero global state, zero process.env reads)
const kashier = new Kashier({
  merchantId: tenant.kashierMerchantId,       // 'MID-XXXXX-XXX'
  secretKey: tenant.kashierSecretKey,         // 'ksk_test_...' | 'ksk_live_...'
  paymentApiKey: tenant.kashierPaymentApiKey, // Payment API Key (sessions, hashes, payment webhooks)
  transferApiKey: tenant.kashierTransferKey,  // Optional: API key literally named 'transfer' (payout webhooks)
  mode: 'test',                               // 'test' | 'live' — validated against ksk_test_/ksk_live_ prefix!
  timeoutMs: 15_000,                          // Default request timeout via AbortSignal.timeout
  maxRetries: 2,                              // Safe GET-only exponential backoff w/ jitter on 429/5xx
  fetch: customFetch,                         // Optional: proxy / instrumentation / test mock
});

// 2. Create Payment Session (automatically routes to test-api.kashier.io + sends Authorization & api-key)
const session = await kashier.sessions.create({
  amount: '250.00',
  currency: 'EGP',
  order: 'ORD-2026-0042',
  display: 'en',
  expireAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  maxFailureAttempts: 3,
  merchantRedirect: 'https://app.example.com/checkout/return',
  allowedMethods: ['card', 'wallet', 'bnpl[valu]'], // Typed helper serialized to comma-separated string
});

// 3. Reconcile & Refund (auto-routes search -> api, refund -> fep)
const { data: orders } = await kashier.orders.search({ search: 'ORD-2026-0042' });
await kashier.orders.refund(orders[0].kashierOrderId, { amount: 100, reason: 'Partial return' });

// 4. Timing-safe Webhook & Redirect Verification (Web Crypto crypto.subtle — works on Bun/Node/Edge)
const event = await kashier.webhooks.verifyAndParse({
  rawBody: await request.text(),
  signature: request.headers.get('x-kashier-signature'),
  requiredSignedFields: ['status', 'amount', 'currency', 'merchantOrderId'],
});
// Works standalone too without instantiating a full client:
// import { verifyPaymentWebhook, verifyPayoutWebhook, verifyRedirectSignature } from 'kashier-sdk/webhooks';
```

#### B. Typed Error Hierarchy

```text
KashierError (base — extends Error, redacts secretKey/apiKey on serialization)
├── KashierConfigError         (mode/key-prefix mismatch, missing required credential for op)
├── KashierNetworkError        (fetch failure, DNS/connection reset, exposes cause)
├── KashierTimeoutError        (AbortError / request timeout)
├── KashierSignatureError      (invalid HMAC, malformed hex, missing required signatureKeys field)
└── KashierApiError            (any non-2xx HTTP response; normalizes all 8+ Kashier envelopes)
    ├── KashierAuthError       (401/403 — invalid/expired/revoked key, missing permission, IP not allow-listed, live-only in test)
    ├── KashierValidationError (400/422 — more_info[], unknown query param, invalid field)
    ├── KashierNotFoundError   (404)
    ├── KashierConflictError   (409 — DUPLICATE_KEY_ERROR, safe duplicate handling)
    ├── KashierRateLimitError  (429 — exposes retryAfterMs if header present)
    └── KashierServerError     (5xx)
```
Every `KashierApiError` exposes `httpStatus`, `message` (normalized `messages.en ?? message ?? error ?? more_info[0].message`), `messages?: { en?: string; ar?: string }`, `code`, `cause`, `moreInfo`, `endpoint`, and `rawBody` for Kashier support diagnostics [10].

#### C. Proposed Directory Structure & Subpath Exports

```text
kashier-sdk/
├── src/
│   ├── index.ts                 # Public entry: Kashier client, errors, core types
│   ├── client.ts                # Instantiable Kashier class wiring resources & config
│   ├── core/
│   │   ├── http.ts              # Web Standard fetch transport, per-op api/fep host routing, safe retries, timeout
│   │   ├── auth.ts              # Header builders (raw Authorization, api-key, Kashier-Hash) + prefix guard
│   │   ├── crypto.ts            # Pure Web Crypto (crypto.subtle) HMAC-SHA256 sign/verify + strict hex utils
│   │   └── errors.ts            # Typed KashierError hierarchy + 8-shape envelope normalizer
│   ├── webhooks/
│   │   ├── index.ts             # Subpath export: kashier-sdk/webhooks (tree-shakeable edge handler use)
│   │   ├── verify-payment.ts    # Sorted signatureKeys + strict RFC 3986 + signed-field guard
│   │   ├── verify-payout.ts     # transferApiKey + unsorted/raw signatureKeys + openForReturn helper
│   │   ├── verify-redirect.ts   # Fixed 10-field order + literal 'null' fallback
│   │   └── types.ts             # Discriminated union webhook event types
│   ├── resources/
│   │   ├── sessions.ts          # v1.0: Payment Sessions v3 + iframe postMessage types
│   │   ├── orders.ts            # v1.0: searchOrders, transactions, refund/void/capture/reversal, reconcilation helper
│   │   ├── tokens.ts            # v1.0: payWithToken (CIT/MIT), customer /v3/cards/*, admin /v3/payment/tokenization/*
│   │   ├── webhooks.ts          # v1.0: /v2/webhooks management CRUD, events, records, resend, test
│   │   ├── payment-links.ts     # v1.0: /v2/payment-link CRUD, share, stats, itemized invoices, USD_VIRTUAL
│   │   ├── customers.ts         # v1.0: /v2/customers CRUD & links
│   │   ├── reference.ts         # v1.0: constants, fee calculator, discounts, exchange-rate, installment lookup
│   │   ├── payouts.ts           # v1.1: transfers + beneficiaries (auto-injects type=beneficiary)
│   │   ├── accounts.ts          # v1.2: balances, holds, settlements, instant-settlement
│   │   ├── direct-api.ts        # v1.2: raw card/3DS, wallet R2P, InstaPay, kiosk/cash, BNPL
│   │   ├── payment-pages.ts     # v1.3: /v2/paymentPage CRUD, share, payments, exports
│   │   ├── products.ts          # v1.3: /v2/products + /v2/category catalog management
│   │   ├── batches.ts           # v1.3: /v2/batch* bulk-billing & XLSX imports
│   │   └── pos.ts               # v1.4: subpath export kashier-sdk/pos
│   └── types/                   # Strict domain types (currencies, methods, reason codes, pagination)
├── test/
│   ├── unit/                    # Crypto vectors (606a8a13..., 9610477b...), error normalization, host routing, retry safety
│   ├── contract/                # Recorded JSON fixtures from Kashier sandbox covering all envelopes & wire typos
│   └── integration/             # Opt-in live sandbox suite (gated on KASHIER_TEST_* env vars in test runner only)
├── tsdown.config.ts             # Dual ESM/CJS + .d.mts/.d.cts + subpath exports
└── package.json                 # engines: node >= 20, zero runtime deps, attw + publint CI checks
```

#### D. Recommended Bun / TypeScript Tooling & Testing Strategy

- **Runtime & dev tooling:** Bun (`bun test`, `bun run`, strict `tsconfig.json` with `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`), Biome for lint/format, and `tsdown` (`format: ['esm', 'cjs']`, `dts: true`, `sourcemap: true`) for npm builds [24].
- **Package verification CI gates:** `attw --pack .` (`@arethetypeswrong/cli`) [24] + `publint` + zero-`node:*` import check (ensuring Cloudflare Workers compatibility without `nodejs_compat`) + runtime smoke tests in Node 20+, Bun, and `workerd`/Miniflare.
- **3-tier testing strategy:** (1) **Unit tests** (offline, deterministic — official HMAC vectors, redirect `'null'` edge cases, RFC 3986 `%20`/`%7C`, 8 error envelopes, safe retry guards); (2) **Contract fixture tests** (sanitized sandbox payloads + live-only settlement fixtures validating strict types and wire typos like `reconcilation` & `minimunInstallmentAmount`); (3) **Opt-in Sandbox Integration tests** (exercising test cards `06/25`, `04/27`, `05/37`, wallet `01010101010`/`k_5`, and payout test recipients).

---

## 9. Open Questions (Sandbox Probes Required Before v1.0 Freeze)

All 5 spec-vs-doc contract drifts (`[20]`, status: **disputed**) and 3 undocumented operational limits should be resolved with a 15-minute live probe script against `test-api.kashier.io` and `test-fep.kashier.io` using a test merchant account:

1. **`connectedAccount` wire type on `POST /v3/payment/sessions`:** Does the server expect `"MID-..."` (`openapi.yaml`), `{ "merchantId": "MID-..." }` (`connected-accounts.md` & `PayWithTokenRequest`), or both? [20]
2. **Checkout token auth headers (`GET /v3/cards/customer`, `DELETE /v3/cards/tokens/{token}`):** Does `test-fep.kashier.io` require `Authorization` + `Kashier-Hash` (guides) or `Kashier-Hash` alone (`openapi.yaml`), and is `merchantId` query param mandatory on `DELETE`? [20]
3. **Payment Session `customer`, `type`, `order` vs. `merchantOrderId`, `merchantRedirect` encoding, and `agreement`:** Verify whether omitting `customer` succeeds when `saveCard` is absent, accepted values of `type` (`"external"` vs. `"one-time"`), raw vs. URL-encoded `merchantRedirect`, and recurring `agreement` / `interactionSource: "RECURRING"` fields [20].
4. **Pay-with-Token recurring & installment wire fields:** Verify `interactionSource: "CONTAUTH"` (`recurring.md`) vs. `"RECURRING"` (`pay-with-token.md`), `paymentMethod.card.agreement.id`, and whether `installments.planId` or OpenAPI typo `plandId` is accepted [20].
5. **Dedicated vs. Unified Order Mutations & Docs-only Routes:** Confirm whether `PUT api/v3/payment/{refund|void|capture|reversal}/{orderId}` behaves identically to `PUT fep/v3/orders/{orderId}` (including whether `PUT fep/v3/orders/{orderId}` accepts `REVERSAL` despite OpenAPI omitting `ReversalRequest`, and whether `autoVoid` / `targetTransactionId` work on both), whether `GET /v3/payment/sessions` supports pagination query params, and whether docs-only routes (`POST/PUT /v2/account*`, `GET /v2/balance/records/:id`) work with standard test secret keys [20].
6. **Undocumented operational limits:** Exact rate-limit thresholds/headers (e.g., whether `Retry-After` is emitted on `429`), webhook retry schedule/timeout window, and Kashier webhook sender IPs (confirm with Kashier support if merchants request IP allow-listing).

---

## 10. Source Appendix

| # | Claim / Finding Supported | Publisher | Pub Date | Accessed | Confidence |
| :-: | :--- | :--- | :--- | :--- | :--- |
| [1] | OpenAPI 3.1.0 inventory (159 ops, 132 paths, 21 tags, 174 schemas; 116 `/v2`, 41 `/v3`, 2 `/merchant`; 0 deprecated ops; envelopes & pagination) | [Kashier OpenAPI Spec](https://developers.kashier.io/openapi.yaml) | 2026-11 | 2026-11-29 | High (verified) |
| [2] | Multi-host routing split (151 `api.kashier.io` vs. 8 `fep.kashier.io`; shared `payments.kashier.io`; 3DS `checkout.kashier.io`) | [Kashier Going Live & OpenAPI](https://developers.kashier.io/docs/get-started/going-live.md) | 2026-11 | 2026-11-29 | High (verified) |
| [3] | Raw `Authorization` (no `Bearer`), `ksk_test_`/`ksk_live_` secret keys, 16 R/W permissions, IPv4 allow-lists (max 50, no CIDR/IPv6; mandatory for Transfers/Beneficiaries Read & Write), rolling/expiry | [Kashier Secret Keys Docs](https://developers.kashier.io/docs/get-started/secret-keys.md) | 2026-11 | 2026-11-29 | High (verified) |
| [4] | Per-endpoint auth matrix (`POST /v3/payment/sessions` dual-key; `POST /v3/payment/pos/qr` `secretKey` + `Kashier-Hash`; 7 public ops) | [Kashier API Keys & OpenAPI](https://developers.kashier.io/docs/get-started/api-keys.md) | 2026-11 | 2026-11-29 | High (verified) |
| [5] | Order, 3DS resume, and tokenization `Kashier-Hash` HMAC-SHA256 formulas + test vector `606a8a13...` | [Kashier Request Hashing Docs](https://developers.kashier.io/docs/direct-api/hashing.md) | 2026-11 | 2026-11-29 | High (verified) |
| [6] | Redirect callback 10-field signature order, literal `'null'` rule for absent params, and confirmed JS doc snippet bug | [Kashier Redirect Signature Docs](https://developers.kashier.io/docs/direct-api/hashing.md#signature) | 2026-11 | 2026-11-29 | High (verified) |
| [7] | Payment webhook `x-kashier-signature` (sorted `signatureKeys`, RFC 3986 value-only `%20`/`%7C`, Payment API Key, signed-field guard, vector `9610477b...`) | [Kashier Webhooks Docs](https://developers.kashier.io/docs/webhooks.md) | 2026-11 | 2026-11-29 | High (verified) |
| [8] | Payout webhook `x-kashier-signature` (`transfer` API key, unsorted, unencoded, 3-way prerequisite, `openForReturn: true` non-finality) | [Kashier Payouts Webhook Docs](https://developers.kashier.io/docs/payouts/webhook.md) | 2026-11 | 2026-11-29 | High (verified) |
| [9] | Managed webhooks `/v2/webhooks` (max 5/mode, HTTPS, exact-match events, `pay`/`FAILURE`, `200`/`409` ACK, delivery records & resend) | [Kashier Webhook Management Docs](https://developers.kashier.io/docs/webhooks/manage.md) | 2026-11 | 2026-11-29 | High (verified) |
| [10] | Unpublished numeric rate limits/headers, absence of `Idempotency-Key`, strict query validation (`400`), 8+ error envelopes, ~94 payment reason codes | [Kashier Rate Limits & Errors Docs](https://developers.kashier.io/docs/dashboard-api/error-responses.md) | 2026-11 | 2026-11-29 | High (verified) |
| [11] | Payment Sessions v3 contract (14 `SessionStatus` values, `NA` sentinels, iframe `postMessage` on `payments.kashier.io`, retired legacy query-string HPP) | [Kashier Payment Sessions Docs](https://developers.kashier.io/docs/accept-payments/payment-sessions.md) | 2026-11 | 2026-11-29 | High (verified) |
| [12] | Payment methods, 4 chargeable currencies + 151 display codes, Meeza `MEEZA_NOT_ALLOWED`, Apple Pay vs. no Google Pay, InstaPay, BNPL/Kiosk, Fawry unsupported, `minimunInstallmentAmount` | [Kashier Accept Payments & Direct API Docs](https://developers.kashier.io/docs/accept-payments.md) | 2026-11 | 2026-11-29 | High (verified) |
| [13] | Canonical order reconciliation (`GET /v3/payment/orders`, HTTP 200 on decline), wire typo `reconcilation` & `OK`-on-failure, literal test card expiry triggers (`05/37` `UNKNOWN`/`INITIATED`), wallet `k_5` | [Kashier Testing & Order Reconciliation Docs](https://developers.kashier.io/docs/get-started/testing.md) | 2026-11 | 2026-11-29 | High (verified) |
| [14] | Order mutations (`PUT fep/v3/orders/{orderId}` vs. `PUT api/v3/payment/{refund,void,capture,reversal}/{orderId}`), 7/30-day capture hold, `autoVoid`, POS/BNPL-only reversal | [Kashier Authorize & Capture / Refunds Docs](https://developers.kashier.io/docs/accept-payments/authorize-capture.md) | 2026-11 | 2026-11-29 | High (verified) |
| [15] | No native Subscriptions API; merchant-driven recurring via saved card tokens, CIT (`ECOMMERCE`+CVV+3DS) vs. MIT (`MOTO`/`CONTAUTH`), no `ccvToken` | [Kashier Recurring Payments Docs](https://developers.kashier.io/docs/accept-payments/recurring.md) | 2026-11 | 2026-11-29 | High (verified) |
| [16] | Dual token management split: checkout customer `/v3/cards/*` (`fep`, `Kashier-Hash`) vs. merchant audit `/v3/payment/tokenization/tokens*` (`api`, `secretKey`) | [Kashier Retrieve Tokens Docs](https://developers.kashier.io/docs/direct-api/retrieve-tokens.md) | 2026-11 | 2026-11-29 | High (verified) |
| [17] | No standalone Invoices API (itemized Payment Links + `USD_VIRTUAL`), no native Split Payments API (single-merchant `connectedAccount` only) | [Kashier Connected Accounts & Payment Links Docs](https://developers.kashier.io/docs/accept-payments/connected-accounts.md) | 2026-11 | 2026-11-29 | High (verified) |
| [18] | Payouts dual-host split & IPv4 allow-lists, sandbox masked card triggers, Beneficiaries (`/v2/parties`, `type=beneficiary`, `method`/`transferMethod`, `PARTY_NOT_FOUND` race) | [Kashier Payouts & Beneficiaries Docs](https://developers.kashier.io/docs/payouts.md) | 2026-11 | 2026-11-29 | High (verified) |
| [19] | Live-only Settlement Reporting (`403` in test), feature-flagged Instant Settlement, 13 POS/Terminal REST ops + Android `.aar` SDK | [Kashier Settlement & POS Docs](https://developers.kashier.io/docs/accept-payments/settlement.md) | 2026-11 | 2026-11-29 | High (verified) |
| [20] | Verified spec-vs-doc contract drifts (`connectedAccount`, `/v3/cards/*` auth, session `customer`/`type`/`agreement`, `CONTAUTH` vs. `RECURRING`, `plandId`, docs-only endpoints) | [Kashier Docs Index (llms.txt) vs. OpenAPI](https://developers.kashier.io/llms.txt) | 2026-11 | 2026-11-29 | Low (disputed — spec vs. docs) |
| [21] | Zero official Kashier JS/TS SDK (`NodeJs-Checkout-Demo` stale since `2022-12-11`; npm has 7 `kashier` hits total: `@sarrafjs/kashier`, `egypt-pay`, abandoned `kashier-gateway`) | [GitHub Kashier-payments & npm Registry](https://github.com/Kashier-payments) | 2026-11 | 2026-11-29 | High (verified) |
| [22] | Live 2026 production bug: mobile wallet redirect `orderId` returns Kashier's internal UUID instead of merchant's order ID | [GitHub windegp/wind-cloudflare PR #64](https://github.com/windegp/wind-cloudflare/pull/64) | 2026-11 | 2026-11-29 | Medium (verified single prod PR) |
| [23] | Global `crypto.subtle.verify` constant-time HMAC-SHA256 across Node 20+, Bun, and Cloudflare Workers without `node:crypto` or `timingSafeEqual` throw hazard | [Cloudflare Workers Web Crypto Docs](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) | 2026-11 | 2026-11-29 | High (verified) |
| [24] | 2026 TypeScript SDK packaging benchmarks (`resend@6.41.0` with `tsdown --format esm,cjs --dts`, `stripe@23.2.0`, `node >=20`, `@arethetypeswrong/cli`) | [Resend Node SDK package.json](https://github.com/resend/resend-node/blob/main/package.json) | 2026-11 | 2026-11-29 | High (verified) |

---

## 11. Staleness Map

*(Computed via `recon_kit.py staleness` against Technical Research Pack freshness windows: `version-compat` = 1 mo, `ecosystem` = 6 mo, `landscape` = 12 mo, `pattern` = 24 mo. Current stale count: **0**.)*

| Claim Class | Claims Covered | Freshness Window | Re-check Date | What to Re-verify |
| :--- | :--- | :---: | :---: | :--- |
| **`version-compat`** | `[1]`–`[20]` (20 claims) | <= 1 month | **2026-12-01** | Diff `https://developers.kashier.io/openapi.yaml` for new/changed endpoints, schema fixes for the 5 disputed spec-vs-doc drifts (`[20]`), and any published rate-limit or `Idempotency-Key` additions. |
| **`ecosystem`** | `[21]`–`[22]` (2 claims) | <= 6 months | **2027-05-01** | Check `github.com/Kashier-payments` and npm for any new official/community Kashier SDKs or fixes to wallet redirect `orderId` behavior. |
| **`pattern`** | `[23]`–`[24]` (2 claims) | <= 24 months | **2028-11-01** | Re-check Node LTS baseline, Web Crypto APIs, and `tsdown`/ESM-CJS packaging conventions. |

**Earliest scheduled re-check:** **`2026-12-01`** (use Deep Recon **Refresh** to re-diff `openapi.yaml` and resolve the 5 sandbox-probe drifts).
