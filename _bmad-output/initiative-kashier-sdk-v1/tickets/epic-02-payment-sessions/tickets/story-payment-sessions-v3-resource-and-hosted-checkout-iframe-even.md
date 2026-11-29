---
id: 1
type: story
title: "Payment Sessions v3 resource and Hosted Checkout iframe event contracts"
parent: epic-02-payment-sessions
covers: [R1, R2, R3]
after: ['1.1', '1.2', '1.3']
refined: true
hitl: false
risk: medium
---

# Payment Sessions v3 resource and Hosted Checkout iframe event contracts

## Description

Built on Epic 01's `Kashier` client, `HttpClient` transport, shared base types/sentinels, and recorded `OQ-1`/`OQ-3` sandbox fixtures, this story delivers the core checkout-initiation and session-inspection vertical slice (`client.sessions.create`, `client.sessions.list`, and `client.sessions.getStatus`) plus zero-dependency Hosted Checkout iframe `postMessage` types and runtime guard (`KASHIER_CHECKOUT_ORIGIN`, `KashierIframeMessage`, `isKashierIframeMessage`). It attaches the private `SessionsResource` seam onto `Kashier` and exports the session/iframe surface that Story 2 extends with constant-time redirect callback verification and cross-runtime packaging gates.

## Requirements

1. **Private `client.sessions` attachment and strict tenant isolation** (R1)
   **Given** two concurrent `Kashier` instances configured for distinct `'test'` and `'live'` tenants without any `process.env` variables set
   **When** callers access `client.sessions` and inspect each client via `Object.keys`, `Object.getOwnPropertyNames`, `JSON.stringify`, and runtime inspection
   **Then** each instance exposes a read-only `sessions` resource backed solely by its own private transport and credentials with zero shared module-level state and zero credential exposure
   **And** `SessionsResource` is exposed strictly as a public TypeScript interface without exporting any internal transport or credential types.

2. **Payment Session v3 creation, defaults, serialization, and `OQ-1`/`OQ-3` wire fidelity** (R1)
   **Given** valid `CreatePaymentSessionParams` (including `Date` or ISO-string `expireAt`, string or typed array `allowedMethods`, typed `defaultMethod`, optional `connectedAccount` string MID, required `customer`, raw `merchantRedirect`, optional `redirectMethod: null`, and runtime `undefined` optional fields) and mocked responses matching the recorded `OQ-1` and `OQ-3` sandbox fixtures
   **When** `client.sessions.create(params, options?)` executes
   **Then** it sends `POST /v3/payment/sessions` to the `api` host with `secretAndApiKey` auth (`Authorization` and `api-key`), `0` default retries, and no fabricated `Idempotency-Key` header, auto-injecting `merchantId` from the owning client and defaulting `type` to `'one-time'` and `display` to `'en'`
   **And** it serializes `Date` `expireAt` to ISO 8601 and array `allowedMethods` via comma join, omits runtime `undefined` top-level and nested `customer` properties while preserving explicit `redirectMethod: null`, returns the flat raw-faithful `PaymentSession` payload (including `sessionUrl` and `paymentParams.amount` accepting `number | string`), and documents via JSDoc not to log unredacted `PaymentSession` objects because Kashier echoes `apiKey`.

3. **Pre-flight creation guards, currency separation, and `E05` recurring seam** (R1)
   **Given** invalid session creation inputs (blank `amount` or `order`, non-`ChargeCurrency` currency, blank or invalid `expireAt` / invalid `Date`, pre-URI-encoded or non-`http:`/`https:` `merchantRedirect` or `serverWebhook`, missing/null `customer` or `customer` lacking both non-empty `email` and `reference`, non-string or blank `connectedAccount` such as `{ merchantId }`, blank `allowedMethods` array entries, invalid `type` or `display`, or non-positive/non-integer `maxFailureAttempts`) as well as valid inputs using `currencyConversionDefault` and recurring-consent fields (`saveCard`, `retrieveSavedCard`, `enable3DS`, `interactionSource`, `agreement`)
   **When** `client.sessions.create()` validates and serializes the call
   **Then** every invalid input throws `KashierConfigError` pre-flight before issuing any HTTP request
   **And** strict TypeScript compilation enforces `ChargeCurrency` (`'EGP' | 'USD' | 'GBP' | 'EUR'`) separately from display-only `DisplayCurrencyCode` (`currencyConversionDefault`), while `CreatePaymentSessionBaseParams` and generic `CreatePaymentSessionParams<TAgreement>` forward `saveCard`, `retrieveSavedCard`, `enable3DS`, `interactionSource`, and `agreement` verbatim when defined for downstream `epic-05-tokens-recurring`.

4. **Payment Session listing with strict query whitelisting and raw pagination** (R2)
   **Given** calls to `client.sessions.list(params?, options?)` with no arguments, with `{ page: undefined, limit: undefined }`, with valid positive integer `{ page, limit }`, with extra unrecognized keys, and with invalid `page`/`limit` values (`0`, negative, non-integer, `NaN`)
   **When** `client.sessions.list()` executes
   **Then** invalid `page` or `limit` values throw `KashierConfigError` pre-flight, runtime `undefined` and non-whitelisted keys are omitted, and requests with neither `page` nor `limit` omit the query string completely
   **And** valid calls send `GET /v3/payment/sessions` to the `api` host with `secretKey` auth under safe `GET` retry policy and return the raw paginated `PaymentSessionListResponse` without double-nesting `.data.data`.

