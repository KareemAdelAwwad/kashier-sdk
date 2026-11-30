---
id: 2
type: story
title: "Client-bound webhook verification, /v2/webhooks management resource, and cross-runtime gates"
parent: epic-04-webhooks
covers: [R1, R2, R3, R5]
after: [1]
refined: true
hitl: false
risk: high
---

# Client-bound webhook verification, /v2/webhooks management resource, and cross-runtime gates

## Description

Completes the client-bound half of `R1` and `R2`, all of `R3`, and the offline/runtime/packaging half of `R5` on top of Story 1's standalone verification seam: attaches a privately constructed, frozen `client.webhooks` resource on `Kashier` combining all `9` `/v2/webhooks` management endpoints (CRUD with default `client.mode` and strict `https:` URLs, events catalog, transaction and transfer delivery logs, `429`-aware resend, and signed test delivery with `0` default retries on mutations) alongside bound payment, payout, unified, and finality helpers. Verifies the complete root and `./webhooks` export manifests, subpath isolation after client binding, Node 20+/Bun offline suites, packaging audits, and Miniflare `workerd` smoke tests, supplying the verified `client.webhooks` surface for Story 3's live sandbox suite.

## Requirements

1. **Private frozen `client.webhooks` attachment and client-bound verification/finality parity** (R1, R2)
   **Given** two concurrent isolated `Kashier` instances (one configured with `paymentApiKey` only and one configured with both `paymentApiKey` and `transferApiKey`)
   **When** callers invoke `client.webhooks.verifyPayment`, `parsePayment`, `verifyPayout`, `parsePayout`, `verify`, `verifyAndParse`, `getPayoutFinalityStatus`, and `isPayoutFinal`
   **Then** `client.webhooks` is frozen (`Object.freeze`), holds `17` public methods typed strictly via the public `WebhooksResource` interface with zero exposure of internal credentials, `HttpClient`, or `createWebhooksResource`, and produces identical verification/finality results to Story 1's standalone functions using each instance's isolated credentials
   **And** on a client constructed without `transferApiKey`, `verifyPayout` and `verify` (on payout payloads) resolve `false` without throwing, while `parsePayout` and `verifyAndParse` (on payout payloads) throw `KashierConfigError` without echoing any secret.

2. **Webhook CRUD and events catalog (`list`, `create`, `listEvents`, `update`, `delete`)** (R3)
   **Given** valid calls to `client.webhooks.list`, `create`, `listEvents`, `update`, and `delete` (including IDs requiring URL encoding, omitted `mode` on `create`, custom `headers` with `undefined` values stripped, and trailing `RequestOptions`)
   **When** each operation executes
   **Then** all `5` operations route to `host: 'api'` with raw `secretKey` auth (`GET /v2/webhooks`, `POST /v2/webhooks`, `GET /v2/webhooks/events`, `PUT /v2/webhooks/{encodeURIComponent(webhookId)}`, `DELETE /v2/webhooks/{encodeURIComponent(webhookId)}`), `create` defaults `mode` to `client.mode` when omitted and documents the `5`-webhooks-per-mode limit and exact-match event semantics in JSDoc, `list` and `listEvents` return raw-faithful arrays (throwing secret-scrubbed `KashierApiError(httpStatus: 200)` on malformed non-array `200` bodies), `update` sends only defined partial fields returning `Webhook`, and `delete` returns `DeleteWebhookResponse`
   **And** `WebhookSubscriptionEvent` provides autocomplete for all `10` OpenAPI subscribable event literals while accepting forward-compatible strings from `listEvents()`.

3. **Delivery logs, `429`-aware resend, and signed test delivery (`listTransactionRecords`, `listTransferRecords`, `resendRecord`, `test`)** (R3)
   **Given** valid calls to `listTransactionRecords(transactionId, options?)`, `listTransferRecords(transferId, options?)`, `resendRecord(recordId, options?)`, and `test(webhookId, params?, options?)` (including omitted `params`, ad-hoc `url`/`headers`/`event` overrides, and an HTTP `429` response with or without `Retry-After` on `resendRecord`)
   **When** each operation executes
   **Then** `listTransactionRecords` (`GET /v2/webhooks/records/transaction/{encoded}`) and `listTransferRecords` (`GET /v2/webhooks/records/transfer/{encoded}`) target `api` with raw `secretKey` auth and preserve the `{ success, body }` envelope without double-nesting per `AD-5`, `resendRecord` (`POST /v2/webhooks/records/{encoded}/resend`) returns `ResendWebhookRecordResponse` on `200` and normalizes `429` into `KashierRateLimitError` (surfacing `retryAfterMs` when present) without auto-retrying, and `test` (`POST /v2/webhooks/{encoded}/test`) emits `{}` when `params` is omitted or defined overrides only, returning `TestWebhookResponse`.

