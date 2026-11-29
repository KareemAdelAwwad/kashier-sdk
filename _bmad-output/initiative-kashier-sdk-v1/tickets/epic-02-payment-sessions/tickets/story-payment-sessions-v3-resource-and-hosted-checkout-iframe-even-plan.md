---
title: 'Payment Sessions v3 resource and Hosted Checkout iframe event contracts'
type: feature
ticket: 1
created: '2026-11-29'
status: built
baseline_revision: 'b03d5c75b0088914e4430ae93694dce175007784'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `Kashier` currently exposes only core `crypto` primitives and retains a placeholder `#http` field, leaving backends without typed Payment Sessions v3 operations (`client.sessions`) or Hosted Checkout iframe `postMessage` contracts.

**Approach:** Implement `src/resources/sessions.ts` with a privately constructed, frozen `SessionsResource` (`create`, `list`, `getStatus`) attached to `Kashier.sessions`, plus `SESSION_STATUSES`, `KASHIER_CHECKOUT_ORIGIN`, `KashierIframeMessage`, and `isKashierIframeMessage`, exported from `src/index.ts` and verified offline against `OQ-1`/`OQ-3` fixtures on Node 20+ and Bun.

## Boundaries & Constraints

**Always:**
- Enforce tenant isolation (`INV-1`, `AD-16`): build `this.sessions` privately from `#http` and `#credentials` behind public interface `SessionsResource` with zero shared module state, zero `process.env` reads in `src/`, and no exported internal transport/credential types.
- Maintain strict Web-Standard types (`exactOptionalPropertyTypes: true` with explicit `| undefined`, zero `any` in public types, zero `node:*`/DOM/framework deps).
- Match `contract.yaml` wire rules (`AD-17`, `AD-19`, `OQ-1`, `OQ-3`), separate `ChargeCurrency` from display-only `DisplayCurrencyCode`, and preserve the `E05` recurring seam (`CreatePaymentSessionBaseParams`, generic `CreatePaymentSessionParams<TAgreement>` forwarding `saveCard`, `retrieveSavedCard`, `enable3DS`, `interactionSource`, `agreement`).
- Document via JSDoc: (1) do not log unredacted `PaymentSession` objects (`apiKey` echo), and (2) never treat client-side `paymentSuccess` `postMessage` events as authoritative settlement.