5. **Payment Session status lookup across all `14` `SessionStatus` values, `"NA"` sentinels, and HTTP `200` pass-through** (R2)
   **Given** calls to `client.sessions.getStatus(sessionId, options?)` with a blank `sessionId`, a valid `sessionId` needing URL encoding, HTTP `200` `{ message, data }` responses spanning all `14` `SessionStatus` values (including business-level outcomes `FAILED`, `EXPIRED`, `REJECTED`, `ABANDONED`, `PENDING`, `AUTHORIZED`, `REFUNDED`, `PARTIALLY_REFUNDED`, `REFUND_PENDING`, `VOIDED`, `REVERSED`) containing `"NA"` sentinel fields, and a malformed HTTP `200` response missing an object `data` property
   **When** `client.sessions.getStatus()` executes
   **Then** blank `sessionId` throws `KashierConfigError` pre-flight, valid calls send `GET /v3/payment/sessions/{encodeURIComponent(sessionId)}/payment` to the `api` host with `secretKey` auth under safe `GET` retry policy, and valid `{ message, data }` envelopes unwrap cleanly to raw-faithful `PaymentSessionDetails` without throwing on HTTP `200` business-level outcomes, with the exported `SESSION_STATUSES` constant enumerating all `14` `SessionStatus` values
   **And** `"NA"` sentinel fields (`method`, `orderId`, `paymentChannel`, `rfsDate`, `lastTransactionType`, `issuerAuthorizationCode`) remain raw-faithful and interoperate with `isNotApplicableSentinel` and `normalizeSentinel`, while malformed HTTP `200` envelopes throw `KashierApiError` (`httpStatus: 200`, scrubbed `rawBody`).

6. **Hosted Checkout iframe `postMessage` union types and zero-DOM runtime guard** (R3)
   **Given** valid payloads for all `9` raw-iframe and checkout-script `postMessage` events (`contentLoaded`, `paymentSuccess`, `urlRedirection`, `closeIframe`, `success`, `failure`, `merchantStoreRedirect`, `iframeLoaded`, `iframeHide`) alongside invalid inputs (`null`, primitives, arrays, unknown `message` strings, `urlRedirection` missing string `params.redirectUrl`, and `merchantStoreRedirect` with non-object `params`)
   **When** consumers import `KASHIER_CHECKOUT_ORIGIN`, `KashierIframeMessage`, and `isKashierIframeMessage` from root `kashier-sdk`
   **Then** `KASHIER_CHECKOUT_ORIGIN` equals `'https://payments.kashier.io'`, `isKashierIframeMessage` narrows valid payloads and returns `false` on all invalid payloads with zero DOM, framework, or `node:*` dependencies
   **And** JSDoc warns consumers never to treat client-side `paymentSuccess` `postMessage` events as authoritative payment settlement.

7. **Cross-runtime offline verification and strict Web-Standard build check** (R1, R2, R3)
   **Given** the Epic 02 Story 1 session resource, iframe contracts, and updated client/export manifest assertions
   **When** offline Vitest unit and contract suites run on both **Node 20+** and **Bun**, alongside strict Web-Standard build typecheck (`exactOptionalPropertyTypes: true`), workspace typecheck, and Biome check
   **Then** `100%` of offline unit and contract tests pass identically on Node 20+ and Bun with zero `any` in public types, zero `node:*` imports, and zero `process.env` reads in runtime source.

## Boundaries

- Must not change: Existing Epic 01 `Kashier` constructor validation, `client.crypto` behavior, `HttpClient` dual-host/auth/retry/telemetry semantics, 8-shape error redaction, or `ChargeCurrency`/`"NA"` sentinel helper contracts.
- Out of scope for this story: Redirect callback signature verification (`verifyRedirectSignature`, `parseRedirectParams`, `REDIRECT_SIGNATURE_FIELDS`), full `tsdown`/`attw`/`publint` and Miniflare `workerd` packaging gates for the completed Epic 02 surface (Story 2), and opt-in live sandbox integration tests / `OQ-E02-1` live confirmation (Story 3).
- Out of scope for this epic: Legacy query-string HPP / `kashier-checkout.js`, UI/React/Next.js components, framework route handlers, order mutations (`epic-03-orders-reconciliation`), webhooks (`epic-04-webhooks`), and recurring billing schedule fields beyond `SessionAgreementBase` (`epic-05-tokens-recurring`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/epic-02-payment-sessions.md, sections Requirements (R1, R2, R3), Constraints (C1, C2, C4, C5, C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-4, AD-5, AD-7, AD-10), Consistency conventions, Capability map
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-1, OQ-3
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-16, AD-17, AD-19)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml, sections public_exports_delta, client_attachment, sessions_resource (create, list, getStatus), domain_types, iframe_post_message
