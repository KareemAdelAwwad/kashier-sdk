# Landing-Time Verification Digest: D4 & D5 (Normal Spot-Check)

- **Verifier:** Fresh-Context Landing-Time Verifier
- **Targets Verified:** `digests/d4-r1-1.md` & `digests/d5-r1-1.md`
- **Primary Sources Checked This Run:**
  - `imports/openapi.yaml` (local granted import, exact line verification)
  - Live official Kashier Markdown docs (`https://developers.kashier.io/docs/accept-payments/{recurring,payment-links,connected-accounts,order-reconciliation,refunds,authorize-capture}.md`, `direct-api/pay-with-token.md`, `get-started/testing.md` — all HTTP 200 on 2026-11-29)
  - Live GitHub REST API (`https://api.github.com/orgs/Kashier-payments/repos?per_page=30&sort=updated`)
  - Live npm Registry API (`https://registry.npmjs.org/-/v1/search?text=kashier&size=25`)
  - Web Crypto runtime references (Node.js 20+, Bun, Cloudflare Workers, MDN via `search_web`)

---

## Summary Tally

| Claim ID | Topic | Status | Impact |
|---|---|---|---|
| **V1** | Absence of native Subscriptions API | `verified` | High — confirms Core/Extended scope |
| **V2** | Absence of standalone Invoices API (Payment Links serves as invoicing) | `verified` | High — confirms resource modeling |
| **V3** | Absence of native split-payments API (Connected Accounts = single-merchant on-behalf-of) | `verified` | High — confirms marketplace boundary |
| **V4** | CIT (`ECOMMERCE`+CVV+3DS) vs MIT (`MOTO`/`CONTAUTH`+`agreement.id`), no `ccvToken` | `verified` *(with Kashier doc-vs-doc caveat)* | High — recurring & token payment types |
| **V5** | OpenAPI drifts: `installments.plandId`, missing `autoVoid`, missing `targetTransactionId` on Refund, missing `agreement` on token/session requests | `verified` | Critical — prevents broken codegen types |
| **V6** | Claimed `USDVIRTUAL` vs `USD_VIRTUAL` discrepancy in `openapi.yaml` (D4 §6 #5 & D5 §1.1) | **`overturned`** | High — `openapi.yaml` and docs uniformly use `USD_VIRTUAL` (0 matches for `USDVIRTUAL`) |
| **V7** | `reconcilation` wire typo (single `i`) & `reconcilation: "OK"` on confirmed failures | `verified` | Critical — prevents silent `undefined` & false-paid bugs |
| **V8** | Zero official Kashier JS/TS SDK on `github.com/Kashier-payments` & npm | `verified` | High — confirms ecosystem gap |
| **V9** | Web Crypto `crypto.subtle.verify` across Node 20+, Bun, Cloudflare Workers | `verified` | High — confirms runtime-agnostic crypto |
| **V10** | Order mutations host split: `PUT /v3/payment/{refund\|void\|capture\|reversal}/{orderId}` (`api.kashier.io`) vs `PUT /v3/orders/{orderId}` (`fep.kashier.io`) | `verified` *(with routing recommendation)* | Critical — host routing & `ReversalRequest` drift |

---

## Detailed Claim Verifications

### V1 — Absence of Native Subscriptions API
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml`: `subscription` appears only twice across the entire spec — L10141 and L14331, both referring to `/v2/webhooks` event subscriptions. Zero `/subscriptions` or billing-plan paths exist.
  - `https://developers.kashier.io/docs/accept-payments/recurring.md` (HTTP 200): L12 explicitly states `<Callout title="There is no subscriptions API">`.
- **Recommended SDK Handling / Caveat:** Do not invent a `subscriptions` resource. Expose token saving (`paymentSessions.create` with `interactionSource: "RECURRING"` + `agreement`) and MIT token charging (`orders.payWithToken` / `tokens.charge`) cleanly, and document that billing cadence/scheduling is merchant-owned.

### V2 — Absence of Standalone Invoices API (Payment Links Layer)
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml`: All 12 occurrences of `invoice` are inside Payment Links (`invoiceItems` at L4052, L4072, L4276; `/v2/paymentRequest/saveInvoice` at L4707; `invoiceReferenceId` at L4769; `PaymentLinkInvoiceItem` at L11763) or payout scheduler prose (L5596). No `/invoices` resource exists.
  - `https://developers.kashier.io/docs/accept-payments/payment-links.md` (HTTP 200): L36 (`FIXED_AMOUNT, ITEMIZED`), L255 (`"invoiceReferenceId": "Abc_123456"`), L261 (`"invoiceItems": [...]`), L299–300 (`/v2/paymentRequest/saveInvoice`).
- **Recommended SDK Handling / Caveat:** Model invoicing under `paymentLinks` (supporting `paymentType: "FIXED_AMOUNT" | "ITEMIZED"`, `invoiceItems`, `invoiceReferenceId`, and bulk import/save) rather than creating a misleading top-level `invoices` namespace.

### V3 — Absence of Native Split-Payments API (Connected Accounts Only)
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml`: 0 matches for `split`, `submerchant`, or `marketplace`. `connectedAccount` appears 4 times (L986, L10973–10975 on `CreatePaymentSessionRequest` typed as `string`, and L11359–11364 on `PayWithTokenRequest` typed as `{ merchantId: string }`).
  - `https://developers.kashier.io/docs/accept-payments/connected-accounts.md` (HTTP 200, 27 lines total): L5 defines platform-to-connected-account payments on behalf of enabled Kashier merchants; L16–21 shows passing a single `"connectedAccount": { "merchantId": "MID-XXXXX-XXX" }` on Payment Sessions; L26 notes both platform and sub-merchant view transactions in Merchant Portal. No split array or platform-fee deduction exists.
- **Recommended SDK Handling / Caveat:** Support `connectedAccount` on Payment Sessions and Pay with Token, but verify on sandbox whether `POST /v3/payment/sessions` expects `{ merchantId: string }` (per `connected-accounts.md` L16–21) or bare `string` (per `openapi.yaml` L10973–10975). Document clearly that multi-party splits require external settlement + Payouts (`/v3/transfers/single`).

### V4 — CIT vs MIT Rules & Absence of `ccvToken`
- **Status:** `verified` *(with internal Kashier docs conflict noted)*
- **Evidence:**
  - `ccvToken`: **0 occurrences** in `imports/openapi.yaml`, `recurring.md`, and `pay-with-token.md`. CVV is `paymentMethod.card.securityCode` (`openapi.yaml` L11340–11342: *"card CVV; it will be required if interactionSource is ECOMMERCE"*; `pay-with-token.md` L114: *"The CVV. Mandatory when `interactionSource` is `ECOMMERCE`."*).
  - CIT vs MOTO: `pay-with-token.md` L141 (*"With `interactionSource` MOTO (non-3DS), the payment is processed and captured directly"*) and L143 (*"With Ecommerce and 3DS, after a successful response you should redirect to `authentication.redirectUrl`"*).
  - Recurring MIT: `recurring.md` L47 (*"`interactionSource` is `RECURRING` while saving the token during setup ... and `CONTAUTH` while charging the stored token"*) and L377 (`"interactionSource":"CONTAUTH"`), paired with `cardDataToken` + `agreementId` (L38, L52). `CONTAUTH` has **0 occurrences** in `imports/openapi.yaml`.
  - **Internal Kashier docs conflict caught:** `pay-with-token.md` L124 states *"Must be `ECOMMERCE`, `MOTO`, or `RECURRING` for direct card pay. Use `RECURRING` for merchant-initiated repeat charges"* — conflicting with `recurring.md` L47/L377 (`CONTAUTH`).
- **Recommended SDK Handling / Caveat:** Never model `ccvToken`. Type `interactionSource` on Pay with Token as `'ECOMMERCE' | 'MOTO' | 'RECURRING' | 'CONTAUTH'` (plus open string or documented union after sandbox probe) and require `securityCode` conditionally for `ECOMMERCE` CIT flows. Verify `CONTAUTH` vs `RECURRING` in sandbox before shipping a high-level recurring-charge helper.

### V5 — OpenAPI Contract Drifts (`plandId`, `autoVoid`, `targetTransactionId`, `agreement`)
- **Status:** `verified`
- **Evidence:**
  - **`installments.plandId` typo:** Confirmed in `imports/openapi.yaml` at L983 (`plandId: ""`) and L11350 (`plandId:`), whereas `pay-with-token.md` uses `installments.planId` at L40, L79, L116.
  - **Missing `autoVoid`:** Confirmed **0 matches** in `imports/openapi.yaml`; `CaptureRequest` (L11266–11283) only defines `apiOperation` and `transaction.amount`. Confirmed in `https://developers.kashier.io/docs/accept-payments/authorize-capture.md` L91 (*"releases the remainder of a hold for you automatically after a partial capture when you send `autoVoid: true` on the capture"*).
  - **Missing `targetTransactionId` on Refund:** Confirmed in `imports/openapi.yaml` — `targetTransactionId` appears only on `VoidRequest` (L11263; plus void descriptions/examples L731, L769, L1224, L1254) and is omitted from `RefundRequest` (L11224–11244). Confirmed documented for refunds in `https://developers.kashier.io/docs/accept-payments/refunds.md` L13 & L67 (*"`transaction.targetTransactionId` is optional too — send it to refund a specific prior transaction on the order"*).
  - **Missing `agreement` on request schemas:** Confirmed in `imports/openapi.yaml` — `PayWithTokenRequest` (L11311–11381) omits `paymentMethod.card.agreement` (and `CreatePaymentSessionRequest` L10905–10975 omits `agreement` and uses `order` instead of `recurring.md` L197/L243 `merchantOrderId`). All 23 `agreement` occurrences in `openapi.yaml` are response examples/descriptions (`agreement: null`, `agreementId`, `agreementType`).
- **Recommended SDK Handling / Caveat:** Do NOT blindly codegen SDK types from `openapi.yaml` alone. Hand-curate or overlay schemas to expose `installments.planId` (probe `plandId` vs `planId` on sandbox), `autoVoid?: boolean` on Capture, `transaction.targetTransactionId?: string` on Refund, and `agreement` on Payment Session / Pay with Token.

### V6 — Claimed `USDVIRTUAL` vs `USD_VIRTUAL` Discrepancy (D4 §6 #5 & D5 §1.1)
- **Status:** **`overturned`**
- **Evidence:**
  - D4 §6 #5 claimed `openapi.yaml`'s `createPaymentLink` uses `USDVIRTUAL` (no underscore) while `listPaymentLinks` uses `USD_VIRTUAL`, and D5 §1.1 (L23) also wrote `USDVIRTUAL`, `EURVIRTUAL`.
  - Direct grep of `imports/openapi.yaml` found **0 occurrences of `USDVIRTUAL`** and **8 occurrences of `USD_VIRTUAL`** — including BOTH `listPaymentLinks` (L3930, L3936) AND `createPaymentLink` (L4097: `"USD_VIRTUAL, EUR_VIRTUAL, GBP_VIRTUAL, SAR_VIRTUAL, AED_VIRTUAL"`, L4137: `currency: USD_VIRTUAL`), plus schemas at L4075, L11808, L11811, L11981.
  - `https://developers.kashier.io/docs/accept-payments/payment-links.md` (HTTP 200) also uniformly uses `USD_VIRTUAL` (L9, L27, L175, L193) with 0 occurrences of `USDVIRTUAL`.
- **Recommended SDK Handling / Caveat:** Correct D4 §6 #5 and D5 §1.1 in synthesis. There is **no** underscore discrepancy between `openapi.yaml` and `payment-links.md`: both consistently specify `USD_VIRTUAL | EUR_VIRTUAL | GBP_VIRTUAL | SAR_VIRTUAL | AED_VIRTUAL`.

### V7 — `reconcilation` Wire Typo & `reconcilation: "OK"` on Confirmed Failures
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml`: L639 (`reconcilation: "NA"`), L646 (`reconcilation: OK`), L10864 (`reconcilation:` schema property).
  - `https://developers.kashier.io/docs/accept-payments/order-reconciliation.md` (HTTP 200): L51 (*"`reconcilation` is spelled with one `i` in responses. Match it exactly when you parse. The neighbouring `merchantWebhookReconciliation` is spelled with two."*) and L63–64 (*"`OK` is a verdict about agreement between two records, not about the money. A transaction that failed at the provider and is correctly recorded as failed on both sides is also `reconcilation: "OK"`."*).
  - `https://developers.kashier.io/docs/get-started/testing.md` (HTTP 200): L66–70 warns `response.reconciliation` returns `undefined`; L81 & L86 confirm *"A reconciled **failure** is also `OK`"* and require branching on `status` together with `reconcilation`.
- **Recommended SDK Handling / Caveat:** Keep the exact wire field `reconcilation` in response types (with JSDoc warning against `reconciliation`), keep `merchantWebhookReconciliation` spelled with two `i`'s, and optionally provide a pure helper (e.g., `getReconciliationOutcome(tx)`) that checks BOTH `status` and `reconcilation` so callers never misinterpret `FAILURE + OK` as paid or `UNKNOWN/INITIATED` as safe to retry.

### V8 — Zero Official Kashier JS/TS SDK on GitHub & npm
- **Status:** `verified`
- **Evidence:**
  - Live `GET https://api.github.com/orgs/Kashier-payments/repos?per_page=30&sort=updated`: 19 public repos returned. Only JS/Node repo is `NodeJs-Checkout-Demo` (JavaScript, 8 stars, last pushed `2022-12-11T10:23:09Z`), plus `React-native-SDK` (last pushed `2024-05-27T00:19:38Z`). Active 2026 repos are WooCommerce plugins, OpenCart plugin, and `kashier_ios_sdk` (Swift).
  - Live `GET https://registry.npmjs.org/-/v1/search?text=kashier&size=25`: Exactly 7 packages returned — `@sarrafjs/{kashier,core,express,next,nestjs}@0.2.1` (2026-10-29), `egypt-pay@1.0.1` (2026-05-22), and `kashier-gateway@1.0.0` (2024-01-15). Zero official Kashier npm packages exist.
- **Recommended SDK Handling / Caveat:** Confirms greenfield positioning for a dedicated, full-surface, typed Kashier v3 TypeScript SDK.

### V9 — Web Crypto `crypto.subtle.verify` Across Node 20+, Bun & Cloudflare Workers
- **Status:** `verified`
- **Evidence:**
  - Verified via `search_web` against Node.js, MDN, and Cloudflare Workers documentation: global `crypto.subtle` (`importKey("raw", ..., { name: "HMAC", hash: "SHA-256" }, false, ["verify"])` + `crypto.subtle.verify("HMAC", key, sigBytes, dataBytes)`) is natively available in Node 20+, Bun, and Cloudflare Workers (no `nodejs_compat` required), performs constant-time comparison natively, and avoids `node:crypto`'s `timingSafeEqual` throw on mismatched buffer lengths.
- **Recommended SDK Handling / Caveat:** Implement webhook/redirect/hash verification exclusively on Web Crypto (`crypto.subtle`) + `TextEncoder` with strict hex validation before decoding, keeping the SDK 100% free of `node:*` imports. (Remember verification methods will be `async`, returning `Promise<boolean>`.)

### V10 — Order Mutation Host Split (`api.kashier.io` vs `fep.kashier.io`)
- **Status:** `verified` *(with canonical-route recommendation)*
- **Evidence:**
  - `imports/openapi.yaml` top-level `servers:` (L27–29) = `https://test-api.kashier.io` (live: `https://api.kashier.io`).
  - `/v3/orders/{orderId}` (`updateOrder`, L710–715) explicitly declares a path-level `servers:` override: `https://test-fep.kashier.io` (L711–713). Its `oneOf` body schema (L751–754) lists `RefundRequest`, `VoidRequest`, `CaptureRequest` (omitting `ReversalRequest`).
  - `/v3/payment/refund/{orderId}` (`refundOrder`, L1155), `/v3/payment/void/{orderId}` (`voidOrder`, L1215), `/v3/payment/capture/{orderId}` (`captureOrder`, L1272), and `/v3/payment/reversal/{orderId}` (`reverseOrder`, L1329) declare **no path-level or operation-level `servers:` block**, so under OpenAPI 3.1.0 they inherit top-level `https://test-api.kashier.io` (live: `https://api.kashier.io`). All 4 still require `apiOperation` in their referenced request schemas (`RefundRequest` L11227, `VoidRequest` L11248, `CaptureRequest` L11269, `ReversalRequest` L11290).
  - Meanwhile, all narrative official guides (`refunds.md` L19/26, `authorize-capture.md` L25/32) exclusively document `PUT https://[test-]fep.kashier.io/v3/orders/:orderId`, and `openapi.yaml` L21–22 prose loosely lists refund/void/capture as `fep`-served.
- **Recommended SDK Handling / Caveat:** Treat `PUT [test-]fep.kashier.io/v3/orders/{orderId}` as the primary, guide-verified order mutation route for `refund`, `void`, `capture`, and `reversal` (always sending `apiOperation`), and probe `PUT test-api.kashier.io/v3/payment/{refund|void|capture|reversal}/{orderId}` in sandbox before relying on the `api.kashier.io` aliases (especially for `targetTransactionId` on Refund and `autoVoid` on Capture).
