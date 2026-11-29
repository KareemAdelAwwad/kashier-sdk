# Fresh-Context Verification Digest — D1–D3 (Normal Validation)

- **Verifier:** Fresh-Context Landing-Time Verifier
- **Target:** Kashier Payment Gateway API (Deep Recon Round 1: `d1-r1-1.md`, `d2-r1-1.md`, `d3-r1-1.md`)
- **Validation Level:** Normal (spot-check of load-bearing claims & contradiction resolution)
- **Verified Date:** 2026-11-29
- **Primary Sources Independently Checked:**
  - Local spec snapshot: `r:/Development/kashier-sdk/_bmad-output/research-kashier-payment-gateway-api/imports/openapi.yaml` (parsed via PyYAML + regex line-number scan)
  - 13 live official Kashier Markdown docs fetched directly from `https://developers.kashier.io/docs/`:
    - `direct-api/hashing.md`, `webhooks.md`, `webhooks/payloads.md`, `payouts/webhook.md`
    - `direct-api/retrieve-tokens.md`, `direct-api/delete-token.md`
    - `accept-payments/connected-accounts.md`, `accept-payments/payment-sessions.md`, `pos/api-integration.md`
    - `accept-payments/currency-conversion.md`, `accept-payments/meeza.md`, `direct-api/installment-plans.md`, `resources/rate-limits.md`
  - Independent cryptographic test-vector recomputation via Python `hmac`/`hashlib`.

---

## Verification Scorecard

| ID | Claim / Contradiction | Status | Impact on SDK |
| :--- | :--- | :---: | :--- |
| **V1** | `openapi.yaml` metrics (159 ops, 21 tags, 151 `api` / 8 `fep`, 0 deprecated ops) | `verified` *(with 2 minor precision caveats)* | Transport routing table & auth counts locked |
| **V2a** | Order hash & tokenization hash formulas + official test vector | `verified` | Crypto signer spec locked |
| **V2b** | Redirect callback 10-field order + JS `"null"` doc bug | `verified` | Must default absent fields to literal `'null'` |
| **V2c** | Payment webhook HMAC (sorted `signatureKeys`, RFC 3986 values-only, Payment API Key) | `verified` | Must NOT use `URLSearchParams`; enforce signed-field guard |
| **V2d** | Payout webhook HMAC (`transfer` API key, NO sort, NO URL-encode, 3-way prereq, `openForReturn`) | `verified` | Dual-verifier router required for mixed webhook endpoints |
| **C1** | `GET /v3/cards/customer` & `DELETE /v3/cards/tokens/{token}` auth (`Kashier-Hash` vs `Authorization` + `Kashier-Hash`) | `verified` *(real contradiction)* | Sandbox probe required; default to sending both headers |
| **C2** | `connectedAccount` in `POST /v3/payment/sessions` (`string` vs `{ merchantId }`) | `verified` *(real contradiction)* | Sandbox probe required; internal OpenAPI inconsistency found too |
| **C3** | `POST /v3/payment/pos/qr` auth (`secretKey` in spec vs `Kashier-Hash` in prose) | `overturned` *(false contradiction in D1)* | OpenAPI formally declares BOTH `secretKey` AND required `Kashier-Hash` header param |
| **C4** | `POST /v3/payment/sessions` `customer` requiredness & `type` (`"external"` vs `"one-time"`) | `verified` *(real contradictions)* | Sandbox probe required before locking TS defaults |
| **V4a** | Chargeable currencies (`EGP`, `USD`, `GBP`, `EUR`) vs 151 display codes | `verified` | Strict `ChargeCurrency` union type |
| **V4b** | Meeza card rail (`card` / `cardBrand: "MEEZA"`) & recurring block (`MEEZA_NOT_ALLOWED`) | `verified` | Document/handle `MEEZA_NOT_ALLOWED` error code |
| **V4c** | Fawry deprecation / non-support & `minimunInstallmentAmount` wire typo | `verified` | Omit Fawry as active rail; handle typo on installment lookup |
| **V4d** | Absence of `Idempotency-Key` header & numeric rate limits / rate-limit headers | `verified` | Never blind-retry non-idempotent POST/PUT; backoff on `429`/`5xx` |

---

## Detailed Verification Entries

