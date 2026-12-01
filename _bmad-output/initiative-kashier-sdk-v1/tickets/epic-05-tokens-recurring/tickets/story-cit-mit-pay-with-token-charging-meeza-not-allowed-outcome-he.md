---
id: 2
type: story
title: "CIT/MIT Pay-with-Token charging, MEEZA_NOT_ALLOWED outcome helpers, and cross-runtime package gates"
parent: epic-05-tokens-recurring
covers: [R4, R5]
after: [1]
refined: true
hitl: false
risk: high
---

# CIT/MIT Pay-with-Token charging, MEEZA_NOT_ALLOWED outcome helpers, and cross-runtime package gates

## Description

Delivers `R4` and the offline, Cloudflare Workers (`workerd`), and packaging/audit halves of `R5` on top of Story 1's `client.tokens` foundation: implements strict discriminated-union CIT (`ECOMMERCE` + mandatory CVV `securityCode` + 3DS, zero `ccvToken`) and MIT (`MOTO` and recurring `CONTAUTH | RECURRING` + `agreement.id`, `enable3DS: false`, `OQ-4` safe unions) Pay-with-Token charging on `POST fep/v3/orders` (`0` default retries, HTTP `200` business-decline passthrough), exposes pure fail-closed `getTokenChargeOutcome` and `isMeezaNotAllowed` helpers plus frozen constants on both `client.tokens` and root `kashier-sdk`, extends the static dist audit for `E05` subpath isolation, and proves the complete `E05` surface across Node 20+, Bun, Miniflare `workerd`, and dual-format packaging gates. Supplies the verified `client.tokens` + extended `client.sessions` surface for Story 3's live sandbox suite.

## Requirements

1. **Strict CIT vs. MIT Pay-with-Token charging (`client.tokens.charge`) and `OQ-4` safe unions** (R4)
   **Given** valid and invalid calls to `client.tokens.charge(params, options?)` across CIT (`interactionSource: 'ECOMMERCE'` with 3–4 digit `securityCode`, default `enable3DS: true`, and optional mutually exclusive `installments: { planId } | { plandId }`), MIT `MOTO` (`interactionSource: 'MOTO'`, `enable3DS: false`), and MIT recurring (`interactionSource: 'CONTAUTH' | 'RECURRING'` with mandatory `agreement: { id }`, `enable3DS: false`), plus optional `connectedAccount` (`string` or `{ merchantId }`), `reconciliation`, `origin`, `metaData`, `timestamp`, and trailing `RequestOptions`
   **When** `client.tokens.charge()` validates inputs, signs, and calls Kashier
   **Then** it routes to `POST /v3/orders` on `host: 'fep'` authenticated with Web Crypto `Kashier-Hash` order signing (`/?payment={merchantId}.{order.reference}.{order.amount}.{order.currency}.{customer.reference}` preserving strict `string` `order.amount` precision), auto-injects `apiOperation: 'PAY'`, `merchantId`, and ISO `timestamp` (when omitted), rejects any runtime `ccvToken` property, missing/invalid CIT `securityCode`, CVV or `installments` on MIT calls, missing `agreement.id` on recurring calls, or both `planId` and `plandId` together pre-flight with `KashierConfigError` (zero HTTP calls, never echoing `securityCode` or secrets), enforces strictly `0` default retries with zero fabricated `Idempotency-Key` headers (retrying only on explicit per-call `options.maxRetries > 0`), returns HTTP `200` business declines and `AUTHENTICATION_INITIATED` 3DS responses without throwing, and normalizes all `8` non-2xx error envelopes with CVV/keys redacted.

2. **Fail-closed `getTokenChargeOutcome` and `isMeezaNotAllowed` dual companion helpers** (R4)
   **Given** HTTP `200` `PayWithTokenResult` payloads covering `CAPTURED`/`AUTHORIZED`, 3DS `AUTHENTICATION_INITIATED` / `AUTHENTICATION_IN_PROGRESS` / `authentication.redirectUrl`, `FAILED`/`FAILURE`/`REJECTED`, `PENDING`/`INITIATED`, `MEEZA_NOT_ALLOWED` (in HTTP `200` payloads or caught `KashierApiError` fields), unrecognized statuses, and malformed/non-object inputs
   **When** callers invoke `client.tokens.getChargeOutcome(input)` or standalone root `getTokenChargeOutcome(input)`, or `isMeezaNotAllowed(input)` via either `client.tokens.*` or standalone root `kashier-sdk` exports
   **Then** both pure synchronous helpers never throw, `isMeezaNotAllowed(input)` detects exact `'MEEZA_NOT_ALLOWED'` across both HTTP `200` responses and `KashierApiError` instances (returning `false` otherwise), and `getTokenChargeOutcome(input)` classifies inputs fail-closed into `'declined'` (with `isMeezaNotAllowed: true` when Meeza is blocked), `'authentication_required'` (`requires3DS: true`, exposing `redirectUrl`), `'captured'` (`isCaptured: true`), `'pending'`, or `'unknown'`.

