---
title: "Epic 04: Webhooks Verification & Management — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-11-30"
updated: "2026-11-30"
sources:
  - "../epic-04-webhooks.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
  - "../../../../research-kashier-payment-gateway-api/digests/d2-r1-1.md"
  - "../../../../research-kashier-payment-gateway-api/imports/openapi.yaml"
  - "../../epic-01-core-client/epic-01-core-client-retrospective.md"
  - "../../../../../AGENTS.md"
---

# Epic 04: Webhooks Verification & Management — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, and binding parent/sibling decisions
- [Codebase grounding](#codebase-grounding) — Live `E01`–`E03` modules, packaging/CI files inspected, and exact extension seams for `E04`
- [Story seam contracts](#story-seam-contracts) — Acyclic `src/webhooks/` vs. `src/resources/webhooks/` split, verification & finality contracts, 9 `/v2/webhooks` routes, and `./webhooks` packaging + `AI-6` gates (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — Unified payment/payout webhook verification flow, payout finality matrix, and `/v2/webhooks` management sequence
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-24`–`AD-28`) verified against OKRs and invariants
- [Stack](#stack) — Zero new runtime dependencies; pinned `@types/bun` devDependency (`AI-6`)
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index and Capability Map updates plus details deferred to `bmad-build`
- [Open questions](#open-questions) — Unprobed live `/v2/webhooks` wire observations (`OQ-E04-1`–`OQ-E04-4`) flagged for the opt-in sandbox story

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-04-webhooks.md`](../epic-04-webhooks.md) (`R1`–`R5`, `C1`–`C6`; no `prd-epic` needed per epic Notes)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Phase 0 Research & OpenAPI spec: [`research-kashier-payment-gateway-api.md`](../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md), [`d2-r1-1.md`](../../../../research-kashier-payment-gateway-api/digests/d2-r1-1.md), [`openapi.yaml`](../../../../research-kashier-payment-gateway-api/imports/openapi.yaml)
- Deferred packaging/CI action item (`AI-6`): [`epic-01-core-client-retrospective.md`](../../epic-01-core-client/epic-01-core-client-retrospective.md)
- Sibling contracts: Core Client [`contract.yaml`](../../epic-01-core-client/arch-epic-core-client/contract.yaml), Payment Sessions [`contract.yaml`](../../epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml), Orders [`contract.yaml`](../../epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml)
- Repository engineering rules: [`AGENTS.md`](../../../../../AGENTS.md) (§1–§6)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` (SaaS billing) and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass (including `9610477b...`), all `8` error shapes normalized, and live wire contracts verified before `v1.0` freeze; `Good` = Passable + opt-in test-mode sandbox integration suite green.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent & sibling decisions (inherited read-only):**
- From [Architecture Spine](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions): **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Async constant-time Web Crypto & isolated canonicalizers (`AD-6`)**, **Safe `GET`-only retries & protected auth headers (`AD-7`)**, **Redacted telemetry hooks (`AD-8`)**, and **Dual ESM/CJS Web-Standard packaging with `./webhooks` subpath (`AD-9`)**.
- From [Epic 01 Technical Design](../../epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md#invariants-and-decisions): **Fail-fast credential validation (`AD-11`)**, **Eager secret scrubbing (`AD-12`)**, **Bounded full-jitter `GET` backoff (`AD-13`)**, and **Root-only entry until `E04` (`AD-14`, now extended by `AD-28`)**.
- From [Epic 02 Technical Design](../../epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md#invariants-and-decisions): **Private resource encapsulation & public interface projection (`AD-16`)** and **Fail-closed redirect verification error codes (`AD-18`)**.
- From [Epic 03 Technical Design](../../epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md#invariants-and-decisions): **Modular resource layout (`AD-20`)** and **Fail-closed dual-helper companion pattern (`AD-22`)**.

## Codebase grounding

Direct inspection of the shipped `E01`–`E03` repository confirms every runtime primitive, packaging file, and CI workflow that `E04` builds on:

| Live Repo File | Observed Current State | `E04` Extension Seam |
| :--- | :--- | :--- |
| [`src/client.ts`](../../../../../src/client.ts) | `Kashier` holds private `#credentials` (already includes trimmed optional `transferApiKey: string \| undefined`), `#config`, `#http`, and attaches frozen `crypto`, `sessions`, and `orders`. Public keys: `['crypto', 'merchantId', 'mode', 'orders', 'sessions']`. | Attach `readonly webhooks: WebhooksResource` via private `createWebhooksResource(this.#http, this.#credentials)` — keeping `#http`, `#credentials`, and the factory strictly private (`INV-1`, `AD-16`, `AD-24`). |
| [`src/core/crypto.ts`](../../../../../src/core/crypto.ts) | Exports `HEX_64_REGEX`, `hmacSha256Hex`, and constant-time Web Crypto `verifyHmacSha256Hex` (returning `false` on blank secret, invalid 64-hex, or mismatch). Zero `node:*` imports. | Reused verbatim by `src/webhooks/payment.ts` and `src/webhooks/payout.ts` for constant-time `x-kashier-signature` verification (`INV-3`, `AD-6`, `AGENTS.md` §2). |
| [`src/core/errors.ts`](../../../../../src/core/errors.ts) | Exports `isPlainRecord`, `redactObject`, `REDACTED_CANONICAL_KEYS` (already includes `'xkashiersignature'`, `'transferapikey'`, `'paymentapikey'`, `'secretkey'`, `'authorization'`, `'apikey'`), `KashierError`, `KashierConfigError`, `KashierSignatureError` (`code?: string \| undefined`), `KashierApiError`, and `KashierRateLimitError`. | Reused verbatim for error classes, plain-object guards, malformed-200 scrubbing, and `429` resend errors; re-export `KashierError`, `KashierConfigError`, and `KashierSignatureError` directly from `kashier-sdk/webhooks` (`AD-24`). |
| [`src/core/http.ts`](../../../../../src/core/http.ts) & [`src/core/types.ts`](../../../../../src/core/types.ts) | `HttpClient.request<T>(spec)` supports `host: 'api'`, `auth: 'secretKey'`, safe `GET` retries (`config.maxRetries`, default `2`), strict `0` default retries on `POST`/`PUT`/`DELETE`, protected `Authorization`, zero `Idempotency-Key`, and `KashierRateLimitError` on `429`. | Consumed directly by `src/resources/webhooks/index.ts` for all `9` `/v2/webhooks` endpoints with zero transport changes needed. Never imported by `src/webhooks/*`. |
| [`src/index.ts`](../../../../../src/index.ts) & [`test/unit/client.test.ts`](../../../../../test/unit/client.test.ts) | Root `"."` exports `32` runtime values; `client.test.ts` pins exact `Object.keys(client)` and root `Object.keys(sdk)`. | Re-export all standalone webhook verifiers, finality helpers, constants (`12` new values → `44` root values), and management/webhook types from `src/index.ts`; update `client.test.ts` manifests (`webhooks` on client, `44` root values, zero internal factory leaks). |
| [`tsdown.config.mjs`](../../../../../tsdown.config.mjs) & [`package.json`](../../../../../package.json) | Single entry `entry: ['src/index.ts']`, `exports` defines `"."` only, `@types/bun` is `"latest"` (`bun.lock` resolves `1.4.5`). | Expand `tsdown.config.mjs` to `{ index: 'src/index.ts', webhooks: 'src/webhooks/index.ts' }`; add `exports["./webhooks"]` with `"types"`-first `.d.mts`/`.mjs` and `.d.cts`/`.cjs`; pin `@types/bun` to `"1.4.5"` (`AD-28`). |
| [`scripts/audit-dist.mjs`](../../../../../scripts/audit-dist.mjs) | Checks only `index.{mjs,cjs,d.mts,d.cts}`, `/['"]node:[a-z]/`, runtime `dependencies`, and `\bany\b` in `.d.{mts,cts}`. Misses bare Node built-ins, `process.env`, and subpath isolation. | Extend (`AI-6`, `AD-28`) to require `webhooks.{mjs,cjs,d.mts,d.cts}`, ban bare Node built-ins (`module.builtinModules`) and `process.env` across all `dist/*.{mjs,cjs}`, and verify `dist/webhooks.{mjs,cjs}` contains zero `HttpClient`/REST transport code. |
| [`vitest.config.ts`](../../../../../vitest.config.ts) & [`.github/workflows/ci.yml`](../../../../../.github/workflows/ci.yml) | `vitest.config.ts` uses an exclusive ternary on `process.argv` (dropping `test/integration` if `test/runtime` also appears); CI runs `bunx --bun vitest run` twice inside the Node `20`/`22` matrix. | Make `vitest.config.ts` suite selection additive across requested directories and split the Bun Vitest gate into its own dedicated CI job (`AI-6`, `AD-28`). |
| [`test/runtime/workerd.test.ts`](../../../../../test/runtime/workerd.test.ts) & [`test/integration/_env.ts`](../../../../../test/integration/_env.ts) | Miniflare `workerd` loads compiled `dist/index.mjs`; `loadSandboxEnv()` loads opt-in `KASHIER_TEST_*` credentials; `sandbox-fixtures.test.ts` scans all `.json` fixtures in `test/contract/fixtures/`. | Mount compiled `dist/webhooks.mjs` inside Miniflare `workerd` to smoke-test standalone subpath verification alongside `client.webhooks`; reuse `loadSandboxEnv()` in `test/integration/webhooks.sandbox.test.ts` with mandatory webhook cleanup (respecting `5`-per-mode cap). |

## Story seam contracts

The canonical machine-readable specification for all `E04` modules, subpath/root export manifests, verification algorithms, error codes, payout finality truth matrix, `9` `/v2/webhooks` routes, pre-flight guards, and `AI-6` build/CI rules lives beside this document in [`contract.yaml`](./contract.yaml). Every optional field on public interfaces explicitly includes `| undefined` to satisfy `exactOptionalPropertyTypes: true` (`INV-6`).

### 1. Acyclic Modular Directory Layout (`src/webhooks/` + `src/resources/webhooks/`)

Per [`AGENTS.md`](../../../../../AGENTS.md) §1 and `C6`, `E04` supersedes the Architecture Spine's single-file `src/resources/webhooks.ts` scaffold with two strictly layered, acyclic directories (keeping every source file well under ~500 lines):

| File | Responsibility | Allowed Imports (Strictly Acyclic) |
| :--- | :--- | :--- |
| `src/webhooks/types.ts` | Readonly constants (`DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`, `PAYMENT_WEBHOOK_EVENTS`, `PAYOUT_WEBHOOK_STATUSES`, `WEBHOOK_SUBSCRIBABLE_EVENTS`), input/option types, typed payment payloads (exposing `cardToken`, `agreementId`, `card`, `agreement` for `E05`), flat payout payloads, `VerifiedWebhookEvent` union, and `PayoutFinalityAssessment` types. | `../types/common` (type-only) |
| `src/webhooks/shared.ts` | Private UTF-8/JSON decode (`ignoreBOM: true`), key trimming, `HEX_64_REGEX` signature header validation, prototype/duplicate-key/own-primitive guards, and `requiredSignedFields` guards (never exported from `src/webhooks/index.ts` or `src/index.ts`). | `../core/crypto`, `../core/errors`, `./types` |
| `src/webhooks/payment.ts` | Constant-time payment/transaction webhook verification (`verifyPaymentWebhook`, `parsePaymentWebhook`): UTF-8 decode, JSON parse, sorted `data.signatureKeys`, strict RFC 3986 value-only percent-encoding (`%20`, `%7C`, escaping `!'()*`), mandatory signed-field presence guard, ignored `data.hash`. | `../core/crypto`, `../core/errors`, `./shared`, `./types` |
| `src/webhooks/payout.ts` | Constant-time payout/transfer webhook verification (`verifyPayoutWebhook`, `parsePayoutWebhook`) over flat unsorted/unencoded `signatureKeys` with `transferApiKey`, plus pure synchronous `getPayoutFinalityStatus` and `isPayoutFinal`. | `../core/crypto`, `../core/errors`, `./shared`, `./types` |
| `src/webhooks/dispatch.ts` | Unified mixed-endpoint discriminator & verifier (`verifyWebhook`, `parseWebhook`) validating `signature` before JSON decode and branching payment (`{ event, data }`) vs. flat payout payloads to `paymentApiKey` vs. `transferApiKey`, returning `VerifiedWebhookEvent`. | `../core/errors`, `./payment`, `./payout`, `./shared`, `./types` |
| `src/webhooks/index.ts` | **Subpath entry (`kashier-sdk/webhooks`):** exports standalone verifiers, finality helpers, constants, types, and `KashierError` / `KashierConfigError` / `KashierSignatureError`. **Zero `HttpClient` or `src/resources/*` imports.** | `../core/errors`, `../core/types` (type-only), `./dispatch`, `./payment`, `./payout`, `./types` |
| `src/resources/webhooks/types.ts` | Management DTOs (`Webhook`, `WebhookEventCatalogEntry`, `WebhookDeliveryRecord`, `WebhookDeliveryRecordsResponse`, `CreateWebhookParams`, `UpdateWebhookParams`, `DeleteWebhookResponse`, `ResendWebhookRecordResponse`, `TestWebhookParams`, `TestWebhookResponse`) and public `WebhooksResource` interface. | `../../core/types`, `../../webhooks/types` |
| `src/resources/webhooks/validation.ts` | Pre-flight validation (`KashierConfigError`): strict `https:` URL guard, path-segment traversal guards (rejecting `.`/`..`), non-empty `events`, flat string `headers`, `mode`, `isActive`, and request-body serialization stripping `undefined`. | `../../core/errors`, `../../core/types`, `./types` |
| `src/resources/webhooks/index.ts` | Internal `createWebhooksResource(http, credentials)` factory (never exported from `src/index.ts`), `9` `/v2/webhooks` HTTP operations, client-bound verification/finality methods, frozen `Object.freeze<WebhooksResource>`, and barrel re-exports of management types. | `../../core/errors`, `../../core/http`, `../../core/types`, `../../webhooks`, `./types`, `./validation` |

### 2. Standalone (`kashier-sdk/webhooks` & Root) and Bound (`client.webhooks`) Verification Contracts

All verification inputs use the self-documenting object `WebhookVerificationInput = { rawBody: string | Uint8Array; signature: string | null | undefined }` so callers cannot transpose `rawBody` and `signature`.

| Standalone (`kashier-sdk/webhooks` & `kashier-sdk`) | Client-Bound (`client.webhooks.*`) | Return Type & Failure Contract |
| :--- | :--- | :--- |
| `verifyPaymentWebhook(input, paymentApiKey, options?)` | `verifyPayment(input, options?)` | `Promise<boolean>` — fail-closed; returns `false` on blank key, missing/invalid hex, malformed JSON, missing required signed fields, or HMAC mismatch (never throws). |
| `parsePaymentWebhook(input, paymentApiKey, options?)` | `parsePayment(input, options?)` | `Promise<PaymentWebhookEvent>` — throws `KashierConfigError` on blank key / invalid `options`, or `KashierSignatureError` (`MISSING_SIGNATURE`, `INVALID_HEX`, `MALFORMED_PAYLOAD`, `MISSING_SIGNED_FIELDS`, `SIGNATURE_MISMATCH`). Exposes `cardToken`, `agreementId`, `card`, and `agreement` on `data` for `E05`. |
| `verifyPayoutWebhook(input, transferApiKey, options?)` | `verifyPayout(input, options?)` | `Promise<boolean>` — fail-closed; returns `false` when `transferApiKey` is missing/blank or verification fails (never throws). |
| `parsePayoutWebhook(input, transferApiKey, options?)` | `parsePayout(input, options?)` | `Promise<PayoutWebhookEvent>` — throws `KashierConfigError` when `transferApiKey` is missing/blank (including client constructed without `transferApiKey`), or `KashierSignatureError` on signature/payload failures. |
| `verifyWebhook(input, keys, options?)` | `verify(input, options?)` | `Promise<boolean>` — discriminates payment (`{ event, data }`) vs. flat payout shape and verifies against the matching key (`paymentApiKey` vs. `transferApiKey`); returns `false` on unrecognized shape, missing key for detected kind, or mismatch. |
| `parseWebhook(input, keys, options?)` | `verifyAndParse(input, options?)` | `Promise<VerifiedWebhookEvent>` (`{ kind: 'payment', event: PaymentWebhookEvent } \| { kind: 'payout', event: PayoutWebhookEvent }`) — throws `KashierConfigError` if the key for the detected payload kind is missing/blank, or `KashierSignatureError` (`UNKNOWN_PAYLOAD_SHAPE`, `MISSING_SIGNATURE`, `INVALID_HEX`, `MALFORMED_PAYLOAD`, `MISSING_SIGNED_FIELDS`, `SIGNATURE_MISMATCH`). |
| `getPayoutFinalityStatus(input)` | `getPayoutFinalityStatus(input)` | Synchronous `PayoutFinalityAssessment` (`{ outcome, isFinal, isSettledFinal, isReturnable, status, openForReturn, reason }`) — never throws. |
| `isPayoutFinal(input)` | `isPayoutFinal(input)` | Synchronous `boolean` — invariant `=== getPayoutFinalityStatus(input).isFinal` (`true` only for `TRANSFERRED` with `openForReturn === false`, or terminal `FAILED`; fail-closed `false` whenever `openForReturn !== false` on `TRANSFERRED`). |

*Boundary note:* `kashier-sdk/webhooks` also exports `KashierError`, `KashierConfigError`, and `KashierSignatureError` for edge-handler `instanceof` checks without importing root `kashier-sdk`. Redirect callback verification (`E02`) remains on root `kashier-sdk` and `client.sessions` only, preserving the strict acyclic boundary `src/resources/* → src/webhooks/*`.

### 3. `/v2/webhooks` Management Endpoints (`client.webhooks.*`)

All `9` operations route to `host: 'api'` with `auth: 'secretKey'` (`Authorization: <raw secretKey>`) and accept trailing `options?: RequestOptions`.

| Method (`client.webhooks.*`) | HTTP Route | Default Retries | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- |
| `list(options?)` | `GET /v2/webhooks` | `GET` policy (`2`) | Unwraps live `{ body: Webhook[], message }` transport wrapper (`OQ-E04-1`, also accepts raw `Webhook[]` per OpenAPI) across both modes; throws `KashierApiError(httpStatus: 200)` with scrubbed `rawBody` if malformed. |
| `create(params, options?)` | `POST /v2/webhooks` | **`0`** (`INV-4`) | `mode?: KashierMode \| undefined` defaults to `client.mode`. Validates non-empty trimmed `name`, strict `https:` `url`, non-empty `events` (`WebhookSubscriptionEvent[]`, 10 OpenAPI literals widened with `(string & {})`), optional flat string `headers`, optional boolean `isActive`. Unwraps `{ body: Webhook, message }` or direct `Webhook`. JSDoc documents `5`-per-mode cap and exact-match event semantics. |
| `listEvents(options?)` | `GET /v2/webhooks/events` | `GET` policy (`2`) | Unwraps live `{ body: WebhookEventCatalogEntry[], message }` transport wrapper (`OQ-E04-1`, also accepts raw `WebhookEventCatalogEntry[]`) into `WebhookEventCatalogEntry[]` (`{ value, label, resource }`). |
| `update(webhookId, params, options?)` | `PUT /v2/webhooks/{webhookId}` | **`0`** (`INV-4`) | Validates `webhookId` (non-empty trimmed, rejects `.`/`..`), requires non-empty partial `UpdateWebhookParams`, enforces strict `https:` when `url` is supplied. Unwraps `{ body: Webhook, message }` or direct `Webhook`. |
| `delete(webhookId, options?)` | `DELETE /v2/webhooks/{webhookId}` | **`0`** (`INV-4`) | Validates `webhookId`. Returns `DeleteWebhookResponse` (`Record<string, unknown>`; live shape flagged in `OQ-E04-2`). |
| `listTransactionRecords(transactionId, options?)` | `GET /v2/webhooks/records/transaction/{transactionId}` | `GET` policy (`2`) | Validates `transactionId`. Preserves `{ success, body: WebhookDeliveryRecord[] }` envelope per `AD-5` (`OQ-E04-3` checks `_id`/`id` and live pagination/fields). |
| `listTransferRecords(transferId, options?)` | `GET /v2/webhooks/records/transfer/{transferId}` | `GET` policy (`2`) | Validates `transferId`. Preserves `{ success, body: WebhookDeliveryRecord[] }` envelope per `AD-5`. |
| `resendRecord(recordId, options?)` | `POST /v2/webhooks/records/{recordId}/resend` | **`0`** (`INV-4`) | Validates `recordId`. Replays delivery into cloned record (`ResendWebhookRecordResponse`); HTTP `429` surfaces `KashierRateLimitError` cleanly without blind retries. |
| `test(webhookId, params?, options?)` | `POST /v2/webhooks/{webhookId}/test` | **`0`** (`INV-4`) | Validates `webhookId` and optional ad-hoc overrides (`url` strict `https:`, `headers`, `event`); sends `{}` when `params` omitted. Returns `TestWebhookResponse` (`{ success, statusCode, responseBody, latencyMs }`; live test payload flagged in `OQ-E04-4`). |

### 4. Subpath Packaging, `AI-6` Hardening & Verification Gates (`R4`, `R5`)

- **Dual entry build (`tsdown.config.mjs` & `package.json`):** Build `index` (`src/index.ts`) and `webhooks` (`src/webhooks/index.ts`) into paired `.mjs`/`.cjs`/`.d.mts`/`.d.cts`; publish `exports["."]` and `exports["./webhooks"]` with `"types"` first; pin `@types/bun` to `"1.4.5"`.
- **Hardened `scripts/audit-dist.mjs` (`AI-6`):** Require all `8` `dist/{index,webhooks}.{mjs,cjs,d.mts,d.cts}` files; reject `node:*`, bare Node built-ins (`module.builtinModules`), and runtime `process.env` reads across all `dist/*.{mjs,cjs}` (including shared `tsdown` chunks); verify `dist/webhooks.{mjs,cjs}` and its transitive relative chunk imports contain zero `HttpClient`/REST transport code; reject exported `any` across all `dist/*.d.{mts,cts}`.
- **Vitest & CI cleanup (`AI-6`):** Make `vitest.config.ts` suite selection additive when multiple test paths are passed; move `bunx --bun vitest run` out of the Node `20`/`22` matrix in `.github/workflows/ci.yml` into a single dedicated Bun job.
- **Runtime & sandbox verification (`R5`):** Offline Vitest suites on Node 20+ and Bun (official vector `9610477b...`, `"online | e-commerce"` + `!'()*` encoding, signed-field guard, ignored `data.hash`, unsorted raw payout vectors, `openForReturn`, unified dispatch, all `9` endpoints, `429`, redaction); Miniflare `workerd` smoke test mounting `dist/webhooks.mjs` alongside all emitted `dist/*.mjs` shared chunks and `dist/index.mjs`; and opt-in `test/integration/webhooks.sandbox.test.ts` (reusing `loadSandboxEnv()`, forced `mode: 'test'`, `try/finally` test-webhook cleanup to protect the `5`-per-mode cap, settling `OQ-E04-1`–`OQ-E04-4` and saving sanitized fixtures passing `sandbox-fixtures.test.ts`).

## Component and state flows

### 1. Unified Webhook Verification & Mixed-Endpoint Dispatch Flow

```mermaid
sequenceDiagram
  participant Edge as Edge / SaaS Handler
  participant Entry as kashier-sdk/webhooks or client.webhooks
  participant Disp as dispatch.ts
  participant Pay as payment.ts
  participant Out as payout.ts
  participant Crypto as core/crypto.ts (crypto.subtle)

  Edge->>Entry: parseWebhook({ rawBody, signature }, keys) / verifyAndParse(...)
  Entry->>Disp: Decode UTF-8 (fatal) + JSON.parse + validate plain object
  alt Malformed UTF-8 / JSON / non-object
    Disp-->>Edge: throw KashierSignatureError (MALFORMED_PAYLOAD)
  else Payment shape (event: string + data.signatureKeys: string[])
    Disp->>Pay: parsePaymentWebhook(input, paymentApiKey, options)
    Pay->>Pay: Trim key (KashierConfigError if blank) + check HEX_64_REGEX + ignore data.hash
    Pay->>Pay: Enforce requiredSignedFields in data.signatureKeys & own non-nullish values
    Pay->>Pay: Sort signatureKeys (ASCII) + strict RFC 3986 value-only encode (%20, %7C, !'()*)
    Pay->>Crypto: verifyHmacSha256Hex(trimmedPaymentApiKey, canonical, signature)
    alt Valid HMAC
      Crypto-->>Edge: { kind: 'payment', event: PaymentWebhookEvent }
    else Mismatch
      Crypto-->>Edge: throw KashierSignatureError (SIGNATURE_MISMATCH, zero secret/sig echo)
    end
  else Payout shape (flat top-level signatureKeys: string[])
    Disp->>Out: parsePayoutWebhook(input, transferApiKey, options)
    Out->>Out: Trim transferApiKey (KashierConfigError if missing/blank) + check HEX_64_REGEX
    Out->>Out: Enforce requiredSignedFields + preserve EXACT signatureKeys order (NO sort, NO URL-encode)
    Out->>Crypto: verifyHmacSha256Hex(trimmedTransferApiKey, rawCanonical, signature)
    alt Valid HMAC
      Crypto-->>Edge: { kind: 'payout', event: PayoutWebhookEvent }
    else Mismatch
      Crypto-->>Edge: throw KashierSignatureError (SIGNATURE_MISMATCH)
    end
  else Unrecognized shape
    Disp-->>Edge: throw KashierSignatureError (UNKNOWN_PAYLOAD_SHAPE)
  end
```

### 2. Fail-Closed Payout Finality Matrix (`getPayoutFinalityStatus` / `isPayoutFinal`)

```mermaid
flowchart TD
  Start["Input: PayoutFinalityInput (PayoutWebhookEvent or subset)"] --> Valid{"Plain object with non-empty status?"}
  Valid -- "No" --> Unk["outcome: 'unknown' / isFinal: false / isSettledFinal: false / isReturnable: false"]
  Valid -- "Yes" --> Trans{"status === 'TRANSFERRED'?"}
  Trans -- "Yes" --> OFR{"openForReturn === false?"}
  OFR -- "Yes" --> FinalTx["outcome: 'final_transferred' / isFinal: true / isSettledFinal: true / isReturnable: false"]
  OFR -- "No (true, omitted, or non-boolean)" --> RetTx["outcome: 'returnable_transferred' / isFinal: false / isSettledFinal: false / isReturnable: true"]
  Trans -- "No" --> Fail{"status === 'FAILED'?"}
  Fail -- "Yes" --> FinalFail["outcome: 'final_failed' / isFinal: true / isSettledFinal: false / isReturnable: false"]
  Fail -- "No" --> InProg{"status in PENDING | INITIATED | IN_TRANSIT | PARTIALLY_TRANSFERRED?"}
  InProg -- "Yes" --> Prog["outcome: 'in_progress' / isFinal: false / isSettledFinal: false / isReturnable: false"]
  InProg -- "No" --> Unk
```

### 3. `/v2/webhooks` Management & `429`-Aware Resend Flow

```mermaid
sequenceDiagram
  participant App as Multi-Tenant SaaS Backend
  participant Res as client.webhooks (E04)
  participant Val as validation.ts
  participant HTTP as HttpClient (E01)
  participant API as Kashier Core API (api)

  App->>Res: create({ name, url, events }, options?)
  Res->>Val: Validate https: URL, non-empty name/events, default mode = client.mode
  Res->>HTTP: POST /v2/webhooks (host: api, auth: secretKey, retries: 0, no Idempotency-Key)
  HTTP->>API: Authorization: <secretKey>
  API-->>App: 200 Webhook (or 4xx/5xx -> normalized KashierApiError)

  App->>Res: listTransactionRecords(transactionId)
  Res->>HTTP: GET /v2/webhooks/records/transaction/{id} (safe GET retries)
  HTTP->>API: Authorization: <secretKey>
  API-->>App: 200 { success, body: WebhookDeliveryRecord[] }

  App->>Res: resendRecord(recordId)
  Res->>HTTP: POST /v2/webhooks/records/{id}/resend (retries: 0)
  HTTP->>API: Authorization: <secretKey>
  alt 200 OK
    API-->>App: ResendWebhookRecordResponse ({ recordId, clonedFromRecordId, status, attempts, lastResponseStatus })
  else 429 Too Many Requests
    API-->>HTTP: 429
    HTTP-->>App: throw KashierRateLimitError (retryAfterMs if header present, zero automatic retries)
  end
```

## Invariants and decisions

*(Continuing above sibling `E03`'s highest ID `AD-23`; parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-23` remain binding read-only.)*

### AD-24 — Acyclic `src/webhooks/` Subpath & `src/resources/webhooks/` Management Split `[ADOPTED]`
- **Binds:** `E04` (supersedes Architecture Spine Capability Map's single-file `src/resources/webhooks.ts` scaffold per `AGENTS.md` §1)
- **Prevents:** Bundling `HttpClient` or REST resource modules into edge webhook handlers importing `kashier-sdk/webhooks`, circular imports between `src/webhooks/` and `src/resources/`, god-file bloat, or leaking internal `HttpClient`/`MerchantCredentials`/`createWebhooksResource` into published `.d.mts`/`.d.cts`.
- **Rule:** Separate standalone webhook verification under `src/webhooks/` (`types.ts`, `shared.ts`, `payment.ts`, `payout.ts`, `dispatch.ts`, `index.ts`) from `/v2/webhooks` management wiring under `src/resources/webhooks/` (`types.ts`, `validation.ts`, `index.ts`), keeping every source file under ~500 lines and enforcing the strict acyclic graph `src/index.ts → src/client.ts → src/resources/webhooks/* → src/webhooks/* → src/core/{crypto,errors,types} + src/types/common.ts`. `src/webhooks/index.ts` re-exports `KashierError`, `KashierConfigError`, and `KashierSignatureError` so edge callers can narrow errors with `instanceof` without importing root `kashier-sdk`, and **never** imports `src/core/http.ts`, `src/client.ts`, or any `src/resources/*` file (including `E02` redirect verification, which stays on root `kashier-sdk` and `client.sessions`). Attach `readonly webhooks: WebhooksResource` privately inside `Kashier` via frozen `Object.freeze<WebhooksResource>`.
- **Why:** Directly enforces `INV-1`, `INV-2`, `INV-6`, `AD-9`, `AD-16`, and `AGENTS.md` §1 while keeping edge worker bundles minimal (`OKR-2`).

### AD-25 — Strict RFC 3986 Payment Webhook Verification, Signed-Field Guard & Two-Tier API `[ADOPTED]`
- **Binds:** `E04` (and downstream `E05` recurring webhook consumers)
- **Prevents:** `URLSearchParams` `+` encoding failures on `"online | e-commerce"`, argument transposition between `rawBody` and `signature`, signature-stripping attacks omitting critical fields from `data.signatureKeys`, trusting `data.hash`, leaking raw keys/signatures in errors, or timing side-channels.
- **Rule:** All webhook verification functions accept `{ rawBody: string | Uint8Array; signature: string | null | undefined }` as their first argument and trim credentials consistently with `validateConfig()`. Payment verification decodes `Uint8Array` via fatal UTF-8 `TextDecoder`, ignores `data.hash`, verifies `signature` against `HEX_64_REGEX`, requires every field in `options.requiredSignedFields` (default `['status', 'amount', 'currency', 'merchantOrderId']`) to exist in `data.signatureKeys` and as an own non-nullish primitive property on `data`, sorts a copy of `data.signatureKeys` by ASCII code-point order, percent-encodes values only with strict RFC 3986 (`encodeURIComponent` + escaping `!'()*`, zero `URLSearchParams`), and checks HMAC-SHA256 in constant time via `verifyHmacSha256Hex`. Boolean `verify*` functions resolve `false` without throwing; `parse*` / `verifyAndParse` functions throw `KashierConfigError` (blank key / invalid options) or `KashierSignatureError` with structured `code` and zero secret/signature echoing. `PaymentWebhookData` types `cardToken`, `agreementId`, `card`, and `agreement` for `E05` and carries JSDoc warnings on exact-match event subscriptions, `event: "pay"` with `data.status: "FAILURE"`, and `200`/`409` ACK semantics.
- **Why:** Enforces `INV-3`, `INV-5`, `AD-6`, and clears `OKR-1` Good (`0` signature bugs) and `OKR-3` Passable (`9610477b...` bit-for-bit).

### AD-26 — Unsorted Raw Payout Verification, Mixed-Endpoint Dispatch & Fail-Closed `openForReturn` Finality `[ADOPTED]`
- **Binds:** `E04` (and future `v1.1` Payouts consumers)
- **Prevents:** Corrupting payout HMACs by sorting or URL-encoding `signatureKeys`, verifying payout webhooks with `paymentApiKey` instead of `transferApiKey`, silently misclassifying mixed-endpoint payloads, or prematurely settling `TRANSFERRED` payouts with `openForReturn: true`.
- **Rule:** Payout verification parses flat top-level payloads, validates `signature` (`HEX_64_REGEX`) and default required signed fields (`['status', 'amount', 'merchantId']`, overridable via `options.requiredSignedFields`), iterates `payload.signatureKeys` in **exact array order without sorting and without URL-encoding**, and verifies via `verifyHmacSha256Hex` with trimmed `transferApiKey`. Unified `verifyWebhook`/`parseWebhook` (and bound `client.webhooks.verify`/`verifyAndParse`) discriminates payment envelopes (`event: string` + plain-object `data` with `data.signatureKeys`) from flat payout objects (top-level `signatureKeys`), routing to the matching key and throwing `KashierConfigError` on `parse*`/`verifyAndParse` when the required key (such as client `transferApiKey`) is missing, or `KashierSignatureError('...', { code: 'UNKNOWN_PAYLOAD_SHAPE' })` on ambiguous payloads. Expose pure synchronous `getPayoutFinalityStatus(input)` and `isPayoutFinal(input)` (invariant `isPayoutFinal(x) === getPayoutFinalityStatus(x).isFinal`), failing closed (`isFinal: false`, `isReturnable: true`) whenever `status === 'TRANSFERRED'` and `openForReturn !== false`.
- **Why:** Enforces `INV-3`, `AD-5`, `AD-6`, and protects multi-tenant ledgers from premature payout finality (`OKR-1`, `OKR-3`).

### AD-27 — Strict `/v2/webhooks` Management Surface, Default `mode`, HTTPS Guard & `0`-Retry Mutations `[ADOPTED]`
- **Binds:** `E04`
- **Prevents:** Sending plain `http://` webhook URLs rejected by Kashier, blind-retrying `POST`/`PUT`/`DELETE` webhook writes or rate-limited `429` resends, breaking forward compatibility when Kashier adds new events to `GET /v2/webhooks/events`, or failing to surface raw-faithful responses per `AD-5`.
- **Rule:** Expose all `9` `/v2/webhooks` operations on `client.webhooks` targeting `host: 'api'` and `auth: 'secretKey'`. `create()` accepts optional `mode?: KashierMode | undefined` defaulting to `client.mode`, validates strict `https:` URLs on `create()`, `update()`, and `test()`, validates path IDs against empty/`.`/`..` segments, and widens the `10` OpenAPI `WebhookSubscriptionEvent` literals with `(string & {})` for forward compatibility with `listEvents()`. All `5` mutating operations (`create`, `update`, `delete`, `resendRecord`, `test`) default strictly to `0` retries with zero fabricated `Idempotency-Key` headers (surfacing `429` on `resendRecord` as `KashierRateLimitError`), while the `4` `GET` reads inherit `HttpClient`'s safe `GET` retry policy. Per `OQ-E04-1` and `AD-5`, `list()` and `listEvents()` unwrap live `{ body: [...], message }` transport wrappers (while remaining compatible with raw arrays), `create()`/`update()`/`resendRecord()`/`test()` unwrap `{ body: object, message }` or direct plain objects, and `listTransactionRecords()`/`listTransferRecords()` preserve `{ success, body }`.
- **Why:** Enforces `INV-4`, `AD-2`, `AD-4`, `AD-5`, `AD-7`, and `OKR-1`/`OKR-3` wire fidelity.

### AD-28 — Dual-Entry `./webhooks` Subpath Packaging & `AI-6` Audit/CI Hardening `[ADOPTED]`
- **Binds:** `E04` (and all future releases; closes Epic 01 retrospective `AI-6` / `F-03`)
- **Prevents:** Subpath ESM/CJS resolution failures, leaking bare Node built-ins or `process.env` into `dist/`, accidentally pulling `HttpClient` into `dist/webhooks.*`, floating `@types/bun` version drift, dropped `test/integration` runs in `vitest.config.ts`, or redundant duplicate Bun CI runs.
- **Rule:** Configure `tsdown.config.mjs` with `entry: { index: 'src/index.ts', webhooks: 'src/webhooks/index.ts' }`, publish `package.json` `exports["./webhooks"]` with `"types"`-first `.d.mts`/`.mjs` and `.d.cts`/`.cjs` (plus `typesVersions` mapping `"webhooks"` → `["./dist/webhooks.d.cts"]` for `attw` `node10` resolution), and pin `@types/bun` to `"1.4.5"`. Harden `scripts/audit-dist.mjs` (backed by Rolldown OXC ESTree AST inspection and `test/unit/audit-dist.test.ts`) to assert all `8` `dist/{index,webhooks}.*` artifacts exist, scan all `dist/*.{mjs,cjs}` (including shared chunks) for `node:*`, bare `module.builtinModules`, and runtime `process.env`, trace `dist/webhooks.{mjs,cjs}` and its transitive relative chunk imports to assert zero `HttpClient`/REST transport code, and assert `0` exported `any` across all `dist/*.d.{mts,cts}`. Update `vitest.config.ts` to additive suite selection, split Bun Vitest into a dedicated job in `.github/workflows/ci.yml`, and verify compiled `dist/webhooks.mjs` (plus emitted `dist/*.mjs` chunks) directly inside Miniflare `workerd`.
- **Why:** Directly delivers `INV-2`, `INV-6`, `AD-9`, `AI-6`, and `OKR-2` Good (`attw`, `publint`, `audit:dist`, Node 20+, Bun, and `workerd`).

## Stack

`E04` adds **zero** runtime dependencies (`INV-2`, `AD-3`) and introduces no new devDependencies — it pins the existing floating `@types/bun` devDependency per `AI-6` (`AD-28`), verified against [`bun.lock`](../../../../../bun.lock) on `2026-11-30`:

| Name | Version | Scope & Change |
| :--- | :--- | :--- |
| **Runtime Dependencies** | **None (`0`)** | Unchanged (`INV-2`) |
| **@types/bun** | `1.4.5` | Pinned from `"latest"` in [`package.json`](../../../../../package.json) (`devDependencies` only, matching installed Bun `1.4.5` and `bun.lock`) |

## Spine impact and deferred

### Parent Architecture Spine Updates
- **Contract index registration:** Register the `E04` row (`Webhooks Verification & /v2/webhooks Management Contract`) in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#contract-index) as `Active`, pointing to `../tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml`.
- **Capability map update:** Update `E04`'s module locations in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#capability-map) from `src/webhooks/*, src/resources/webhooks.ts` to `src/webhooks/*, src/resources/webhooks/` (and add `AD-5`, `AD-7`, `AD-24`–`AD-28` to governing decisions) per `AD-24` and `AGENTS.md` §1.
- **No parent `AD-n` conflicts:** `AD-24`–`AD-28` operate strictly inside parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-23` (fulfilling `AD-14`'s planned `./webhooks` subpath rollout).

### Explicitly Deferred
- **Framework webhook route middleware (Elysia, Express, Next.js, Hono) and webhook idempotency database adapters:** Permanently out of `v1.0` scope per `epic-04-webhooks.md` Boundaries; consumers wire raw body + `x-kashier-signature` directly into `kashier-sdk/webhooks` and dedupe on `(transactionId, status)`.
- **Payout & Beneficiary REST APIs (`/v2/transfers*`, `/v3/transfers/*`, `/v2/parties`):** Deferred to **`v1.1`** per Architecture Spine (`E04` ships payout webhook verification and `openForReturn` finality helpers now so mixed endpoints stay safe).
- **Optional cross-module defensive hardening (`E01` `F-11`, `E02` `F-08`, `E03` `F-06`):** Explicitly excluded from `E04` core scope per `epic-04-webhooks.md` Notes decision (`2026-11-30`).
- **Per-story implementation details deferred to `bmad-build`:** Exact Vitest test file layout under `test/unit/` and `test/contract/`, internal helper naming inside `validation.ts`, and exact JSDoc prose phrasing.

## Open questions

Live `/v2/webhooks` wire observations probed empirically on `test-api.kashier.io` via `test/integration/webhooks.sandbox.test.ts` (recorded in [`docs/decisions/adr-webhooks-live-wire-contracts.md`](../../../../../docs/decisions/adr-webhooks-live-wire-contracts.md) and scrubbed fixture [`test/contract/fixtures/oq-e04-webhooks-wire-contracts.json`](../../../../../test/contract/fixtures/oq-e04-webhooks-wire-contracts.json)):

- **OQ-E04-1 `[VERIFIED]` — Live `GET /v2/webhooks` and `GET /v2/webhooks/events` wrapper shape & mode scoping:** Both endpoints return HTTP `200` `{ body: [...], message }` transport wrappers (not raw top-level arrays). `GET /v2/webhooks` returns both `'live'` and `'test'` hooks using `id` (not `_id`) and mixed string + `{ event, channel }` `events` entries; `GET /v2/webhooks/events` returns `9` entries (`IN_TRANSIT` currently absent in sandbox). `list()`/`listEvents()` unwrap `{ body: [...] }` (and still accept raw arrays), `create()`/`update()` unwrap `{ body: Webhook }` (or direct `Webhook`), and `Webhook` types `id?`, `_id?`, and `events: readonly WebhookEventSubscriptionItem[]`.
- **OQ-E04-2 `[VERIFIED — SANDBOX MUTATION KILL-SWITCH]` — Live `POST`/`PUT`/`DELETE /v2/webhooks` & `resend`:** Mounted on `test-api.kashier.io` and currently gated by Kashier's sandbox HTTP `400` maintenance flag (`"Webhook changes are temporarily disabled. Existing webhooks keep working."`, normalized to `KashierValidationError` with `0` retries and zero secret leakage). `DeleteWebhookResponse` remains `Record<string, unknown>` and `webhooks.sandbox.test.ts` retains `5`-per-mode pre-check + `try/finally` cleanup for automatic CRUD verification whenever Kashier lifts the write flag.
- **OQ-E04-3 `[VERIFIED — ROUTE NOT YET DEPLOYED ON SANDBOX]` — Live `GET /v2/webhooks/records/{transaction,transfer}/{id}`:** Currently returns Express HTTP `404` HTML (`Cannot GET /v2/webhooks/records/...`) on `test-api.kashier.io`, normalized to `KashierNotFoundError` with zero secret leakage. `WebhookDeliveryRecord` retains optional `_id?` and `id?` inside `{ success?, body? }` per OpenAPI and `AD-5`.
- **OQ-E04-4 `[VERIFIED — ROUTE NOT YET DEPLOYED ON SANDBOX]` — Live `POST /v2/webhooks/{webhookId}/test`:** Currently returns Express HTTP `404` HTML (`Cannot POST /v2/webhooks/{id}/test`) on `test-api.kashier.io`, normalized to `KashierNotFoundError` after `1` attempt (`0` retries) with zero secret leakage. `TestWebhookParams`/`TestWebhookResponse` remain aligned with OpenAPI.