4. **Pre-flight validation, strict `0`-retry mutations, protected auth headers, and secret redaction** (R3)
   **Given** invalid inputs (`http://` or malformed URLs on `create`/`update`/`test`, blank or `'.'`/`'..'` path IDs, blank `name`, empty or blank `events`, invalid `mode`, non-boolean `isActive`, non-string `headers` values, or empty `update` params), simulated `429`/`503`/network errors, caller `options.headers` attempting to override `Authorization`, and all `8` Kashier error envelopes
   **When** `client.webhooks` management methods execute
   **Then** every invalid input throws `KashierConfigError` pre-flight before issuing any HTTP call
   **And** all `5` mutating calls (`create`, `update`, `delete`, `resendRecord`, `test`) default strictly to `0` automatic retries (issuing `1` attempt unless caller passes `options.maxRetries > 0`) and never emit a fabricated `Idempotency-Key` header, all `4` `GET` reads inherit safe `GET` retries, caller `options.headers` cannot overwrite SDK-managed `Authorization`, all `8` Kashier error envelopes normalize into their typed `KashierApiError` subclasses, and secrets (`secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `api-key`, `x-kashier-signature`) are redacted across all thrown errors and telemetry hooks.

5. **Complete Epic 4 export manifest and cross-runtime offline parity (Node 20+ & Bun)** (R5)
   **Given** the completed Epic 4 public surface across root `kashier-sdk` and subpath `kashier-sdk/webhooks`
   **When** offline unit and contract suites run on both **Node 20+** and **Bun**
   **Then** `100%` of offline suites pass identically on both runtimes, confirming `Kashier` public instance keys `['crypto', 'merchantId', 'mode', 'orders', 'sessions', 'webhooks']`, frozen `client.webhooks` with all `17` methods, `44` root runtime exports, `15` `./webhooks` subpath runtime exports, all `32` added root types, zero internal factory/transport leaks (`createWebhooksResource`, `HttpClient`, `MerchantCredentials`, `default`), zero `node:*`/bare-builtin imports, and zero `process.env` reads.

6. **Packaging re-verification, subpath isolation preservation, and Miniflare (`workerd`) smoke gate** (R5)
   **Given** the compiled dual ESM/CJS package after wiring `client.webhooks` onto `Kashier`
   **When** `biome check .`, `typecheck:build`, `typecheck`, `tsdown` build, hardened `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`, and Miniflare (`workerd`) runtime smoke tests execute
   **Then** every lint, type, build, and packaging audit passes with `0` errors and confirms `dist/webhooks.{mjs,cjs}` and its transitive chunks remained `100%` isolated from `HttpClient` and `client.webhooks` REST code, `0` exported `any` across all `.d.{mts,cts}`, `0` runtime dependencies, and a clean tarball shipping only `dist/`, `package.json`, and `README.md`
   **And** Miniflare (`workerd`) smoke tests pass for both standalone `kashier-sdk/webhooks` (`dist/webhooks.mjs`) and `client.webhooks` management + bound verification (`dist/index.mjs`).

## Boundaries

- Must not change: Story 1's standalone `kashier-sdk/webhooks` public API, verification algorithms, and zero-`HttpClient` subpath isolation invariant; Epic 1 `HttpClient` retry policy (`GET` retries stay enabled) and error hierarchy; Epic 2 `client.sessions` and Epic 3 `client.orders` public surfaces.
- Out of scope for this story: Opt-in live Kashier sandbox integration tests against `test-api.kashier.io` and empirical resolution of `OQ-E04-1`–`OQ-E04-4` (Story 3); Payout REST APIs (`v1.1`); framework route middleware and webhook idempotency persistence.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/epic-04-webhooks.md, sections Requirements (R1, R2, R3, R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-5, AD-6, AD-7, AD-9), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-24, AD-25, AD-26, AD-27, AD-28)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml, sections module_layout, public_exports, client_attachment, constants, verification_contracts, webhooks_resource, packaging_and_ci_hardening, wire_dtos

## Notes

- Risk reason (high): Wiring `9` `/v2/webhooks` routes onto `Kashier` touches mutating HTTP operations (including rate-limited `resendRecord`), private client encapsulation (`INV-1`), and shared root/subpath packaging where an accidental cross-import could pull `HttpClient` into `dist/webhooks.*`.
- High-risk check: Run fault-injection tests proving a `503` or `429` followed by `200` on each of the `5` mutating methods (`create`, `update`, `delete`, `resendRecord`, `test`) stops after exactly `1` HTTP attempt when `maxRetries` is omitted, and inspect compiled `dist/index.d.{mts,cts}` and `dist/webhooks.{mjs,cjs,d.mts,d.cts}` after wiring `client.webhooks` to confirm zero `any`, zero `HttpClient`/`createWebhooksResource` leaks, and intact subpath isolation.
