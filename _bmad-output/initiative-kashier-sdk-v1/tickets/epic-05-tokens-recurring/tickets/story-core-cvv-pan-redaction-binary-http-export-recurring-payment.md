---
id: 1
type: story
title: "Core CVV/PAN redaction, binary HTTP export, recurring Payment Sessions v3 consent, and dual-host token management"
parent: epic-05-tokens-recurring
covers: [R1, R2, R3]
after: ['1.1', '1.2', '1.3', '2.1', '4.1']
refined: true
hitl: false
risk: high
---

# Core CVV/PAN redaction, binary HTTP export, recurring Payment Sessions v3 consent, and dual-host token management

## Description

Delivers `R1`, `R2`, and `R3` on top of the shipped Core Client, Payment Sessions v3, and Webhooks seams: extends canonical CVV/PAN redaction and Web-Standard binary `Uint8Array` HTTP response handling in core, adds backward-compatible recurring `SessionAgreement` consent with mandatory `customer.reference` pre-flight validation on `client.sessions.create()`, and attaches a privately constructed, frozen `client.tokens` resource covering all `4` customer `/v3/cards/*` operations on `fep` (`Kashier-Hash` tokenization auth and required `merchantId` on `DELETE` per `OQ-2`) and all `3` merchant-admin `/v3/payment/tokenization/tokens*` operations on `api` (raw `secretKey` auth and Web-Standard binary export) with `0` default retries on mutations. Establishes the verified `client.tokens` foundation that Story 2 extends with CIT/MIT Pay-with-Token charging and cross-runtime packaging gates.

## Requirements

1. **Canonical CVV/PAN redaction and Web-Standard binary HTTP transport** (R1, R2)
   **Given** API error envelopes, nested `card` objects containing unmasked `13`–`19` digit card numbers (distinct from masked values like `512345******2346`), sensitive keys (`securityCode`, `cvv`, `cvc`, `cvv2`, `pan`, `cardNumber`), request-scoped raw PAN secrets passed on standalone card tokenization, and binary HTTP `200`, empty `204`, and non-2xx error responses
   **When** error redaction, telemetry hooks, and binary HTTP requests execute
   **Then** canonical redaction scrubs every CVV/PAN key and unmasked nested `card.number` to `"[REDACTED]"` while preserving already-masked card strings and unrelated numeric fields, request-scoped raw PANs never appear in error messages, causes, `rawBody`, `toJSON()`, or telemetry hooks (without adding short 3–4 digit CVVs to literal substring scrubbing), and binary responses return `{ data: Uint8Array, contentType, contentDisposition }` via Web-Standard `response.arrayBuffer()` without forcing `Accept: application/json` (returning empty `Uint8Array` on `204` and decoding non-2xx error bytes as UTF-8 into normalized `KashierApiError` subclasses).

2. **Backward-compatible recurring Payment Sessions v3 consent and `E04` webhook pairing** (R3)
   **Given** callers invoking `client.sessions.create()` with existing `E02` one-time parameters, minimal `SessionAgreementBase` (`{ type: 'RECURRING' | 'UNSCHEDULED' }`), custom `<TAgreement>` extensions, or full `SessionAgreement` schedule fields (`amountVariability`, `paymentFrequency`, `expiryDate` as ISO string or `Date`, `minimumDaysBetweenPayments`, `maximumAmountPerPayment`, `numberOfPayments`, `id`), plus `saveCard`, `retrieveSavedCard`, and `interactionSource`
   **When** session pre-flight validation and request serialization execute
   **Then** existing `E02` one-time callers remain `100%` source- and runtime-compatible, `SessionAgreement` validates and serializes defined schedule properties (stripping `undefined` keys and serializing `Date` via ISO-8601 while preserving caller-extended keys), any call specifying `saveCard`, `retrieveSavedCard: true`, `interactionSource: 'RECURRING'`, or `agreement` without a non-empty trimmed `customer.reference` fails pre-flight with `KashierConfigError` before issuing any HTTP request, and verified `E04` payment webhook payloads (`cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card`, `agreement`) pair directly with `client.tokens` with zero unsafe casts.

