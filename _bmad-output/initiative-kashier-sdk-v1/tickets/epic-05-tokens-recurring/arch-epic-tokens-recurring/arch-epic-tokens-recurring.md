---
title: "Epic 05: Saved Cards & Recurring Billing (CIT / MIT) — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-12-01"
updated: "2026-12-01"
sources:
  - "../epic-05-tokens-recurring.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
  - "../../../../research-kashier-payment-gateway-api/digests/d3-r1-1.md"
  - "../../../../research-kashier-payment-gateway-api/digests/d4-r1-1.md"
  - "../../../../research-kashier-payment-gateway-api/digests/verify-d1-d3.md"
  - "../../../../research-kashier-payment-gateway-api/digests/verify-d4-d5.md"
  - "../../../../research-kashier-payment-gateway-api/imports/openapi.yaml"
  - "../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md"
  - "../../../../../test/contract/fixtures/probe-summary.json"
  - "../../../../../test/contract/fixtures/oq-2-cards-auth.json"
  - "../../../../../test/contract/fixtures/oq-3-session-fields.json"
  - "../../../../../test/contract/fixtures/oq-4-pay-with-token.json"
  - "../../epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml"
  - "../../epic-04-webhooks/arch-epic-webhooks/contract.yaml"
  - "../../../../../AGENTS.md"
---

