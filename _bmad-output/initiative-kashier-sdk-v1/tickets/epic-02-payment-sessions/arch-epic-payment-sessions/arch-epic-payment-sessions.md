---
title: "Epic 02: Payment Sessions & Checkout — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-11-29"
updated: "2026-11-29"
sources:
  - "../epic-02-payment-sessions.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md"
  - "../../../../../test/contract/fixtures/oq-1-connected-account.json"
  - "../../../../../test/contract/fixtures/oq-3-session-fields.json"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
---

# Epic 02: Payment Sessions & Checkout — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, empirical `OQ-1`/`OQ-3` contracts, and binding spine decisions
- [Codebase grounding](#codebase-grounding) — Live `E01` modules inspected and exact extension seams for `E02`
- [Story seam contracts](#story-seam-contracts) — Payment Sessions v3 CRUD/status, `E05` recurring seam, `postMessage` union types, and 10-field redirect verification (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — Session creation, status lookup, iframe `postMessage`, and redirect signature verification flows
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-16`–`AD-19`) verified against OKRs and invariants
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index registration and details deferred to `bmad-build`
- [Open questions](#open-questions) — Unsettled external observation awaiting sandbox confirmation

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-02-payment-sessions.md`](../epic-02-payment-sessions.md) (`R1`–`R5`, `C1`–`C6`; no `prd-epic` needed per epic Notes)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Empirical wire contracts ADR: [`adr-sandbox-probe-wire-contracts.md`](../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md) (`OQ-1`, `OQ-3`) and recorded fixtures [`oq-1-connected-account.json`](../../../../../test/contract/fixtures/oq-1-connected-account.json), [`oq-3-session-fields.json`](../../../../../test/contract/fixtures/oq-3-session-fields.json)
- Sibling Core Client contract: [`contract.yaml`](../../epic-01-core-client/arch-epic-core-client/contract.yaml)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` (SaaS billing) and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass (including redirect `'null'` coercion), all `8` error envelopes normalized, and `OQ-1`/`OQ-3` wire contracts locked from verified sandbox fixtures; `Good` = Passable + opt-in test-mode sandbox integration suite green.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent & sibling decisions (inherited read-only):**
- From [Architecture Spine](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions): **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Async constant-time Web Crypto & isolated canonicalizers (`AD-6`)**, **Safe `GET`-only retries & protected auth headers (`AD-7`)**, **Redacted telemetry hooks (`AD-8`)**, **Dual ESM/CJS Web-Standard packaging (`AD-9`)**, and **Recorded sandbox fixtures (`AD-10`)**.
- From [Epic 01 Technical Design](../../epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md#invariants-and-decisions): **Fail-fast credential validation (`AD-11`)**, **Eager secret scrubbing (`AD-12`)**, **Bounded full-jitter `GET` backoff (`AD-13`)**, **Root-only package entry until `E04` (`AD-14`)**, and **Sanitized probe fixtures (`AD-15`)**.

## Codebase grounding

Direct inspection of the shipped `E01` codebase confirms every core primitive `E02` builds upon:

| Live Repo File | Observed Current State | `E02` Extension Seam |
| :--- | :--- | :--- |
| [`src/client.ts`](../../../../../src/client.ts) | `Kashier` holds private `#credentials`, `#config`, `#http` (`void this.#http;` placeholder on L70), and exposes readonly `mode`, `merchantId`, and frozen `crypto` (`KashierBoundCrypto`). | Replace `void this.#http;` by attaching `readonly sessions: SessionsResource` constructed privately with `(this.#http, this.#credentials)` — keeping `#http` and `#credentials` strictly private (`INV-1`). |
| [`src/core/http.ts`](../../../../../src/core/http.ts) | `HttpClient.request<T>(spec)` supports `host: 'api'`, `auth: 'secretAndApiKey' \| 'secretKey'`, strips runtime `undefined` query values, enforces `0` default retries on `POST` and `config.maxRetries` on `GET`, and returns HTTP `2xx` payloads without throwing. | Consumed directly by `src/resources/sessions.ts` for `POST /v3/payment/sessions` (`secretAndApiKey`), `GET /v3/payment/sessions` (`secretKey`), and `GET /v3/payment/sessions/{sessionId}/payment` (`secretKey`). |
| [`src/core/crypto.ts`](../../../../../src/core/crypto.ts) | Exports `hmacSha256Hex` and `verifyHmacSha256Hex` (constant-time `crypto.subtle.verify` + `/^[0-9a-fA-F]{64}$/` regex guard). | Reused directly by `E02`'s 10-field redirect callback verifier with zero duplicated Web Crypto code (`AD-6`). |
| [`src/core/errors.ts`](../../../../../src/core/errors.ts) | Exports `KashierSignatureError(message, { code?, cause? })`, `KashierConfigError`, `KashierApiError` subclasses, and `redactObject`/`redactHeaders`. | `parseRedirectParams` throws `KashierSignatureError` with structured `code`; pre-flight session input validation throws `KashierConfigError`. |
| [`src/types/common.ts`](../../../../../src/types/common.ts) | Exports `ChargeCurrency` (`'EGP' \| 'USD' \| 'GBP' \| 'EUR'`), `NotApplicableSentinel` (`'NA'`), `isNotApplicableSentinel`, `normalizeSentinel`, plus `TransactionStatus`, `OrderStatus`, `ReconciliationStatus`. | Reused verbatim by `E02` for chargeable session currency and `"NA"` sentinel fields on `PaymentSessionDetails` (`AD-5`). |
| [`src/index.ts`](../../../../../src/index.ts) | Root `"."` entry exporting `Kashier`, crypto/error primitives, `ChargeCurrency`, and sentinel helpers (`20` values, `17` types). | Add `E02` constants (`KASHIER_CHECKOUT_ORIGIN`, `REDIRECT_SIGNATURE_FIELDS`, `SESSION_STATUSES`), `isKashierIframeMessage`, standalone redirect verifiers (`verifyRedirectSignature`, `parseRedirectParams`), and session/iframe/redirect types; zero `any` and zero `node:*` (`INV-2`, `INV-6`). |
| [`test/unit/client.test.ts`](../../../../../test/unit/client.test.ts) & [`test/integration/sandbox.test.ts`](../../../../../test/integration/sandbox.test.ts) | `client.test.ts` pins exact `Object.keys(client)` (`['crypto', 'merchantId', 'mode']`) and root `Object.keys(sdk)` (`20` values); `sandbox.test.ts` provides the `KASHIER_TEST_*` opt-in integration harness. | Update `client.test.ts` manifests for `sessions` and the 6 new root value exports; extend `test/integration/` with opt-in live session create, status, and list coverage (`R5`). |

## Story seam contracts

The canonical machine-readable specification for all `E02` methods, wire types, pre-flight guards, `E05` extension seams, iframe `postMessage` unions, and redirect verification contracts lives beside this document in [`contract.yaml`](./contract.yaml). Every optional field explicitly includes `| undefined` to comply with `exactOptionalPropertyTypes: true` (`INV-6`).

### Module & Operation Seam Map

| Module / Export | Host & Auth | Method / Symbol | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :--- | :--- |
| `src/resources/sessions.ts` (attached as `client.sessions`) | `api`, `secretAndApiKey` (`0` default retries) | `sessions.create<TAgreement>(params, options?)` | Auto-injects `merchantId` from `#credentials`; defaults `type: 'one-time'` and `display: 'en'`; accepts `expireAt: string \| Date`, `allowedMethods: string \| readonly SessionAllowedMethod[]`, strict `currency: ChargeCurrency`, separate display-only `currencyConversionDefault?: DisplayCurrencyCode`, `connectedAccount?: string` (`OQ-1`), required `customer` (`OQ-3`, undefined inner keys stripped), and raw `http:`/`https:` `merchantRedirect` + optional `serverWebhook` (`OQ-3`, pre-flight `KashierConfigError`). Forwards `saveCard`, `retrieveSavedCard`, `enable3DS`, `interactionSource`, and `agreement` for `E05`. Returns flat `PaymentSession` (`paymentParams.amount: number \| string` per empirical `OQ-1`/`OQ-3` fixtures; JSDoc warns not to log unredacted `apiKey`). |
| `src/resources/sessions.ts` (`client.sessions`) | `api`, `secretKey` (`GET` default retries) | `sessions.list(params?, options?)` | Whitelists strictly `{ page?, limit? }` (positive integers `>= 1`, stripped when `undefined`, query omitted when unset to avoid Kashier HTTP `400` on unknown params). Preserves raw paginated `PaymentSessionListResponse` without double-nesting `.data.data` (`AD-5`). |
| `src/resources/sessions.ts` (`client.sessions`) | `api`, `secretKey` (`GET` default retries) | `sessions.getStatus(sessionId, options?)` | Calls `GET /v3/payment/sessions/{encodeURIComponent(sessionId)}/payment`; unwraps outer `{ message, data }` pure transport wrapper (`AD-5`, throwing `KashierApiError` with scrubbed `rawBody` if `data` is missing/malformed) returning raw-faithful `PaymentSessionDetails` across all `14` `SessionStatus` values with explicit `string \| NotApplicableSentinel` fields (`orderId`, `rfsDate`, `lastTransactionType`, `issuerAuthorizationCode`, `method`, `paymentChannel`). HTTP `200` business outcomes never throw (`AD-4`, `C5`). |
| `src/resources/sessions.ts` (root `kashier-sdk` + `client.sessions`) | Local Web Crypto (`crypto.subtle.verify`) | `verifyRedirectSignature` & `parseRedirectParams` | Fixed non-alphabetical 10-field order (`REDIRECT_SIGNATURE_FIELDS`), raw decoded values, absent (`null`/`undefined`) coerced to literal `'null'` (fixing Kashier's JS `"undefined"` doc bug) while preserving `""`, `mode` and `signature` excluded, duplicate signed keys rejected fail-closed. Accepts full URL, relative `/path?query`, raw query string, `URL`, `URLSearchParams`, or `Record<string, string \| readonly string[] \| null \| undefined>`. `verify*` returns `Promise<boolean>` (never throws); `parse*` returns `Promise<VerifiedRedirectParams>` or throws `KashierSignatureError` with structured `code`. JSDoc documents the wallet redirect `orderId` UUID mismatch (`windegp/wind-cloudflare#64`) and advises reconciling via `sessions.getStatus` or `epic-03-orders-reconciliation`. |
| `src/resources/sessions.ts` (root `kashier-sdk`) | Pure types + zero-DOM guard | `KASHIER_CHECKOUT_ORIGIN`, `KashierIframeMessage`, `isKashierIframeMessage` | Discriminated union on `message` covering all 7 raw-iframe events (`contentLoaded`, `paymentSuccess`, `urlRedirection`, `closeIframe`, `success`, `failure`, `merchantStoreRedirect`) and checkout-script wrapper events (`iframeLoaded`, `iframeHide`), paired with `KASHIER_CHECKOUT_ORIGIN = 'https://payments.kashier.io'` and zero-dependency type guard `isKashierIframeMessage(data)`. |

### Cross-Epic Seam: `E05` Recurring Consent Extension

`CreatePaymentSessionBaseParams` locks all base one-time/external session options (including `saveCard?: 'optional' | 'forced'`, `retrieveSavedCard?: boolean`, and `enable3DS?: boolean`). `CreatePaymentSessionParams<TAgreement extends SessionAgreementBase = SessionAgreementBase>` extends that base with `interactionSource?: 'ECOMMERCE' | 'MOTO' | 'RECURRING'` and `agreement?: TAgreement` (where `SessionAgreementBase = { type: 'RECURRING' | 'UNSCHEDULED' }`, verified empirically in [`oq-3-session-fields.json`](../../../../../test/contract/fixtures/oq-3-session-fields.json)). When `epic-05-tokens-recurring` ships, it extends `SessionAgreementBase` with full billing-schedule properties without breaking `SessionsResource.create` or duplicating session serialization.

### Verification & Packaging Gates (`R5`)
- **Offline Vitest suites (Node 20+ & Bun):** Contract tests against `oq-1-connected-account.json` and `oq-3-session-fields.json`, all `14` `SessionStatus` values, `"NA"` sentinel normalization, query-param whitelisting/stripping, iframe `postMessage` union/guard tests, and redirect signature vectors (absent fields → `'null'`, empty string preserved, malformed hex, tampered fields, excluded `mode`/`signature`, duplicate signed keys, and full URL / relative `/path?query` / query string / `URL` / `URLSearchParams` / `Record` inputs).
- **Packaging & static audits:** `tsdown` dual ESM/CJS build, `audit:dist` (`0` `node:*` imports, `0` exported `any`, `0` runtime deps), `attw --pack .`, `publint`, `tsc -p tsconfig.build.json --noEmit`, `biome check`, and Miniflare (`workerd`) smoke coverage exercising `client.sessions` + `verifyRedirectSignature`.
- **Opt-in sandbox integration (`test/integration/`):** Gated strictly on `KASHIER_TEST_*` env vars (skips cleanly when absent); creates a live test-mode Payment Session, inspects its status via `getStatus()`, and lists sessions via `list()` to verify the live pagination envelope (`OQ-E02-1`).

## Component and state flows

### Payment Session Creation, Checkout & Server-Side Verification Flow

```mermaid
sequenceDiagram
  participant App as Consuming Backend
  participant Sessions as client.sessions (E02)
  participant HTTP as HttpClient (E01)
  participant API as Kashier Core API (api)
  participant HPP as Hosted Checkout / iFrame (payments.kashier.io)

  App->>Sessions: create(params, options?)
  Sessions->>Sessions: Pre-flight guard (raw merchantRedirect URL, customer, connectedAccount string, amount/order, Date->ISO, allowedMethods join)
  Sessions->>HTTP: POST /v3/payment/sessions (host: api, auth: secretAndApiKey, retries: 0)
  HTTP->>API: Authorization + api-key + JSON body (merchantId injected)
  API-->>HTTP: 200 PaymentSession (flat _id, sessionUrl, status: CREATED, paymentParams)
  HTTP-->>Sessions: PaymentSession
  Sessions-->>App: PaymentSession (sessionUrl)

  App-->>HPP: Redirect customer or embed <iframe src={sessionUrl}>
  Note over HPP,App: iFrame emits postMessage (origin === KASHIER_CHECKOUT_ORIGIN)<br/>Never treat paymentSuccess postMessage as settlement
  HPP-->>App: Redirect to merchantRedirect?paymentStatus=...&signature=...

  App->>Sessions: parseRedirectParams(request.url) [or verifyRedirectSignature]
  Sessions->>Sessions: Extract 10 fixed fields (absent -> 'null'), reject duplicate signed keys, exclude mode/signature
  Sessions->>Sessions: verifyHmacSha256Hex(paymentApiKey, canonicalBody, signature) [constant-time Web Crypto]
  alt Invalid / missing / tampered signature or duplicate signed key
    Sessions-->>App: throw KashierSignatureError (code: MISSING_SIGNATURE | INVALID_HEX | SIGNATURE_MISMATCH | MALFORMED_PAYLOAD)
  else Valid signature
    Sessions-->>App: VerifiedRedirectParams (note: match merchantOrderId; wallet orderId may be UUID)
    App->>Sessions: getStatus(sessionId) [or E03 client.orders / E04 webhook]
    Sessions->>HTTP: GET /v3/payment/sessions/{id}/payment (host: api, auth: secretKey, safe GET retries)
    HTTP->>API: Authorization
    API-->>HTTP: 200 { message, data: PaymentSessionDetails }
    HTTP-->>Sessions: Unwrap data -> PaymentSessionDetails ("NA" sentinels preserved)
    Sessions-->>App: PaymentSessionDetails (14 SessionStatus values; 200 business outcomes never throw)
  end
```

### Session Lifecycle States (`14` `SessionStatus` Values)

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> OPENED: Customer opens sessionUrl
  CREATED --> EXPIRED: expireAt reached
  CREATED --> ABANDONED: Session abandoned
  OPENED --> PENDING: Attempt in flight
  OPENED --> EXPIRED: expireAt reached
  OPENED --> ABANDONED: Session abandoned
  PENDING --> PAID: Capture succeeded
  PENDING --> AUTHORIZED: manualCapture hold succeeded
  PENDING --> FAILED: Attempts exhausted / declined
  PENDING --> REJECTED: Payment rejected
  PENDING --> EXPIRED: expireAt reached
  AUTHORIZED --> PAID: Captured (E03)
  AUTHORIZED --> VOIDED: Voided / released (E03)
  PAID --> REFUND_PENDING: Refund initiated (E03)
  PAID --> PARTIALLY_REFUNDED: Partial refund settled (E03)
  PAID --> REFUNDED: Full refund settled (E03)
  PAID --> VOIDED: Pre-settlement void (E03)
  PAID --> REVERSED: POS/BNPL reversal (E03)
  REFUND_PENDING --> PARTIALLY_REFUNDED
  REFUND_PENDING --> REFUNDED
```

## Invariants and decisions

*(Continuing above sibling `E01`'s highest ID `AD-15`; parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-15` remain binding read-only.)*

### AD-16 — Private Resource Encapsulation & Public Interface Projection `[ADOPTED]`
- **Binds:** `E02` (establishes resource pattern for `E03`–`E06`)
- **Prevents:** Leaking internal `HttpClient` or `MerchantCredentials` into published `.d.mts`/`.d.cts` declarations, or exposing credentials through `client.sessions`.
- **Rule:** `Kashier` constructs `this.sessions` privately from `#http` and `#credentials` and exposes it typed strictly as the public `SessionsResource` interface — never exporting an internal constructor that accepts `HttpClient` or `MerchantCredentials`.
- **Why:** Preserves strict tenant isolation (`INV-1`) and clean zero-`any` dual `.d.mts`/`.d.cts` declarations (`INV-6`, `OKR-2`).

### AD-17 — Ergonomic Session Creation Defaults, Auto-Injected `merchantId`, & Raw URL Pre-Flight Guard `[ADOPTED]`
- **Binds:** `E02`, `E05`
- **Prevents:** Cross-tenant `merchantId` drift, HTTP `400` failures from URI-encoded `merchantRedirect` (`OQ-3`) or `{ merchantId }` objects on `connectedAccount` (`OQ-1`), and breaking API changes when `E05` adds recurring schedules.
- **Rule:** `client.sessions.create()` always injects `merchantId` from `#credentials.merchantId`, defaults `type` to `'one-time'` and `display` to `'en'`, serializes `expireAt: string | Date` to ISO 8601 and `allowedMethods: string | readonly SessionAllowedMethod[]` to a comma-separated string, enforces `connectedAccount?: string`, required `customer`, and raw `http:`/`https:` `merchantRedirect` (and optional `serverWebhook`) pre-flight (throwing `KashierConfigError`), and exposes `CreatePaymentSessionBaseParams` + generic `CreatePaymentSessionParams<TAgreement>` forwarding `saveCard`, `interactionSource`, and `agreement` cleanly for `E05`.
- **Why:** Eliminates boilerplate and catches verified Kashier wire traps locally (`OKR-1`, `OKR-3`) while maintaining strict `ChargeCurrency` vs. `DisplayCurrencyCode` separation (`INV-6`).

### AD-18 — Fail-Closed 10-Field Redirect Verifier with Parameter-Pollution Defense `[ADOPTED]`
- **Binds:** `E02`
- **Prevents:** Kashier's confirmed JavaScript `"undefined"` serialization bug, timing side-channels, duplicate query-parameter pollution (`?amount=10&amount=999`), relative-URL parsing drift across frameworks, or framework lock-in on Next.js/Elysia/Cloudflare Workers.
- **Rule:** Redirect verification accepts full URL strings, relative `/path?query` strings, raw query strings, `URL`, `URLSearchParams`, or `Readonly<Record<string, string | readonly string[] | null | undefined>>`, builds the fixed non-alphabetical 10-field canonical string coercing absent (`null`/`undefined`) fields to literal `'null'` while preserving empty `""`, excludes `mode` and `signature`, fails closed on any duplicate signed key or `signature`, delegates constant-time HMAC-SHA256 verification to `verifyHmacSha256Hex`, and exposes paired `verifyRedirectSignature` (`Promise<boolean>`) and `parseRedirectParams` (`Promise<VerifiedRedirectParams>`, throwing `KashierSignatureError` with structured `code`) on both root `kashier-sdk` and bound `client.sessions`.
- **Why:** Directly enforces fail-closed Web Crypto verification (`INV-2`, `INV-3`, `AD-6`) and clears `OKR-1`/`OKR-3` zero-signature-bug targets across Node 20+, Bun, and `workerd`.

### AD-19 — Strict List Query Whitelisting & Raw-Faithful Non-Double-Nested Session Responses `[ADOPTED]`
- **Binds:** `E02`
- **Prevents:** HTTP `400` rejections from unrecognized or `undefined` query parameters on `GET /v3/payment/sessions`, double-nested `.data.data` list envelopes, silent `undefined` returns on malformed status wrappers, or type mismatches against Kashier's `"NA"` sentinels and numeric `paymentParams.amount` responses.
- **Rule:** `client.sessions.list()` whitelists strictly `{ page?, limit? }` (validating positive integers pre-flight, stripping runtime `undefined`, and omitting query when unset) and returns `PaymentSessionListResponse` preserving Kashier's raw paginated envelope; `client.sessions.getStatus()` unwraps the outer `{ message, data }` transport envelope (throwing `KashierApiError` if `data` is missing/non-object) to return raw-faithful `PaymentSessionDetails` with explicit `string | NotApplicableSentinel` fields and HTTP `200` business-outcome pass-through; `PaymentSessionParamsEcho.amount` is typed `number | string` matching empirical `OQ-1`/`OQ-3` fixtures.
- **Why:** Guarantees raw wire fidelity (`AD-5`, `INV-6`) and truthful HTTP `200` handling (`AD-4`, `C5`) without inventing fragile wrapper layers.

## Spine impact and deferred

### Parent Architecture Spine Updates
- **Contract index registration:** Registered the `E02` row (`Payment Sessions v3 & Redirect Verification Contract`) in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#contract-index) as `Active`, pointing to `../tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml`.
- **No parent `AD-n` conflicts:** `AD-16`–`AD-19` operate strictly inside parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-15`.

### Deferred to `bmad-build` (Per-Story Implementation Details)
- Internal helper file organization inside `src/resources/` (e.g., whether redirect verification and iframe types live directly in `src/resources/sessions.ts` or private helper modules imported by `src/resources/sessions.ts` and `src/index.ts`).
- Specific Vitest unit/contract test file names and fixture helper layout under `test/unit/`, `test/contract/`, `test/runtime/`, and `test/integration/`.
- Exact JSDoc prose phrasing for the `windegp/wind-cloudflare#64` wallet redirect advisory and `apiKey` redaction reminder on `PaymentSession`.

## Open questions

- **OQ-E02-1 — Live `GET /v3/payment/sessions` pagination envelope & query-param acceptance `[RESOLVED]`:** Empirically confirmed against `test-api.kashier.io/v3/payment/sessions` in Story `2.3` (commit `4504901`, recorded in [`oq-e02-1-sessions-list.json`](../../../../../test/contract/fixtures/oq-e02-1-sessions-list.json) and locked in [`adr-sessions-list-wire-contract.md`](../../../../../docs/decisions/adr-sessions-list-wire-contract.md)): returns `{ message: "success", data: [...], pagination: { total, limit, page, pages }, stats: { paidOrders, unpaidOrders } }` without `.data.data` double-nesting; `page` and `limit` are accepted and enforced when passed (`?page=1&limit=1` returns `data.length === 1`), while omitted query params return all matching records; list items are summarized projections omitting create-only fields (`sessionUrl`, `expireAt`, `failureAttempts`, `history`, `webhookNotifications`). Live `getStatus()` on freshly `CREATED` sessions also omits `method`, so `PaymentSessionDetails.method` and `paymentChannel` are typed optional `string | NotApplicableSentinel | undefined`.