3. **Complete Epic 5 root export manifest and offline cross-runtime parity (Node 20+ & Bun)** (R4, R5)
   **Given** the completed `E05` public surface across root `kashier-sdk` and untouched subpath `kashier-sdk/webhooks`
   **When** offline unit and contract suites run on both **Node 20+** (`npm test`) and **Bun** (`bunx --bun vitest run`)
   **Then** `100%` of offline suites pass identically on both runtimes, confirming `Kashier` public instance keys `['crypto', 'merchantId', 'mode', 'orders', 'sessions', 'tokens', 'webhooks']`, frozen `client.tokens` with all `10` public keys (`charge`, `create`, `delete`, `deleteByCustomer`, `export`, `get`, `getChargeOutcome`, `isMeezaNotAllowed`, `list`, `listByCustomer`), `50` root runtime value exports (`44` prior + `CARD_BRANDS`, `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, `getTokenChargeOutcome`, `isMeezaNotAllowed`), all `44` added root types with explicit `| undefined` and `0` `any`, `15` unchanged `./webhooks` subpath exports, and zero internal leaks (`createTokensResource`, `createCustomerTokenOps`, `createMerchantTokenOps`, `createPayWithTokenOp`, `HttpClient`, `MerchantCredentials`, `default`).

4. **Hardened `audit:dist` subpath guard, dual-format packaging, and Miniflare (`workerd`) smoke gate** (R5)
   **Given** the compiled dual ESM/CJS package with extended static dist isolation checks banning `/v3/cards/`, `/v3/orders`, `createTokensResource`, `createSessionsResource`, and `createOrdersResource` inside `dist/webhooks.{mjs,cjs}` and its transitive chunks
   **When** `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm pack --dry-run`, and `npm run test:runtime` (Miniflare `workerd`) run
   **Then** every gate exits `0`, `audit:dist` and its unit suite verify `0` Node built-ins, `0` `process.env`, `0` exported `any`, `0` runtime dependencies, and `100%` `dist/webhooks.*` isolation from `E05` routes/factories, `attw --pack .` (`8/8`) and `publint` report `0` errors, `npm pack --dry-run` ships strictly `dist/`, `package.json`, and `README.md`, and Miniflare `workerd` passes smoke checks exercising `client.tokens` (`listByCustomer`, `deleteByCustomer`, `list`, binary `Uint8Array` `export`, `delete`, CIT & MIT `CONTAUTH` `charge` with `0` retries, `getChargeOutcome`, `isMeezaNotAllowed`, CVV/PAN redaction) and recurring `client.sessions.create()` alongside isolated `dist/webhooks.mjs`.

## Boundaries

- Must not change: Story 1's CVV/PAN redaction semantics, binary HTTP transport, `E02` recurring session compatibility, and `7` customer/merchant token endpoints; `E01`–`E04` public surfaces and `kashier-sdk/webhooks` `15`-value subpath export contract; zero runtime dependencies and zero `process.env` reads in runtime code.
- Out of scope for this story: Opt-in live Kashier sandbox integration tests against `test-api.kashier.io` / `test-fep.kashier.io` and empirical resolution of `OQ-E05-1`–`OQ-E05-5` (Story 3); Direct API raw-card/Wallet/InstaPay/Kiosk/BNPL rails (`v1.2`); bulk recurring XLSX endpoints; fake managed Subscriptions API.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/epic-05-tokens-recurring.md, sections Requirements (R4, R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-2, AD-4, AD-5, AD-6, AD-7, AD-9)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-29, AD-32, AD-33, AD-34)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml, sections public_exports, client_attachment, constants, tokens_resource, packaging_and_audit_gates, wire_dtos
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-4

## Notes

- Risk reason (high): `POST fep/v3/orders` executes live money-moving CIT/MIT charges where a retry bug causes double-charging (`INV-4`), an `order.amount` formatting mismatch breaks `Kashier-Hash`, or an accidental `securityCode` echo leaks cardholder CVVs (`INV-5`).
- High-risk check: Run fault-injection tests proving a `503` or `429` followed by `200` on `client.tokens.charge()` stops after exactly `1` HTTP attempt without emitting `Idempotency-Key` (while explicit `options.maxRetries: 1` retries), cross-verify exact `Kashier-Hash` digests for `"20"` vs. `"20.00"` with `.{customerReference}` against an independent `node:crypto` oracle, and inspect compiled `dist/index.d.{mts,cts}` and `dist/webhooks.{mjs,cjs}` to confirm `0` `any`, `0` factory leaks, and intact subpath isolation.