# Epic 05: Saved Cards & Recurring Billing (CIT / MIT) — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, and binding parent/sibling decisions
- [Codebase grounding](#codebase-grounding) — Live `E01`–`E04` modules inspected and exact extension seams for `E05`
- [Story seam contracts](#story-seam-contracts) — Modular `src/resources/tokens/` layout, `E02` recurring session extension, `E04` webhook pairing, CIT/MIT Pay-with-Token, `MEEZA_NOT_ALLOWED`, and CVV/PAN redaction (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — End-to-end SaaS recurring vaulting & MIT charge sequence, CIT 3DS vs. MIT state flow, and `TokensResource` outcome classification
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-29`–`AD-34`) verified against OKRs and invariants
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index and Capability Map updates plus details deferred to `bmad-build`
- [Open questions](#open-questions) — Unprobed live wire observations (`OQ-E05-1`–`OQ-E05-5`) flagged for the opt-in sandbox story

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-05-tokens-recurring.md`](../epic-05-tokens-recurring.md) (`R1`–`R5`, `C1`–`C6`; no `prd-epic` needed per epic Notes)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Phase 0 Research & OpenAPI spec: [`research-kashier-payment-gateway-api.md`](../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md), [`d3-r1-1.md`](../../../../research-kashier-payment-gateway-api/digests/d3-r1-1.md), [`d4-r1-1.md`](../../../../research-kashier-payment-gateway-api/digests/d4-r1-1.md), [`verify-d1-d3.md`](../../../../research-kashier-payment-gateway-api/digests/verify-d1-d3.md), [`verify-d4-d5.md`](../../../../research-kashier-payment-gateway-api/digests/verify-d4-d5.md), [`openapi.yaml`](../../../../research-kashier-payment-gateway-api/imports/openapi.yaml)
- Empirical sandbox probe ADR & fixtures: [`adr-sandbox-probe-wire-contracts.md`](../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md) (`OQ-2`, `OQ-3`, `OQ-4`), [`probe-summary.json`](../../../../../test/contract/fixtures/probe-summary.json), [`oq-2-cards-auth.json`](../../../../../test/contract/fixtures/oq-2-cards-auth.json), [`oq-3-session-fields.json`](../../../../../test/contract/fixtures/oq-3-session-fields.json), [`oq-4-pay-with-token.json`](../../../../../test/contract/fixtures/oq-4-pay-with-token.json)
- Sibling contracts: Payment Sessions [`contract.yaml`](../../epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml), Webhooks [`contract.yaml`](../../epic-04-webhooks/arch-epic-webhooks/contract.yaml)
- Repository engineering rules: [`AGENTS.md`](../../../../../AGENTS.md) (§1–§6)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` (SaaS billing) and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass, all `8` error shapes normalized, and live wire contracts verified (or union-typed where account-gated, e.g., `OQ-4`) before `v1.0` freeze; `Good` = Passable + opt-in test-mode sandbox integration suite green.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent & sibling decisions (inherited read-only):**
- From [Architecture Spine](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions): **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Async constant-time Web Crypto & isolated canonicalizers (`AD-6`)**, **Safe `GET`-only retries & protected auth headers (`AD-7`)**, **Redacted telemetry hooks (`AD-8`)**, **Dual ESM/CJS packaging with `./webhooks` subpath (`AD-9`)**, and **Pre-freeze sandbox probe gate (`AD-10`)**.
- From [Epic 01](../../epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md#invariants-and-decisions): **Fail-fast credential validation & declarative hash (`AD-11`)** and **Eager secret scrubbing (`AD-12`)**.
- From [Epic 02](../../epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md#invariants-and-decisions): **Private resource encapsulation & public interface projection (`AD-16`)** and **Ergonomic session defaults & raw URL guard (`AD-17`)**.
- From [Epic 03](../../epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md#invariants-and-decisions): **Modular resource layout (`AD-20`)** and **Fail-closed dual root/resource companion helpers (`AD-22`)**.
- From [Epic 04](../../epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md#invariants-and-decisions): **Acyclic `src/webhooks/` subpath isolation (`AD-24`)** and **Hardened OXC AST `audit:dist` subpath verification (`AD-28`)**.

## Codebase grounding

Direct inspection of the shipped `E01`–`E04` codebase confirms every primitive and extension seam `E05` builds on:

| Live Repo File | Observed Current State | `E05` Extension Seam |
| :--- | :--- | :--- |
| [`src/client.ts`](../../../../../src/client.ts) | `Kashier` holds private `#credentials`, `#config`, `#http`, and attaches frozen `crypto`, `sessions`, `orders`, and `webhooks`. Public keys: `['crypto', 'merchantId', 'mode', 'orders', 'sessions', 'webhooks']`. | Attach `readonly tokens: TokensResource` via private `createTokensResource(this.#http, this.#credentials)` frozen with `Object.freeze<TokensResource>` (`INV-1`, `AD-16`, `AD-29`). |
| [`src/core/crypto.ts`](../../../../../src/core/crypto.ts) & [`src/core/auth.ts`](../../../../../src/core/auth.ts) | Already implement `createTokenizationHash` (`/?tokenization={merchantId}.{customerReference}`), `createOrderHash` (strict `string` `amount` + optional `.{customerReference}`), `create3dsResumeHash`, and `buildRequestHeaders` supporting `auth: 'kashierHash' | 'secretAndHash' | 'secretKey'` with protected headers. | Reused verbatim by `src/resources/tokens/*` — zero new crypto primitives needed (`AD-6`, `AGENTS.md` §2). |
| [`src/core/types.ts`](../../../../../src/core/types.ts) & [`src/core/http.ts`](../../../../../src/core/http.ts) | `ResponseType` is currently `'json' | 'text'` (`http.ts` unconditionally calls `await response.text()`). `HttpClient` scrubs `this.#secrets` + `Kashier-Hash` header, enforces `0` default retries on non-`GET`, and never emits `Idempotency-Key`. | Extend internal `ResponseType` with `'binary'` (`new Uint8Array(await response.arrayBuffer())` + `contentType`/`contentDisposition`, decoding error bytes as UTF-8 on non-2xx) for `GET /v3/payment/tokenization/tokens/export` (`AD-31`), and add internal `extraSecrets?: readonly string[] \| undefined` on `RequestSpec` for request-scoped raw PAN scrubbing on `create()` (`AD-34`). |
| [`src/core/errors.ts`](../../../../../src/core/errors.ts) | `REDACTED_CANONICAL_KEYS` covers `authorization`, `apikey`, `kashierhash`, `secretkey`, `paymentapikey`, `transferapikey`, `xapikey`, `xkashiersignature`, `cookie`, `setcookie`. Missing CVV/PAN keys (`securitycode`, `cvv`, `cvc`, `cvv2`, `pan`, `cardnumber`). | Add `'securitycode'`, `'cvv'`, `'cvc'`, `'cvv2'`, `'pan'`, `'cardnumber'` to `REDACTED_CANONICAL_KEYS` and redact unmasked `card.number` (13–19 digits with no `*`) inside `redactObject()` (`AD-34`). Verified zero existing fixtures under `test/contract/fixtures/` contain these keys. |
| [`src/resources/sessions/types.ts`](../../../../../src/resources/sessions/types.ts) & [`src/resources/sessions/index.ts`](../../../../../src/resources/sessions/index.ts) | Already expose `SessionAgreementType`, `SessionAgreementBase`, `SessionInteractionSource` (`'ECOMMERCE' \| 'MOTO' \| 'RECURRING'`), `SessionSaveCardMode`, and generic `CreatePaymentSessionParams<TAgreement extends SessionAgreementBase = SessionAgreementBase>`. **`index.ts` is already `479` lines.** | Extract validation into `src/resources/sessions/validation.ts` (`AD-29`, keeping both files well under `~500` lines), add `SessionAgreement` extending `SessionAgreementBase` as the default generic parameter, and enforce `customer.reference` pre-flight validation whenever `saveCard`, `retrieveSavedCard: true`, `interactionSource: 'RECURRING'`, or `agreement` is set (`AD-30`). |
| [`src/webhooks/types.ts`](../../../../../src/webhooks/types.ts) | `PaymentWebhookData` already exposes optional `cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card` (`PaymentWebhookCard`), and `agreement` (`PaymentWebhookAgreement`). | Consumed read-only by `E05` callers and contract tests with zero changes to `src/webhooks/*`, guaranteeing `100%` `kashier-sdk/webhooks` subpath isolation (`AD-24`, `AD-29`). |
| [`scripts/audit-dist.mjs`](../../../../../scripts/audit-dist.mjs) | Uses Rolldown OXC AST to enforce zero Node built-ins, zero `process.env`, zero exported `any`, and transitive `dist/webhooks.{mjs,cjs}` isolation, but `WEBHOOKS_FORBIDDEN_STRING_MARKERS` lacks `/v3/cards/` and `/v3/orders` and `FORBIDDEN_HTTP_IDENTIFIER_REGEX` lacks `createTokensResource`. | Add `/\/v3\/cards\//`, `/\/v3\/orders\b/`, and `createTokensResource` (alongside `createSessionsResource`, `createOrdersResource`) to `scripts/audit-dist.mjs` so subpath isolation mechanically guards `E05` (`AD-29`). |
| [`src/index.ts`](../../../../../src/index.ts) & [`test/unit/client.test.ts`](../../../../../test/unit/client.test.ts) | Root `"."` currently exports `44` runtime values; `client.test.ts` pins exact `Object.keys(client)` and root `Object.keys(sdk)`. | Add `6` root value exports (`CARD_BRANDS`, `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, `getTokenChargeOutcome`, `isMeezaNotAllowed` → `50` total) plus `E05` types; update `client.test.ts` manifests (`tokens` on client, `50` root values, zero internal factory leaks). |
| [`test/integration/_env.ts`](../../../../../test/integration/_env.ts) & [`test/runtime/workerd.test.ts`](../../../../../test/runtime/workerd.test.ts) | `loadSandboxEnv()` reads `KASHIER_TEST_{MERCHANT_ID,SECRET_KEY,PAYMENT_API_KEY,TRANSFER_API_KEY}`. Miniflare `workerd` mounts compiled `dist/index.mjs` + `dist/webhooks.mjs`. | Extend `SandboxEnv` with optional `cardToken` (`KASHIER_TEST_CARD_TOKEN`), `agreementId` (`KASHIER_TEST_AGREEMENT_ID`), and `customerReference` (`KASHIER_TEST_CUSTOMER_REFERENCE`); add `workerd` smoke coverage for `client.tokens` (including binary export `Uint8Array`, `Kashier-Hash` signing, CVV/PAN redaction) and recurring `client.sessions.create()`. |

## Story seam contracts

The canonical machine-readable specification for all `E05` modules, public exports, `E02` session extensions, `8` token/charge routes, CIT vs. MIT discriminated unions, `OQ-4` union rules, `MEEZA_NOT_ALLOWED` companion helpers, CVV/PAN redaction rules, and `workerd`/sandbox verification gates lives beside this document in [`contract.yaml`](./contract.yaml). Every optional field on public interfaces explicitly includes `| undefined` to satisfy `exactOptionalPropertyTypes: true` (`INV-6`).

### 1. Acyclic Modular Directory Layout (`src/resources/tokens/` + `src/resources/sessions/validation.ts`)

Per [`AGENTS.md`](../../../../../AGENTS.md) §1 and `C6`, `E05` supersedes the Architecture Spine's single-file `src/resources/tokens.ts` scaffold with focused, acyclic files under `src/resources/tokens/` (each well under `~500` lines, zero sibling cross-imports across `src/resources/*`, and zero imports into `src/webhooks/*`):

| File | Responsibility | Allowed Imports (Strictly Acyclic) |
| :--- | :--- | :--- |
| `src/resources/tokens/pay-types.ts` | Readonly constants (`CARD_BRANDS`, `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`), strict CIT/MIT `PayWithTokenParams` discriminated union, `PayWithTokenResult`, and `TokenChargeAssessment`. | `../../core/errors` (type-only), `../../types/common` (type-only) |
| `src/resources/tokens/types.ts` | Customer `fep` DTOs, merchant `api` DTOs, `TokensResource` interface, and barrel re-exports of `pay-types.ts`. | `../../core/types` (type-only), `./pay-types` |
| `src/resources/tokens/pay-validation.ts` | Pre-flight `KashierConfigError` validation for Pay-with-Token charging (never echoing CVV/secrets): recursive `ccvToken` rejection, strict `string` `order.amount`, CIT/MIT invariants, mutually exclusive `planId`/`plandId`, `connectedAccount`, and `reconciliation` URL checks. | `../../core/errors`, `../../types/common` |
| `src/resources/tokens/validation.ts` | Pre-flight `KashierConfigError` validation (never echoing PAN/CVV/secrets): path-segment traversal guards (rejecting `.`/`..`), customer query validation, PCI-scoped card tokenization body serialization, merchant list query whitelisting (`page`, `limit`, `sortType`), and re-export of `serializePayWithTokenRequest`. | `../../core/errors`, `./types`, `./pay-validation` |
| `src/resources/tokens/outcomes.ts` | Pure synchronous companion helpers (`isMeezaNotAllowed`, `getTokenChargeOutcome`) classifying HTTP `200` `PayWithTokenResult` payloads and `KashierApiError` instances without throwing (`AD-5`, `AD-22`, `AD-33`). | `../../core/errors`, `./pay-types` |
| `src/resources/tokens/customer.ts` | Internal `createCustomerTokenOps(http, credentials)` wiring the `4` `fep` `/v3/cards/*` operations (`listByCustomer`, `get`, `deleteByCustomer`, `create`) with `Kashier-Hash` tokenization auth (`OQ-2`) and `extraSecrets` PAN scrubbing on `create`. | `../../core/http`, `../../core/types`, `./types`, `./validation` |
| `src/resources/tokens/merchant.ts` | Internal `createMerchantTokenOps(http)` wiring the `3` `api` `/v3/payment/tokenization/tokens*` governance operations (`list`, `export`, `delete`) with raw `secretKey` auth and Web-Standard `Uint8Array` binary export (`AD-31`). | `../../core/http`, `../../core/types`, `./types`, `./validation` |
| `src/resources/tokens/pay.ts` | Internal `createPayWithTokenOp(http, credentials)` wiring `POST fep/v3/orders` (`charge`) with `Kashier-Hash` order signing (`amount` strict `string` + `.{customerReference}`), `0` default retries, and HTTP `200` business-decline passthrough (`AD-32`). | `../../core/http`, `../../core/types`, `./types`, `./validation` |
| `src/resources/tokens/index.ts` | Internal `createTokensResource(http, credentials)` (never exported from `src/index.ts`) composing customer, merchant, pay, and outcome ops into frozen `Object.freeze<TokensResource>`, plus barrel re-exports of public types, constants, and outcome helpers. | `../../core/http`, `../../core/types`, `./customer`, `./merchant`, `./outcomes`, `./pay`, `./types` |
| `src/resources/sessions/validation.ts` | Extracted from `src/resources/sessions/index.ts` (`479` lines) to keep both files well under `~500` lines; adds `SessionAgreement` validation, `saveCard`/`retrieveSavedCard`/`interactionSource` runtime checks, and mandatory `customer.reference` guard for card-saving/recurring sessions (`AD-30`). | `../../core/errors`, `../../types/common`, `./types` |

### 2. Backward-Compatible `E02` Recurring Session Extension & `E04` Webhook Pairing

- **`SessionAgreement` (`src/resources/sessions/types.ts`):** Extends `SessionAgreementBase` (`{ type: 'RECURRING' | 'UNSCHEDULED' }`) with optional typed recurring schedule properties (`amountVariability`, `paymentFrequency`, `expiryDate`, `minimumDaysBetweenPayments`, `maximumAmountPerPayment`, `numberOfPayments`, `id`). `CreatePaymentSessionParams<TAgreement extends SessionAgreementBase = SessionAgreement>` defaults to `SessionAgreement`, preserving `100%` compatibility with existing `E02` callers passing minimal `{ type: 'RECURRING' }` or custom `<TAgreement>` generics.
- **Pre-flight `customer.reference` guard (`AD-30`):** When any of `saveCard !== undefined`, `retrieveSavedCard === true`, `interactionSource === 'RECURRING'`, or `agreement !== undefined` is supplied to `client.sessions.create()`, `serializeCreateSessionBody` requires a non-empty trimmed `customer.reference` (throwing `KashierConfigError` before sending the request). Standard one-time sessions without card-saving/recurring consent retain existing `E02` semantics (requiring at least `customer.email` or `customer.reference`).
- **`E04` webhook handoff (`UJ-1`):** Initial checkout sessions never return `cardToken` or `agreementId` synchronously on `POST /v3/payment/sessions`. After customer checkout completes, `client.webhooks.parsePayment()` / `parsePaymentWebhook()` returns verified `PaymentWebhookEvent` whose `data` carries `cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card`, and `agreement` — feeding directly into `client.tokens.charge()` with zero unsafe casts.

### 3. `client.tokens` Endpoint & Auth Matrix (`8` Operations + `2` Companion Helpers)

All mutating endpoints (`POST`, `DELETE`) default strictly to `0` retries (`INV-4`, `AD-7`) and never emit `Idempotency-Key`. All `GET` reads inherit safe `GET` retries (`config.maxRetries`, default `2`).

| Method (`client.tokens.*`) | HTTP Route | Host | Auth | Retries | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- | :---: | :--- |
| `listByCustomer(customerReference, options?)` | `GET /v3/cards/customer` | `fep` | `kashierHash` (`tokenization`) | `GET` (`2`) | Query `{ merchantId, customerReference }` (`merchantId` auto-injected). `OQ-2` verified `Kashier-Hash` alone. Returns raw-faithful `CustomerSavedCardsResponse` (`{ status, messages, response: { paymentMethods } }`). |
| `get(token, params, options?)` | `GET /v3/cards/tokens/{token}` | `fep` | `kashierHash` (`tokenization`) | `GET` (`2`) | Requires `customerReference` (via `params.customerReference`) for `Kashier-Hash` computation (`/?tokenization={merchantId}.{customerReference}`); sends query `{ merchantId, customerReference }`. Rejects `.`/`..` path traversal. Flagged `OQ-E05-3`. |
| `deleteByCustomer(token, customerReference, options?)` | `DELETE /v3/cards/tokens/{token}` | `fep` | `kashierHash` (`tokenization`) | **`0`** | Sends mandatory `merchantId` + `customerReference` query parameters (`OQ-2` verified — omitting `merchantId` returns `404`). Rejects `.`/`..` path traversal. |
| `create(params, options?)` | `POST /v3/cards/tokens` | `fep` | `kashierHash` (`tokenization`) | **`0`** | Standalone PCI-scoped tokenization (prominent PCI DSS SAQ-D JSDoc warning directing non-PCI apps to `client.sessions.create({ saveCard })`). Auto-injects `merchantId` and echoes `customer: { reference }`. Passes raw PAN in internal `extraSecrets` so PAN is never echoed in errors (`AD-34`). Flagged `OQ-E05-3`. |
| `list(params?, options?)` | `GET /v3/payment/tokenization/tokens` | `api` | `secretKey` | `GET` (`2`) | Merchant-wide token & agreement audit. Strict query whitelist: `page`, `limit`, `sortType` (`1 \| -1`); strips `undefined`, never forwards unknown keys. Preserves `{ message, data: SavedCardToken[], pagination }` without double-nesting (`AD-5`). Flagged `OQ-E05-1`. |
| `export(options?)` | `GET /v3/payment/tokenization/tokens/export` | `api` | `secretKey` | `GET` (`2`) | Uses internal `responseType: 'binary'` (`Uint8Array` via `response.arrayBuffer()`), returning `ExportMerchantTokensResult = { data, contentType, contentDisposition }`. Normalizes non-2xx error bytes through `normalizeApiError()`. Flagged `OQ-E05-2`. |
| `delete(token, options?)` | `DELETE /v3/payment/tokenization/tokens/{token}` | `api` | `secretKey` | **`0`** | Merchant-admin revocation without needing `customerReference`. Rejects `.`/`..` path traversal. Returns `DeleteMerchantTokenResponse` (`{ message?, ... }`). Flagged `OQ-E05-1`. |
| `charge(params, options?)` | `POST /v3/orders` | `fep` | `kashierHash` (`order`) | **`0`** | Strict CIT vs. MIT discriminated union (`PayWithTokenParams`). Order hash over `/?payment={merchantId}.{order.reference}.{order.amount}.{order.currency}.{customer.reference}` with strict `string` `order.amount` (`AD-6`). Returns HTTP `200` business declines/3DS outcomes without throwing (`AD-5`). Flagged `OQ-E05-4`. |
| `getChargeOutcome(input)` | *(pure sync)* | — | — | — | Classifies `PayWithTokenResult` into `'captured' \| 'authentication_required' \| 'declined' \| 'pending' \| 'unknown'` with `requires3DS`, `redirectUrl`, `isMeezaNotAllowed`, and `reason`. Also exported on root `kashier-sdk`. |
| `isMeezaNotAllowed(input)` | *(pure sync)* | — | — | — | Fail-closed boolean guard detecting `MEEZA_NOT_ALLOWED` across both HTTP `200` `PayWithTokenResult` payloads and caught `KashierApiError` instances. Also exported on root `kashier-sdk`. |

### 4. CIT vs. MIT Charging, `OQ-4` Strategy & Zero `ccvToken`

| Variant | `interactionSource` | `securityCode` (CVV) | `agreement` | `enable3DS` | `installments` (`OQ-4`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CIT (Checkout)** | `'ECOMMERCE'` | **Required** (3–4 digit string; never `ccvToken`) | Forbidden (`never`) | Optional boolean (default `true`) | Optional mutually exclusive `{ planId: string } \| { plandId: string }` |
| **MIT (MOTO)** | `'MOTO'` | Forbidden (`never`) | Forbidden (`never`) | Always serialized `false` (accepts `false \| undefined`) | Forbidden (`never`) |
| **MIT (Recurring)** | `'CONTAUTH' \| 'RECURRING'` (`OQ-4` settled: `'CONTAUTH'` empirically captures `HTTP 200 CAPTURED`; `'RECURRING'` fails MPGS `HTTP 400 INVALID_REQUEST` and is retained for forward compatibility) | Forbidden (`never`) | **Required** `{ id: string }` | Always serialized `false` (accepts `false \| undefined`) | Forbidden (`never`) |

- **Zero `ccvToken`:** Absent from all request/response public input types and explicitly rejected if passed on `PayWithTokenParams` at runtime (`KashierConfigError`).
- **Wire field `cardToken`:** Serialized under `paymentMethod.card.cardToken` per OpenAPI (`PayWithTokenRequest`) and `pay-with-token.md`; verified against live vaulted tokens under `OQ-E05-4`.
- **`timestamp` & `apiOperation`:** Auto-injects `apiOperation: 'PAY'`, `merchantId: credentials.merchantId`, and defaults `timestamp` to `new Date().toISOString()` when omitted.

### 5. Canonical CVV / PAN Redaction (`src/core/errors.ts` + `HttpClient`)

- **Key-based redaction:** Extend `REDACTED_CANONICAL_KEYS` in `src/core/errors.ts` with `'securitycode'`, `'cvv'`, `'cvc'`, `'cvv2'`, `'pan'`, and `'cardnumber'`. Because `scripts/probe-sandbox.ts` spreads `REDACTED_CANONICAL_KEYS` into `PROBE_REDACTED_KEYS`, both runtime error/telemetry redaction and `test/contract/sandbox-fixtures.test.ts` automatically inherit one canonical source of truth (`AGENTS.md` §4).
- **Context-aware raw `card.number` & PAN scrubbing:** Because `POST fep/v3/cards/tokens` carries raw PAN under `paymentMethod.card.number`, `redactObject()` additionally redacts unmasked PAN values (`13`–`19` digits without `*`) when nested under a `card` object's `number` key, and `HttpClient` accepts an internal `extraSecrets?: readonly string[] | undefined` populated with raw PAN (`>= 13` chars) on `create()` — **never** adding short 3–4 digit CVVs to literal substring scrubbing (which would corrupt timestamps/amounts/order IDs).

## Component and state flows

### 1. SaaS Card Vaulting (`E02` + `E04`) & MIT Recurring Charge (`E05`) Sequence (`UJ-1`)

```mermaid
sequenceDiagram
  autonumber
  participant App as SaaS Backend
  participant SDK as Kashier Client (client.sessions / webhooks / tokens)
  participant API as api.kashier.io
  participant FEP as fep.kashier.io

  App->>SDK: sessions.create({ saveCard: 'forced', interactionSource: 'RECURRING', agreement, customer: { reference } })
  SDK->>SDK: Validate customer.reference + agreement (KashierConfigError on missing ref)
  SDK->>API: POST /v3/payment/sessions (Authorization + api-key, 0 retries)
  API-->>App: 200 PaymentSession { sessionUrl }
  Note over App,API: Customer completes 3DS checkout on Hosted Checkout (sessionUrl)
  API-->>App: POST serverWebhook (x-kashier-signature + { event: 'pay', data: { cardToken, agreementId, ... } })
  App->>SDK: webhooks.parsePayment({ rawBody, signature })
  SDK-->>App: Verified PaymentWebhookEvent (cardToken, agreementId, customerReference)

  Note over App,FEP: Next billing cycle (Merchant-Initiated Recurring Charge — MIT)
  App->>SDK: tokens.charge({ interactionSource: 'CONTAUTH', cardToken, agreement: { id }, order, customer })
  SDK->>SDK: Sign Kashier-Hash = HMAC(paymentApiKey, "/?payment={mid}.{orderRef}.{amount}.{currency}.{custRef}")
  SDK->>FEP: POST /v3/orders (Kashier-Hash, enable3DS: false, no CVV, 0 retries)
  alt Captured (HTTP 200)
    FEP-->>SDK: 200 { status: 'SUCCESS', response: { status: 'CAPTURED', result: 'SUCCESS' } }
    SDK-->>App: PayWithTokenResult (getChargeOutcome -> 'captured')
  else Meeza card on recurring (HTTP 200 or 4xx)
    FEP-->>SDK: MEEZA_NOT_ALLOWED (200 FAILURE or 4xx error)
    SDK-->>App: PayWithTokenResult or KashierApiError (isMeezaNotAllowed -> true)
  else Transport timeout / 5xx (ambiguous outcome)
    FEP--xSDK: Timeout / 5xx (NO automatic retry — INV-4)
    SDK-->>App: Throws KashierTimeoutError / KashierServerError -> App reconciles via client.orders.search()
  end
```

### 2. Pay-with-Token Charge Outcome Classification (`getTokenChargeOutcome`)

```mermaid
stateDiagram-v2
  [*] --> InspectPayload: PayWithTokenResult
  InspectPayload --> Declined: isMeezaNotAllowed(result) == true
  InspectPayload --> AuthRequired: status == AUTHENTICATION_INITIATED\nor code == AUTHENTICATION_IN_PROGRESS\nor authentication.redirectUrl present
  InspectPayload --> Captured: status in [CAPTURED, AUTHORIZED]\nand result == SUCCESS
  InspectPayload --> Declined: status in [FAILED, FAILURE, REJECTED]\nor result == FAILURE
  InspectPayload --> Pending: status in [PENDING, INITIATED]
  InspectPayload --> Unknown: Malformed / unrecognized state (fail-closed)
  AuthRequired --> [*]: Redirect customer to redirectUrl;\nawait E04 payment webhook
  Captured --> [*]: Charge settled/authorized
  Declined --> [*]: Surface isMeezaNotAllowed & reason
  Pending --> [*]: Reconcile via E03 client.orders.search()
  Unknown --> [*]: Do not blindly retry (reconcile first)
```

## Invariants and decisions

*(Local `E05` decisions continue above `E04`'s highest ID `AD-28`.)*

### AD-29 — Modular `src/resources/tokens/` Layout, `sessions/validation.ts` Extraction & `./webhooks` Isolation `[ADOPTED]`
- **Binds:** `E05`
- **Prevents:** Growing a monolithic `src/resources/tokens.ts` or pushing `src/resources/sessions/index.ts` (currently `479` lines) past `~500` lines, introducing sibling cross-imports across `src/resources/*`, or accidentally bundling `/v3/cards/*` or `/v3/orders` transport code into `kashier-sdk/webhooks`.
- **Rule:** Implement `client.tokens` under `src/resources/tokens/` split into `pay-types.ts`, `types.ts`, `pay-validation.ts`, `validation.ts`, `outcomes.ts`, `customer.ts`, `merchant.ts`, `pay.ts`, and `index.ts` (each well under `~500` lines, zero sibling imports from `src/resources/{sessions,orders,webhooks}`), extract `src/resources/sessions/validation.ts` for recurring session validation, construct `client.tokens` privately inside `Kashier` (`Object.freeze<TokensResource>`, never exporting `createTokensResource`), and extend `scripts/audit-dist.mjs` to ban `/\/v3\/cards\//`, `/\/v3\/orders\b/`, `createTokensResource`, `createCustomerTokenOps`, `createMerchantTokenOps`, and `createPayWithTokenOp` across `dist/webhooks.{mjs,cjs}` and its transitive chunks.
- **Why:** Keeps `src/` strictly acyclic and maintainable per `AGENTS.md` §1 while mechanically guaranteeing edge-handler subpath isolation.
- **Checks:** Enforces `INV-1`, `INV-2`, `INV-6`; clears `OKR-2` Passable (`0` `attw`/`publint`/`audit:dist` errors).

### AD-30 — Backward-Compatible Recurring Session Consent Extension & `customer.reference` Pre-Flight Guard `[ADOPTED]`
- **Binds:** `E05` (extends `E02` seam)
- **Prevents:** Breaking existing `E02` `client.sessions.create()` callers or sending recurring/card-saving sessions missing `customer.reference` that fail silently or prevent later token retrieval.
- **Rule:** Define `SessionAgreement extends SessionAgreementBase` with optional typed schedule fields (`amountVariability`, `paymentFrequency`, `expiryDate`, `minimumDaysBetweenPayments`, `maximumAmountPerPayment`, `numberOfPayments`, `id`), update `CreatePaymentSessionParams<TAgreement extends SessionAgreementBase = SessionAgreement>` default generic parameter, validate `saveCard`/`retrieveSavedCard`/`interactionSource`/`agreement` shapes when provided, and require a non-empty trimmed `customer.reference` (throwing `KashierConfigError`) whenever `saveCard !== undefined`, `retrieveSavedCard === true`, `interactionSource === 'RECURRING'`, or `agreement !== undefined`.
- **Why:** Preserves `100%` source and runtime compatibility with `E02` callers and custom `<TAgreement>` generics while catching misconfigured recurring consent pre-flight.
- **Checks:** Satisfies `OKR-1` (`UJ-1` zero glue), `OKR-3`, and `INV-6`.

### AD-31 — Dual-Host Token Routing (`fep` `Kashier-Hash` per `OQ-2` vs. `api` `secretKey`) & Web-Standard Binary Export `[ADOPTED]`
- **Binds:** `E05`
- **Prevents:** Routing `/v3/cards/*` to `api.kashier.io`, omitting mandatory `merchantId` on `DELETE /v3/cards/tokens/{token}` (`OQ-2` `404`), forwarding unknown query params on merchant list endpoints, or corrupting binary token export bytes via `response.text()`.
- **Rule:** Route all `4` `/v3/cards/*` endpoints to `host: 'fep'` with `auth: 'kashierHash'` (`kind: 'tokenization'`), injecting `merchantId` from private `#credentials` (mandatory query param on `GET /v3/cards/customer`, `GET /v3/cards/tokens/{token}`, and `DELETE /v3/cards/tokens/{token}`; body field on `POST /v3/cards/tokens`). Route all `3` `/v3/payment/tokenization/tokens*` endpoints to `host: 'api'` with `auth: 'secretKey'`, whitelisting only `page`, `limit`, and `sortType` (`1 | -1`) on `list()`. Extend internal `HttpClient` `ResponseType` with `'binary'` (`new Uint8Array(await response.arrayBuffer())` on 2xx, UTF-8 text decode on non-2xx) for `export()` returning `{ data, contentType, contentDisposition }`. Enforce `0` default retries on all `POST`/`DELETE` mutations.
- **Why:** Aligns 1:1 with empirical `OQ-2` fixtures and OpenAPI `application/octet-stream` export without introducing Node `Buffer` or breaking `workerd`.
- **Checks:** Enforces `INV-2`, `INV-3`, `INV-4`; clears `OKR-2` (`workerd` Web Standards) and `OKR-3` (`OQ-2`).

### AD-32 — Strict CIT vs. MIT Pay-with-Token Discriminated Union, Safe `OQ-4` Typing, Zero `ccvToken` & `0`-Retry Enforcement `[ADOPTED]`
- **Binds:** `E05`
- **Prevents:** Accidentally sending CVV on MIT recurring charges, omitting CVV on CIT `ECOMMERCE` charges, inventing a non-existent `ccvToken` field, double-charging on timeout/`5xx`, or locking a breaking `OQ-4` literal before vaulted sandbox confirmation.
- **Rule:** Type `PayWithTokenParams` as a strict discriminated union on `interactionSource`: (1) CIT `'ECOMMERCE'` requires `securityCode` (3–4 digits), forbids `agreement`, defaults `enable3DS: true`, and accepts mutually exclusive `installments: { planId: string } | { plandId: string }`; (2) MIT `'MOTO'` forbids `securityCode`, `agreement`, and `installments`, and serializes `enable3DS: false`; (3) MIT recurring `'CONTAUTH' | 'RECURRING'` requires `agreement: { id: string }`, forbids `securityCode` and `installments`, and serializes `enable3DS: false`. Reject any runtime `ccvToken` property with `KashierConfigError`. Route `POST /v3/orders` to `host: 'fep'` with `auth: 'kashierHash'` (`kind: 'order'`, strict `string` `order.amount` + mandatory `customer.reference`), `0` default retries, zero `Idempotency-Key`, and return HTTP `200` business declines/3DS responses without throwing (`AD-5`).
- **Why:** Makes invalid CIT/MIT combinations unrepresentable at compile time and caught fail-fast at runtime while safely handling `OQ-4` account-gated ambiguity per `OKR-3`.
- **Checks:** Enforces `INV-3`, `INV-4`, `INV-6`; protects `OKR-1` Good (`0` double-charge incidents) and `OKR-3`.

### AD-33 — Fail-Closed Token Charge Outcomes & Typed `MEEZA_NOT_ALLOWED` Dual Companion Helpers `[ADOPTED]`
- **Binds:** `E05`
- **Prevents:** Callers misinterpreting `AUTHENTICATION_INITIATED` (3DS challenge pending) as a completed capture, string-matching raw error bodies inconsistently for Meeza recurring blocks, or crashing on malformed/unexpected HTTP `200` payloads.
- **Rule:** Export pure synchronous helpers `getTokenChargeOutcome(input)` and `isMeezaNotAllowed(input)` plus frozen constants `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, `RECURRING_INTERACTION_SOURCES`, and `CARD_BRANDS` on both `client.tokens.*` and root `kashier-sdk` (`AD-22` pattern). `isMeezaNotAllowed` inspects both HTTP `200` `PayWithTokenResult` payloads and `KashierApiError` instances without throwing; `getTokenChargeOutcome` classifies outcomes fail-closed into `'captured' | 'authentication_required' | 'declined' | 'pending' | 'unknown'`.
- **Why:** Gives SaaS billing workers deterministic branching for 3DS redirects, Meeza recurring rejections, and ambiguous pending outcomes while keeping raw wire responses untouched (`AD-5`).
- **Checks:** Clears `OKR-1`, `OKR-3`, and `INV-6`.

### AD-34 — Canonical CVV / PAN Redaction in `src/core/errors.ts` & Request-Scoped Raw-PAN Scrubbing `[ADOPTED]`
- **Binds:** `E05` (extends `E01` canonical redaction core)
- **Prevents:** Leaking CVV (`securityCode`, `cvv`, `cvc`, `cvv2`) or raw card numbers (`cardNumber`, `pan`, `paymentMethod.card.number`) in `KashierError.message`, `rawBody`, `toJSON()`, custom inspect, telemetry hooks, or committed contract fixtures.
- **Rule:** Extend `REDACTED_CANONICAL_KEYS` in `src/core/errors.ts` with `'securitycode'`, `'cvv'`, `'cvc'`, `'cvv2'`, `'pan'`, and `'cardnumber'`; redact unmasked PAN values (`13`–`19` digits containing no `*`) on nested `card.number` inside `redactObject()`; and pass raw PAN strings (`>= 13` chars) from `client.tokens.create()` through internal `RequestSpec.extraSecrets` to `HttpClient` error/cause scrubbing (never adding 3–4 digit CVVs to literal substring scrubbing). All `E05` fixtures under `test/contract/fixtures/` must mask MIDs (`MID-TEST-REDACTED`) and card numbers and pass `test/contract/sandbox-fixtures.test.ts`.
- **Why:** Preserves one single canonical redaction source of truth across runtime errors, telemetry, and fixture hygiene (`AGENTS.md` §4) without corrupting short numeric tokens or legitimate masked card responses.
- **Checks:** Directly enforces `INV-5` and `OKR-3`.

## Spine impact and deferred

**Parent `arch-spine-kashier-sdk-v1.md` updates (applied on Close):**
1. **Contract index:** Update the `E05` row (`Saved Cards & CIT/MIT Recurring Contract`) status from `Planned` to `Active` pointing to `../tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml`.
2. **Capability map:** Update the `E05` row module location from `src/resources/tokens.ts, session recurring type extension` to `src/resources/tokens/, src/resources/sessions/ (recurring validation & types), src/core/{errors,http,types}.ts` and governing decisions to include `AD-29`–`AD-34` (noting `AD-29` supersedes the Spine's single-file `src/resources/tokens.ts` scaffold per `AGENTS.md` §1).
3. **No parent `AD-1`–`AD-10` conflicts:** All `E05` decisions strictly extend and enforce inherited Spine decisions.

**Deferred to `bmad-build` (story-level planning & implementation):**
- Exact Vitest unit/contract test file breakdown, helper naming inside private validation modules, and exact JSDoc copy wording.
- Story slicing order across `R1`–`R5` (owned by Sofia / `bmad-agent-po`).
- Execution of opt-in live sandbox probes (`test/integration/tokens.sandbox.test.ts`) and authoring of `docs/decisions/adr-tokens-live-wire-contracts.md` once `OQ-E05-1`–`OQ-E05-5` are empirically observed.
- Prior deferred optional hardening from Epics `01`–`04` (`F-11`, `F-08`, `F-06`, `F-07`) remains explicitly out of `E05` scope per epic Notes.
- Bulk recurring charge XLSX endpoints (`/v3/payment/bulk-charge*`, feature-flagged & absent from OpenAPI) remain out of `v1.0` scope.

## Open questions

All `5` live sandbox observations (`OQ-E05-1`–`OQ-E05-5`) plus `OQ-4` have been **empirically settled** against `test-api.kashier.io` and `test-fep.kashier.io` via `test/integration/tokens.sandbox.test.ts`, recorded in [`adr-tokens-live-wire-contracts.md`](../../../../../docs/decisions/adr-tokens-live-wire-contracts.md), and captured as strictly scrubbed offline fixtures in [`oq-e05-tokens-wire-contracts.json`](../../../../../test/contract/fixtures/oq-e05-tokens-wire-contracts.json):

- **`OQ-E05-1` (`GET`/`DELETE api/v3/payment/tokenization/tokens*`) [SETTLED — UNDEPLOYED ON SANDBOX]:** Rewritten internally by Kashier's sandbox gateway to `/v3/merchants/{MID}/tokens[/{token}]` and currently returns Express HTTP `404` HTML, normalized cleanly to `KashierNotFoundError` (`DELETE` stops after `1` attempt, `0` retries). OpenAPI DTOs remain intact (`AD-5`) and `tokens.sandbox.test.ts` accepts both live `200` and current `404` HTML.
- **`OQ-E05-2` (`GET api/v3/payment/tokenization/tokens/export`) [SETTLED — UNDEPLOYED ON SANDBOX]:** Currently returns Kashier HTTP `404` HTML on `test-api.kashier.io`; `responseType: 'binary'` decodes non-2xx bytes as UTF-8 into `KashierNotFoundError` (`httpStatus: 404`). `ExportMerchantTokensResult` (`Uint8Array`) remains aligned with OpenAPI (`AD-31`).
- **`OQ-E05-3` (`GET`/`POST`/`DELETE fep/v3/cards/*`) [VERIFIED]:** `POST fep/v3/cards/tokens` is active on standard sandbox accounts with `Kashier-Hash` alone (returning masked card, `cardToken`, `cardDataToken`, `agreement.id`), `GET fep/v3/cards/tokens/{token}` returns HTTP `200` card details with `{ merchantId, customerReference }`, and `DELETE fep/v3/cards/tokens/{token}` returns HTTP `200` idempotently (`1` attempt).
- **`OQ-E05-4` & `OQ-4` (`POST fep/v3/orders` Pay-with-Token) [VERIFIED]:** Confirmed `auth: 'kashierHash'` alone and wire key `paymentMethod.card.cardToken`. CIT (`ECOMMERCE`) returns HTTP `200` `AUTHENTICATION_INITIATED` (`redirectUrl`); MIT **`CONTAUTH`** captures with HTTP `200` `CAPTURED` (`OQ-4` confirmed winner), whereas MIT `RECURRING` fails HTTP `400` `INVALID_REQUEST` (`transaction.source must be set to MERCHANT`); MIT `MOTO` captures HTTP `200` `CAPTURED`; both `installments.planId` and `plandId` reach plan validation (`HTTP 400 Invalid plan`).
- **`OQ-E05-5` (Recurring `POST api/v3/payment/sessions` extended `agreement` fields) [VERIFIED]:** `test-api.kashier.io` accepts HTTP `200` with `saveCard: 'forced'`, `interactionSource: 'RECURRING'`, `customer.reference`, and all extended `SessionAgreement` schedule fields echoed verbatim in `paymentParams.agreement`.