**Never:**
- Do not modify Epic 01 constructor validation, `client.crypto`, `HttpClient`, error/redaction helpers, `src/types/common.ts`, or recorded fixture JSON files.
- Do not implement Story `2.2` scope: redirect callback verification (`verifyRedirectSignature`, `parseRedirectParams`, `REDIRECT_SIGNATURE_FIELDS`, redirect types) or full `tsdown`/`attw`/`publint`/Miniflare `workerd` packaging gates.
- Do not implement Story `2.3` scope (opt-in live sandbox integration / `OQ-E02-1`), legacy HPP/`kashier-checkout.js`, UI/framework handlers, orders (`E03`), webhooks (`E04`), or recurring schedule fields beyond `SessionAgreementBase` (`E05`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| `sessions.create` valid | Valid `CreatePaymentSessionParams` (`Date`/ISO `expireAt`, string/array `allowedMethods`, `defaultMethod`, `connectedAccount` string, `customer`, raw `merchantRedirect`, `redirectMethod: null`, runtime `undefined` optional/customer keys, `currencyConversionDefault`, `E05` fields) | `POST /v3/payment/sessions` (`api`, `secretAndApiKey`, `0` retries, no `Idempotency-Key`); injects owning `merchantId`; defaults `type: 'one-time'`, `display: 'en'`; serializes `Date` to ISO 8601 & array `allowedMethods` via `,`; omits runtime `undefined` top-level & `customer` keys while preserving `redirectMethod: null`; forwards `E05` fields verbatim; returns flat `PaymentSession` (`paymentParams.amount: number \| string`) | No error expected |
| `sessions.create` invalid | Blank `amount`/`order`; non-`ChargeCurrency`; blank/invalid `expireAt` or invalid `Date`; pre-encoded or non-`http:`/`https:` `merchantRedirect`/`serverWebhook`; missing/null `customer` or lacking both non-empty `email` and `reference`; non-string/blank `connectedAccount` (`{ merchantId }`); blank `allowedMethods` items; invalid `type`/`display`/`redirectMethod`; non-positive/non-int `maxFailureAttempts` | Rejects pre-flight before issuing any HTTP request | Throws `KashierConfigError` |
| `sessions.list` | No args, `{ page: undefined, limit: undefined }`, valid `{ page, limit }`, extra unknown keys, or invalid `page`/`limit` (`0`, negative, non-int, `NaN`) | `GET /v3/payment/sessions` (`api`, `secretKey`, safe `GET` retries); strips `undefined` and unrecognized keys; omits query string when neither `page` nor `limit` is set; returns raw `PaymentSessionListResponse` (no `.data.data`) | Invalid `page`/`limit` throws `KashierConfigError` pre-flight |
| `sessions.getStatus` | Blank `sessionId`; valid `sessionId` needing URL encoding; HTTP `200` `{ message, data }` across all `14` `SessionStatus` values (`SESSION_STATUSES`) including business outcomes (`FAILED`, `EXPIRED`, `REJECTED`, `ABANDONED`, `PENDING`, `AUTHORIZED`, `REFUNDED`, `PARTIALLY_REFUNDED`, `REFUND_PENDING`, `VOIDED`, `REVERSED`) with `"NA"` sentinels (`method`, `orderId`, `paymentChannel`, `rfsDate`, `lastTransactionType`, `issuerAuthorizationCode`) | `GET /v3/payment/sessions/{encodeURIComponent(sessionId)}/payment` (`api`, `secretKey`, safe `GET` retries); unwraps `{ message, data }` to raw-faithful `PaymentSessionDetails` without throwing on HTTP `200` outcomes; `"NA"` fields work with `isNotApplicableSentinel`/`normalizeSentinel` | Blank `sessionId` throws `KashierConfigError`; malformed `200` (missing plain-object `data`) throws `KashierApiError` (`httpStatus: 200`, scrubbed `rawBody`) |
| `isKashierIframeMessage` | Valid payloads for all `9` events (`contentLoaded`, `paymentSuccess`, `urlRedirection`, `closeIframe`, `success`, `failure`, `merchantStoreRedirect`, `iframeLoaded`, `iframeHide`) vs. `null`, primitives, arrays, unknown `message`, `urlRedirection` lacking string `params.redirectUrl`, `merchantStoreRedirect` with non-object `params` | `KASHIER_CHECKOUT_ORIGIN === 'https://payments.kashier.io'`; narrows all `9` valid variants and returns `false` on invalid inputs with zero DOM/Node deps | Never throws |

</frozen-after-approval>

## Code Map

- `src/client.ts` (L16–72) -- `Kashier` with private `#credentials`, `#config`, `#http`, frozen `this.crypto`, and `void this.#http;` (L69–70). Attach `readonly sessions: SessionsResource`; remove placeholder.
- `src/core/http.ts` (L166–189, L259) & `src/core/types.ts` (L51–82) -- Reuse `HttpClient.request<T>(spec: RequestSpec)`, `RequestOptions`, `MerchantCredentials`. Do not modify.
- `src/core/errors.ts` (L143–146, L221–233, L311–372) -- Reuse `KashierConfigError`, `KashierApiError`, `redactObject`. Do not modify.
- `src/types/common.ts` (L4–53) -- Reuse `ChargeCurrency`, `NotApplicableSentinel`, `isNotApplicableSentinel`, `normalizeSentinel`. Do not modify.
- `src/index.ts` (L1–44) -- Root entry (20 values). Export 3 new values (`KASHIER_CHECKOUT_ORIGIN`, `SESSION_STATUSES`, `isKashierIframeMessage`) and the 31 non-redirect types from `contract.yaml`.
- `test/contract/fixtures/oq-1-connected-account.json`, `oq-3-session-fields.json` -- Recorded `POST /v3/payment/sessions` fixtures (`paymentParams.amount: number`). Read-only.
- `test/unit/client.test.ts` (L116–117, L248–273) -- Pins `Object.keys(client)`, `Object.getOwnPropertyNames(client)`, and root `Object.keys(sdk)`.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/sessions.ts` -- Create Payment Sessions v3 resource (`SESSION_STATUSES`, `KASHIER_CHECKOUT_ORIGIN`, 31 session/iframe types per `contract.yaml`, `isKashierIframeMessage`, pre-flight guards, payload/query serializers, `getStatus` unwrapper, internal `createSessionsResource(http, credentials)` returning `Object.freeze({ create, list, getStatus })`, required JSDoc warnings) -- Delivers R1–R3 behind public `SessionsResource`.
- [x] `src/client.ts` & `src/index.ts` -- Attach `readonly sessions: SessionsResource` on `Kashier` (removing `void this.#http;`) and export the 3 Story 2.1 values and 31 types from `src/index.ts` -- Exposes the public client and root surface without leaking internals.
- [x] `test/unit/client.test.ts` -- Update client key (`['crypto', 'merchantId', 'mode', 'sessions']`) and root export (23 values) manifests; add concurrent `'test'`/`'live'` `client.sessions` isolation and non-leakage tests -- Covers Requirement 1.
- [x] `test/unit/sessions.test.ts` -- Unit-test all I/O Matrix cases (`create` defaults/serialization/guards/`E05` passthrough/`ChargeCurrency` vs. `DisplayCurrencyCode` type tests, `list` whitelisting/guards/retries, `getStatus` 14 statuses/`"NA"` sentinels/HTTP `200` outcomes/malformed `200`, and `isKashierIframeMessage` 9 valid + invalid payloads) -- Covers Requirements 2–6.
- [x] `test/contract/sessions.contract.test.ts` -- Offline contract tests against `oq-1-connected-account.json` and `oq-3-session-fields.json` verifying `client.sessions.create()` wire serialization, dual-header auth, `0` retries, no `Idempotency-Key`, and raw-faithful `PaymentSession` (`paymentParams.amount: number | string`) -- Covers empirical `OQ-1`/`OQ-3` fidelity.

**Acceptance Criteria:**
- Given two concurrent `'test'` and `'live'` `Kashier` instances with no `process.env` set, when callers use `client.sessions` and inspect via `Object.keys`, `Object.getOwnPropertyNames`, `JSON.stringify`, and `Object.isFrozen(client.sessions)`, then each instance uses only its own private transport/credentials with zero shared state or credential leakage.
- Given the Story 2.1 source and tests, when offline Vitest runs on both Node 20+ and Bun alongside `typecheck:build`, `typecheck`, and `lint`, then 100% of offline unit and contract tests pass identically with zero `any` in public types, zero `node:*` imports, and zero `process.env` reads under `src/`.

## Implementation Notes

- Delivered `src/resources/sessions.ts`, `src/client.ts`, `src/index.ts`, and unit/contract suites (`test/unit/client.test.ts`, `test/unit/sessions.test.ts`, `test/contract/sessions.contract.test.ts`).
- Patched all 4 `quick` review findings (dot-segment `sessionId` guard, explicit `=== undefined` checks on `type`/`display`, `^https?://` prefix check in `validateHttpUrl`, and `503` retry-suppression contract test) and re-verified 94/94 tests on Node 20+ and Bun, `typecheck:build`, `typecheck`, `lint`, and static `src/` audit.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — Verdicts: 0 high, 1 medium, 3 low, 0 false, 0 maybe-false

| Finding | Verdict | Route | Evidence / Action |
|---------|---------|-------|-------------------|
| `src/resources/sessions.ts:864-865` (`getStatus` dot-segment traversal on `.` / `..`) | `medium` | `patch` | Verified against `src/core/http.ts:171-180`: `encodeURIComponent('.')`/`'..'` stays unencoded and WHATWG `new URL` normalizes `/v3/payment/sessions/../payment` to `/v3/payment/payment`. Patched by rejecting `.` and `..` in `getStatus` with `KashierConfigError` + unit tests. |
| `src/resources/sessions.ts:680-688` (`type`/`display` `??` treats `null` as omitted) | `low` | `patch` | Verified: `params.type ?? 'one-time'` and `params.display ?? 'en'` silently default runtime `null` instead of throwing `KashierConfigError`, unlike sibling optional validators (`!== undefined`). Patched with explicit `=== undefined` checks + unit tests. |
| `src/resources/sessions.ts:535-549` (`validateHttpUrl` accepts slashless/backslash `https:host` URLs) | `low` | `patch` | Verified: WHATWG `new URL('https:example.com/cb')` and `new URL('http:\\\\example.com/cb')` succeed while `validateHttpUrl` returns the raw malformed string. Patched by requiring `/^https?:\/\//i` prefix before `new URL()` + unit tests. |
| `test/contract/sessions.contract.test.ts:52-107` (`0 retries` not exercised on HTTP `200`) | `low` | `patch` | Verified: `mockFetch` always returned `200` on attempt 0 so `maxRetries: 2` retry suppression was not exercised inside the contract test file. Patched by adding a retryable `503` contract check asserting 1 attempt with `maxRetries: 2`. |

## Design Notes

- **Encapsulation (`AD-16`):** Export `createSessionsResource` only from `src/resources/sessions.ts` for `src/client.ts` (never from `src/index.ts`) and freeze the returned object (`Object.freeze<SessionsResource>({ create, list, getStatus })`) to mirror `this.crypto`.
- **Safe serialization & scrubbing:** Assemble the `create` body explicitly from validated keys with `merchantId: credentials.merchantId` set unconditionally (blocking JS spoofing), stripping `undefined` keys while keeping `redirectMethod: null`. On malformed `getStatus` HTTP `200` bodies, pass `redactObject(response, [credentials.secretKey, credentials.paymentApiKey])` as `rawBody` to `KashierApiError` so legacy unprefixed secrets are scrubbed.

## Verification

**Commands:**
- `npm test` -- expected: 100% offline unit + contract Vitest suite passes on Node 20+
- `bunx --bun vitest run` -- expected: 100% offline unit + contract Vitest suite passes on Bun
- `npm run typecheck:build` -- expected: 0 errors under `tsconfig.build.json` (`exactOptionalPropertyTypes: true`, `"types": []`)
- `npm run typecheck` -- expected: 0 errors across workspace
- `npm run lint` -- expected: 0 Biome errors
- Static grep check on `src/` for `node:`, `process.env`, and public `any` -- expected: 0 matches