### V1 — OpenAPI Specification Counts, Routing & Deprecations
- **Claim / Contradiction ID:** `V1` (D1 Claims #1, #2, #3, #5, #7; D2 Claim #4)
- **Status:** `verified` *(with 2 minor precision caveats on D1 Claims #5 and #7)*
- **Evidence:**
  - Direct PyYAML parse of `imports/openapi.yaml`:
    - `openapi: 3.1.0`, `info.version: v3`, `tags`: **21** (`top_tags == used_tags == 21`), unique `paths`: **132**, total HTTP operations: **159**, `components.schemas`: **174**, `components.securitySchemes`: **3** (`secretKey`, `apiKey`, `kashierHash`), `webhooks`: **0**.
    - Prefix counts: `/v2`: **116** (73.0%), `/v3`: **41** (25.8%), `/merchant`: **2** (1.3%).
    - Host routing: **151** default `test-api.kashier.io` (`api.kashier.io`) ops vs. exactly **8** `test-fep.kashier.io` (`fep.kashier.io`) overrides across 7 paths: `PUT /v3/orders/{orderId}`, `POST /v3/orders`, `GET /v3/cards/customer`, `POST /v3/cards/tokens`, `GET /v3/cards/tokens/{token}`, `DELETE /v3/cards/tokens/{token}`, `POST /v3/transfers/single`, `POST /v3/transfers/batch`.
    - Operations with `deprecated: true`: **0**.
  - **Caveat 1 (D1 Claim #7):** Regex grep for `deprecated:` across the entire `openapi.yaml` returned **0 hits**. `allowFawry` (`openapi.yaml` L1809–1811) carries prose `description: Deprecated. No longer supported.`, NOT the OpenAPI boolean keyword `deprecated: true`.
  - **Caveat 2 (D1 Claim #5 vs. D2 Claim #4):** Exact security + header-parameter breakdown across all 159 ops is: **145** `secretKey`-only, **7** no-auth (`security: []`), **5** `kashierHash`-only, **1** `secretKey` + `apiKey` (`POST /v3/payment/sessions`), and **1** `secretKey` + required `Kashier-Hash` header parameter (`POST /v3/payment/pos/qr`). D2 Claim #4 is exact; D1 Claim #5 ("146 ops require only `secretKey`") overlooked the formal `Kashier-Hash` header param on `POST /v3/payment/pos/qr`.
- **Recommended SDK Handling / Caveat:** Encode host (`api` vs `fep`) and auth strategy as explicit per-operation metadata in the transport layer; never infer host from `/v2` vs `/v3`.

---

### V2a — Order Hash & Tokenization Hash (`Kashier-Hash`)
- **Claim / Contradiction ID:** `V2a` (D2 Claims #6, #7)
- **Status:** `verified`
- **Evidence:**
  - `https://developers.kashier.io/docs/direct-api/hashing.md`: Order hash uses HMAC-SHA256 with Payment API Key over `/?payment={mid}.{orderRef}.{amount}.{currency}` (plus `.{customerReference}` when tokenizing).
  - Independent Python computation: `hmac.new(b'11111', b'/?payment=mid-0-1.99.20.EGP', hashlib.sha256).hexdigest()` = `606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec` — exact match.
  - `https://developers.kashier.io/docs/direct-api/retrieve-tokens.md` (L25, L103) & `delete-token.md` (L18, L101): Tokenization hash uses `/?tokenization={mid}.{customerReference}` keyed with **Payment API Key** (explicit callout L12–15: *"Key the hash with the Payment API Key, not the Secret Key"*).
- **Recommended SDK Handling / Caveat:** Provide dedicated `createOrderHash()`, `create3dsResumeHash()`, and `createTokenizationHash()` utilities keyed with `paymentApiKey`, preserving exact `amount` string formatting.

---

### V2b — Redirect URL Callback Verification & JS `"null"` Doc Bug
- **Claim / Contradiction ID:** `V2b` (D2 Claim #8)
- **Status:** `verified`
- **Evidence:**
  - `https://developers.kashier.io/docs/direct-api/hashing.md`:
    - Prose (L282–286): Fixed 10-field order `paymentStatus, cardDataToken, maskedCard, merchantOrderId, orderId, cardBrand, orderReference, transactionId, amount, currency` (excludes `signature` and `mode`), and *"Use the literal string `null` for a parameter that is absent from the redirect."*
    - PHP snippet (L171): `$_GET[$field] ?? 'null'`
    - Python snippet (L194): `request.get(field, 'null')`
    - C# snippet (L229): `Request.QueryString[field] ?? "null"`
    - **Confirmed JS Doc Bug (L144–149):** Node snippet writes `` `&cardDataToken=${query.cardDataToken}` `` without `?? 'null'`, which serializes absent params as `"undefined"`.
- **Recommended SDK Handling / Caveat:** Always coalesce `query[field] ?? 'null'` in the fixed 10-field order and compare signatures using constant-time comparison (`crypto.timingSafeEqual`, case-insensitive hex).

---

### V2c — Payment / Transaction Webhook Verification (`x-kashier-signature`)
- **Claim / Contradiction ID:** `V2c` (D2 Claims #9, #12)
- **Status:** `verified`
- **Evidence:**
  - `https://developers.kashier.io/docs/webhooks.md`:
    - L47 & L94: Sort `data.signatureKeys` alphabetically.
    - L96: *"Look up each key's value in `data`, and URL-encode only the value. Only `channel`'s value contains characters that need encoding — the space becomes `%20` and the `|` becomes `%7C`"* (Node snippet L130–136 uses `query-string`, strict RFC 3986).
    - L120: Official test vector with key `11111` = `9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4` — independently recomputed in Python with exact bit-for-bit match.
    - L256–262: Explicitly mandates verifying critical fields (`status`, `amount`, `currency`, `merchantOrderId`) are listed in `signatureKeys` before acting on them.
    - L37 & L268–270: Both HTTP `200` and `409 Conflict` acknowledge delivery; consumer idempotency should key on `(transactionId, status)`.
- **Recommended SDK Handling / Caveat:** Implement strict RFC 3986 value-only encoding (never `URLSearchParams`, which encodes spaces as `+`), verify with Payment API Key using `timingSafeEqual`, ignore `data.hash`, and enforce a signed-field guard checking `status`, `amount`, `currency`, and `merchantOrderId` are in `signatureKeys`.

---

### V2d — Payout / Transfer Webhook Verification (`x-kashier-signature`)
- **Claim / Contradiction ID:** `V2d` (D2 Claims #10, #12)
- **Status:** `verified`
- **Evidence:**
  - `https://developers.kashier.io/docs/payouts/webhook.md`:
    - L12–20: Three mandatory prerequisites (API key literally named `transfer` in same mode, `merchantTransferId`/`merchantBatchId` passed at transfer creation, webhook configured); missing any one causes silent non-delivery.
    - L14: *"This is your transfer API key. Kashier signs every payout webhook with it... It is a separate key from your Payment API Key."*
    - L28–33: *"Concatenate their values from the payload in the **exact order the array lists them**, as `key_1=value_1&key_2=value_2...`. Do not sort the array, and do not URL-encode the values: use them raw."* Single transfer example: `merchantTransferId=transfer12345&method=wallet&amount=10&merchantId=MID-xxx-xxx&status=INITIATED`.
    - L170: *"A `TRANSFERRED` transfer with `openForReturn: true` is settled but still returnable — the receiving wallet or bank can return the funds. Treat it as not final and keep reconciling. `openForReturn: false` on `TRANSFERRED` is settled and final."*
- **Recommended SDK Handling / Caveat:** Support optional `transferApiKey` in SDK config; provide distinct `verifyPaymentWebhook()` and `verifyPayoutWebhook()` functions plus a unified `verifyWebhook()` dispatcher that branches by payload shape (`event` + `data` vs. flat transfer object with top-level `signatureKeys`).

---

### C1 — Contradiction: `GET /v3/cards/customer` & `DELETE /v3/cards/tokens/{token}` Auth
- **Claim / Contradiction ID:** `C1` (D2 Claim #5)
- **Status:** `verified` *(Real Spec-vs-Doc Contradiction Confirmed)*
- **Evidence:**
  - `imports/openapi.yaml` L1380 (`GET /v3/cards/customer`) and L1477 (`DELETE /v3/cards/tokens/{token}`): Both declare `security: [{ kashierHash: [] }]` ONLY and mention only `Kashier-Hash` in prose (no `Authorization` / `secretKey`).
  - `https://developers.kashier.io/docs/direct-api/retrieve-tokens.md` (L12–15, L100–109): Explicitly states *"The Secret Key goes in the `Authorization` header; the Payment API Key keys the hash"*, lists BOTH `Authorization` (`Your Secret Key.`) and `Kashier-Hash` in the Headers table, and sends `-H 'Authorization: your_secretKey' -H 'Kashier-Hash: your_generated_hash'` in cURL.
  - `https://developers.kashier.io/docs/direct-api/delete-token.md` (L98–108): Identically requires BOTH `Authorization: your_secretKey` and `Kashier-Hash: your_generated_hash` in both Headers table and cURL.
  - *Additional doc-vs-spec drift discovered:* `delete-token.md` L104 cURL omits the `merchantId` query parameter (`?customerReference={{customerReference}}`), whereas `openapi.yaml` L1477 marks both `customerReference` and `merchantId` as `required: true` query params.
- **Recommended SDK Handling / Caveat:** Run a live sandbox test against `test-fep.kashier.io` before locking token endpoints. Absent a live test showing `Authorization` is rejected, send BOTH `Authorization` (Secret Key) and `Kashier-Hash` (keyed with Payment API Key), and include both `customerReference` and `merchantId` query params.

---

### C2 — Contradiction: `connectedAccount` Shape in `POST /v3/payment/sessions`
- **Claim / Contradiction ID:** `C2` (D3 Claim #5)
- **Status:** `verified` *(Real Spec-vs-Doc Contradiction Confirmed — plus Internal OpenAPI Inconsistency)*
- **Evidence:**
  - `imports/openapi.yaml` (`CreatePaymentSessionRequest`, L10905+): `connectedAccount` is typed `"type": "string"` with description: `Used in case of making payments on behalf of your Connected Account by passing the Sub Merchant/Connected Account Merchant Id, e.g. connectedAccount="MID-XXXXX-XXX".`
  - **Internal OpenAPI inconsistency:** In the same `openapi.yaml`, `POST /v3/orders` (`PayWithTokenRequest`, L953+) types `connectedAccount` as `"type": "object", "properties": { "merchantId": { "type": "string" } }`.
  - `https://developers.kashier.io/docs/accept-payments/connected-accounts.md` (L417–424 verbatim): Explicitly discusses **Payment Sessions** and documents: *"by passing the connected account's merchant ID as `connectedAccount.merchantId` on the Payment Sessions request"* with JSON `{ "connectedAccount": { "merchantId": "MID-XXXXX-XXX" } }`.
- **Recommended SDK Handling / Caveat:** **Verify empirically against `test-api.kashier.io/v3/payment/sessions` (or confirm with Kashier support) before v1.0 freeze.** In the SDK public API, accept `connectedAccount?: string | { merchantId: string }` and serialize to the wire shape confirmed by live testing.

---

### C3 — Contradiction: `POST /v3/payment/pos/qr` Auth (`secretKey` vs `Kashier-Hash`)
- **Claim / Contradiction ID:** `C3` (D1 Lead #2 vs. D2 Claim #4)
- **Status:** `overturned` *(Not a Spec Contradiction — D1 Misread `openapi.yaml`; D2 Is Correct)*
- **Evidence:**
  - `imports/openapi.yaml` (L8565, `POST /v3/payment/pos/qr`): Formally declares BOTH `security: [{ secretKey: [] }]` (`Authorization`) AND an explicit required header parameter:
    ```json
    { "name": "Kashier-Hash", "in": "header", "required": true, "description": "Order hash generated from your backend using the HMAC SHA256 crypto mechanism...", "schema": { "type": "string" } }
    ```
    This fully matches its description (*"The request must carry a Kashier-Hash header."*).
  - `https://developers.kashier.io/docs/pos/api-integration.md` (L23–25): Documents general POS pay requests (`Authorization: Secret Key`) and does not separately document `/v3/payment/pos/qr`.
- **Recommended SDK Handling / Caveat:** Update D1's auth summary to match D2 (`145` `secretKey`-only + `1` `secretKey` + `Kashier-Hash` on `POST /v3/payment/pos/qr`). When implementing POS QR (Extended v1.x), send both `Authorization` and `Kashier-Hash`.

---

### C4 — Contradiction: `POST /v3/payment/sessions` `customer` Requiredness & `type` Drift
- **Claim / Contradiction ID:** `C4` (D3 Section 1.2)
- **Status:** `verified` *(Real Internal-Spec & Spec-vs-Doc Contradictions Confirmed)*
- **Evidence:**
  - **`customer` self-contradiction in `openapi.yaml`:** `CreatePaymentSessionRequest.required` (L10907–10917) explicitly lists `- customer`, whereas `components.schemas.Customer` (L10757) verbatim states: *"It should include `customer.reference`, which will be used to link the merchant's customer with the payment's customer, and it should only be included when `saveCard` is `optional` or `forced`."* Meanwhile, `payment-sessions.md` (L44–46, L80) includes `customer: { email, reference }` in both examples without `saveCard`.
  - **`type` drift (`"external"` vs `"one-time"`):** `openapi.yaml` (`CreatePaymentSessionRequest.properties.type`) states `"Defines the type of Kashier origin. Default: external."` (no enum), whereas `https://developers.kashier.io/docs/accept-payments/payment-sessions.md` sends `"type": "one-time"` in both the cURL body (L29) and playground snippet (L75).
  - *Additional confirmed drift (`merchantRedirect`):* `openapi.yaml` says *"should be URI encoded: `urlencode(...)`"*, whereas `payment-sessions.md` (L27, L73) sends raw `"https://your-website.com/redirect"`.
- **Recommended SDK Handling / Caveat:** Probe `POST https://test-api.kashier.io/v3/payment/sessions` in sandbox before v1.0 freeze to confirm: (1) whether omitting `customer` succeeds, (2) accepted `type` values and server default, and (3) raw vs. URL-encoded `merchantRedirect`.

---

### V4a — Chargeable Currencies (`EGP`, `USD`, `GBP`, `EUR`)
- **Claim / Contradiction ID:** `V4a` (D3 Claim #2)
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml` (`CreatePaymentSessionRequest.properties.currency`, L10931–10938): `enum: [EGP, USD, GBP, EUR]`.
  - `https://developers.kashier.io/docs/accept-payments/currency-conversion.md` (L68): *"Payment sessions accept **`EGP`, `USD`, `GBP`, and `EUR`** only"*; L80–84 confirms `currencyConversionDefault` supports 151 display-only ISO 4217 codes without altering charged currency.
- **Recommended SDK Handling / Caveat:** Export `type ChargeCurrency = 'EGP' | 'USD' | 'GBP' | 'EUR'` separately from display/exchange-rate ISO 4217 currency strings, and restrict bank installments to `'EGP'`.

---

### V4b — Meeza Recurring Block (`MEEZA_NOT_ALLOWED`)
- **Claim / Contradiction ID:** `V4b` (D3 Claim #10)
- **Status:** `verified`
- **Evidence:**
  - `https://developers.kashier.io/docs/accept-payments/meeza.md` (L5, L13–16, L20–22): *"Send `paymentMethod.type = 'card'` — never `'meeza'`"*, identified post-payment by `cardBrand: "MEEZA"`, and *"A Meeza card cannot be charged on a subscription or recurring-origin payment. Kashier rejects the request with `MEEZA_NOT_ALLOWED` and a failed status."* (Note: `meeza` has 0 occurrences in `openapi.yaml`.)
- **Recommended SDK Handling / Caveat:** Never expose `'meeza'` as a `paymentMethod.type` or `allowedMethods` token; include `'MEEZA'` in `CardBrand` types and surface `MEEZA_NOT_ALLOWED` cleanly in error/reason-code helpers.

---

### V4c — Fawry Deprecation / Non-Support & Installment Wire Typo
- **Claim / Contradiction ID:** `V4c` (D1 Claim #7; D3 Claim #13)
- **Status:** `verified`
- **Evidence:**
  - `imports/openapi.yaml` L1809–1811: `allowFawry` has `description: Deprecated. No longer supported.` (prose-deprecated, no YAML `deprecated: true` key).
  - `https://developers.kashier.io/docs/direct-api/installment-plans.md` L43–45: *"`allowFawry` may still appear in this response. Fawry is not currently supported; confirm with Kashier support before building against the flag."*
  - `installment-plans.md` L36–40: Explicitly confirms `minimunInstallmentAmount` (missing second `m`) is genuinely misspelled on the wire in Step 1 and renamed to `Minimum installment amount` in Step 2.
- **Recommended SDK Handling / Caveat:** Do not expose Fawry as an active payment method; mark `allowFawry?: boolean` as `@deprecated` in TS response types if modeled, and preserve/normalize the `minimunInstallmentAmount` wire key.

---

### V4d — Absence of `Idempotency-Key` Header & Numeric Rate Limits
- **Claim / Contradiction ID:** `V4d` (D2 Claim #13)
- **Status:** `verified`
- **Evidence:**
  - Full scan of `imports/openapi.yaml`: `idempotency` = **0 hits**; `rate_limit` / `Retry-After` / `X-RateLimit` = **0 hits**; `"429":` = **1 hit** (L10433, `POST /v2/webhooks/records/{recordId}/resend` only).
  - `https://developers.kashier.io/docs/resources/rate-limits.md` (full page): 3 sentences stating APIs may be rate-limited and instructing clients to *"back off and retry on `429` and `5xx` responses"* — zero numeric quotas and zero rate-limit headers documented.
- **Recommended SDK Handling / Caveat:** Do not fabricate an `Idempotency-Key` header. Auto-retry `429`/`5xx` with exponential backoff + jitter (honoring `Retry-After` if present at runtime) **strictly for idempotent reads (`GET`)** by default; never blind-retry non-idempotent financial writes (`POST`/`PUT`) on timeout or `5xx`, and expose domain reconciliation helpers (`order` / `merchantTransferId`) instead.