3. **Private frozen `client.tokens` attachment and customer `/v3/cards/*` operations on `fep`** (R1)
   **Given** two concurrent isolated `Kashier` instances invoking `client.tokens.listByCustomer(customerReference, options?)`, `get(token, { customerReference }, options?)`, `deleteByCustomer(token, customerReference, options?)`, and `create(params, options?)`
   **When** each customer token operation executes
   **Then** `client.tokens` is constructed privately from `#http` and `#credentials` and frozen via `Object.freeze` without exposing internal factories, `HttpClient`, or `MerchantCredentials`; all `4` operations route to `host: 'fep'` authenticated with Web Crypto `Kashier-Hash` (`/?tokenization={merchantId}.{customerReference}` per `OQ-2`), auto-injecting `merchantId` (including the mandatory `merchantId` query parameter on `DELETE /v3/cards/tokens/{encodeURIComponent(token)}`), rejecting blank or `.`/`..` path segments, rejecting invalid card PAN/expiry/CVV pre-flight with `KashierConfigError` (never echoing raw PAN or CVV), carrying a prominent PCI DSS SAQ-D JSDoc warning on `create()`, enforcing `0` default retries with zero `Idempotency-Key` headers on `POST`/`DELETE`, inheriting safe `GET` retries on reads, and normalizing all `8` error envelopes with secrets and raw PANs redacted.

4. **Merchant-wide `/v3/payment/tokenization/tokens*` governance operations on `api`** (R2)
   **Given** callers invoking `client.tokens.list(params?, options?)`, `export(options?)`, and `delete(token, options?)` (including `page`, `limit`, `sortType: 1 | -1`, runtime `undefined` keys, unknown extra query keys, encoded token IDs, and trailing `RequestOptions`)
   **When** each merchant token operation executes
   **Then** all `3` operations route to `host: 'api'` with raw `secretKey` auth (`Authorization: <secretKey>`, no `Bearer ` prefix, un-overridable by caller `options.headers`), `list()` strictly whitelists only `page`, `limit`, and `sortType` (stripping `undefined`, rejecting invalid values with `KashierConfigError`, never forwarding unknown query keys) and preserves `{ message, data, pagination }` without double-nesting, `export()` returns Web-Standard `{ data: Uint8Array, contentType, contentDisposition }`, `delete()` rejects blank or `.`/`..` path segments and defaults strictly to `0` retries without emitting `Idempotency-Key`, and all `8` error envelopes normalize cleanly with secrets redacted.

5. **Offline Node 20+ and Bun unit/contract parity and modular boundaries** (R1, R2, R3)
   **Given** the completed core redaction/binary transport extensions, extracted sessions validation, and modular `client.tokens` customer + merchant implementation
   **When** `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test` (Node 20+), and `bunx --bun vitest run` (Bun) run
   **Then** `100%` of offline unit and contract suites pass identically on both Node 20+ and Bun with zero `node:*`/bare built-in imports, zero `process.env` reads, zero sibling cross-imports across resource folders, every modified or created runtime file kept cleanly under `~500` lines, explicit `| undefined` on all optional public properties (`exactOptionalPropertyTypes: true`), and zero `any` in public types.

## Boundaries

- Must not change: Existing `E01` `Kashier-Hash` algorithms and `GET`-only retry semantics; existing `E02` one-time `client.sessions.create()`, `list()`, `getPaymentStatus()`, and redirect verification behavior; existing `E03` `client.orders` surface; existing `E04` `kashier-sdk/webhooks` subpath (`15` exports, zero `HttpClient`/REST imports) and `client.webhooks` surface; zero runtime dependencies.
- Out of scope for this story: CIT/MIT Pay-with-Token `POST fep/v3/orders` (`client.tokens.charge`), `getTokenChargeOutcome`/`isMeezaNotAllowed` helpers, static dist audit `E05` subpath-isolation marker additions, and Miniflare `workerd` smoke tests (Story 2); opt-in live Kashier sandbox integration tests and `OQ-E05-1`–`OQ-E05-5` empirical wire probing (Story 3); prior deferred optional hardening (`F-11`, `F-08`, `F-06`, `F-07`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/epic-05-tokens-recurring.md, sections Requirements (R1, R2, R3), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-7, AD-10), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md, sections Codebase grounding, Story seam contracts, Invariants and decisions (AD-29, AD-30, AD-31, AD-34)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml, sections core_extensions, module_layout, client_attachment, sessions_recurring_extension, tokens_resource, wire_dtos
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-2, OQ-3

## Notes

- Risk reason (high): Touches shared core error redaction and HTTP transport (`binary` responses + `extraSecrets`), extends existing `E02` session validation (`sessions/index.ts` is already `479` lines and requires validation extraction), and handles sensitive PCI card PAN/CVV inputs and non-idempotent token deletions.
- High-risk check: Run fault-injection tests proving `503`/`429` then `200` on `create()`, `deleteByCustomer()`, and merchant `delete()` each stop after exactly `1` HTTP attempt without emitting `Idempotency-Key`, verify raw PAN/CVV never appear in serialized errors or telemetry while masked PANs (`512345******2346`) and short numeric fields remain intact, and verify all existing `E01`–`E04` unit/contract suites pass unmodified.
