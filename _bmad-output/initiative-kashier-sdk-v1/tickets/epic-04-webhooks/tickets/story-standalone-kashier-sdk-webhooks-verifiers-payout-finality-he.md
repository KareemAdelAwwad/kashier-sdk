---
id: 1
type: story
title: "Standalone kashier-sdk/webhooks verifiers, payout finality helpers, and subpath packaging"
parent: epic-04-webhooks
covers: [R1, R2, R4]
after: ['1.1', '1.2']
refined: true
hitl: false
risk: high
---

# Standalone kashier-sdk/webhooks verifiers, payout finality helpers, and subpath packaging

## Description

Delivers the standalone half of `R1` and `R2` plus all of `R4` on top of Epic 1's Web Crypto engine, error hierarchy, and `tsdown`/CI pipeline: edge and backend consumers verify and parse payment webhooks (sorted `data.signatureKeys`, strict RFC 3986 value-only encoding, signed-field presence guard, and `E05` `cardToken`/`agreementId` fields), unsorted raw payout webhooks with fail-closed `openForReturn` finality helpers, and unified mixed-endpoint dispatches via a lightweight, tree-shakeable `kashier-sdk/webhooks` subpath containing zero `HttpClient` or REST resource code. Also ships dual-entry `./webhooks` packaging and Epic 1's deferred `AI-6` `audit:dist`, `@types/bun` pin, Vitest, and CI hardening, establishing the verified standalone verification seam that Story 2 binds onto `client.webhooks`.

## Requirements

1. **Constant-time payment webhook verification, strict RFC 3986 value-only encoding, and signed-field guard** (R1)
   **Given** raw `string` or `Uint8Array` Kashier payment webhook bodies and `x-kashier-signature` header values (`string | null | undefined`, including the official test vector `9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4` with `channel: "online | e-commerce"`, values containing `!'()*`, whitespace-padded `paymentApiKey`, and payloads carrying a `data.hash` field)
   **When** `verifyPaymentWebhook(input, paymentApiKey, options?)` or `parsePaymentWebhook(input, paymentApiKey, options?)` runs
   **Then** it decodes `Uint8Array` via fatal UTF-8, trims `paymentApiKey` consistently with client config, ignores `data.hash`, enforces that every field in `options.requiredSignedFields` (default `DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`: `['status', 'amount', 'currency', 'merchantOrderId']`; explicit `[]` disables the guard) appears in `data.signatureKeys` and as an own non-nullish primitive property on `data`, sorts a copy of `data.signatureKeys` by ASCII code-point order, percent-encodes values only with strict RFC 3986 (`%20`, `%7C`, escaping `!'()*`, never `URLSearchParams`), and verifies HMAC-SHA256 in constant time against the official vector bit-for-bit
   **And** `verifyPaymentWebhook` resolves `false` without throwing on blank key, invalid options, missing/non-64-hex signature, invalid UTF-8/JSON, prototype/non-primitive signed fields, missing required signed fields, or HMAC mismatch, whereas `parsePaymentWebhook` returns typed `PaymentWebhookEvent` on success and throws `KashierConfigError` (blank key / invalid options) or `KashierSignatureError` (`MISSING_SIGNATURE`, `INVALID_HEX`, `MALFORMED_PAYLOAD`, `MISSING_SIGNED_FIELDS`, `SIGNATURE_MISMATCH`) with zero raw key or signature echoing in messages, `cause`, or `toJSON()`.

2. **Typed `E05` recurring webhook payload fields and operational JSDoc warnings** (R1)
   **Given** verified payment webhook payloads containing recurring checkout tokenization and agreement data (`cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card`, `agreement`, and additional raw Kashier fields)
   **When** downstream consumers inspect the parsed `PaymentWebhookEvent` returned by `parsePaymentWebhook` or `parseWebhook`
   **Then** `PaymentWebhookData` exposes optional `cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card` (`PaymentWebhookCard`), and `agreement` (`PaymentWebhookAgreement`) alongside raw-faithful passthrough properties with explicit `| undefined` on every optional field and `0` `any`
   **And** public JSDoc and exported constants (`PAYMENT_WEBHOOK_EVENTS`, `WEBHOOK_SUBSCRIBABLE_EVENTS`) document exact-match event subscriptions (`refund` does not deliver `partial_refund`), branching on `data.status` rather than `event` (`event: "pay"` with `data.status: "FAILURE"`), and `200`/`409` delivery ACK with `(transactionId, status)` deduplication.

3. **Unsorted raw payout webhook verification and fail-closed `openForReturn` finality helpers** (R2)
   **Given** flat top-level single and batch payout webhook payloads signed with `transferApiKey`, plus payout status inputs across `TRANSFERRED` (`openForReturn: false`, `true`, omitted, or non-boolean), `FAILED`, `PENDING`, `INITIATED`, `IN_TRANSIT`, `PARTIALLY_TRANSFERRED`, unrecognized statuses, and malformed/non-object inputs
   **When** `verifyPayoutWebhook`, `parsePayoutWebhook`, `getPayoutFinalityStatus`, and `isPayoutFinal` execute
   **Then** payout verification enforces default `requiredSignedFields` (`['status', 'amount', 'merchantId']`, overridable via options), iterates `payload.signatureKeys` in exact array order without sorting and without URL-encoding, verifies in constant time with trimmed `transferApiKey`, rejects `{ event, data }` payment envelopes, returns `false` on failures in `verifyPayoutWebhook`, and throws `KashierConfigError` (blank `transferApiKey` / invalid options) or `KashierSignatureError` in `parsePayoutWebhook`
   **And** pure synchronous `getPayoutFinalityStatus(input)` and `isPayoutFinal(input)` never throw, uphold `isPayoutFinal(input) === getPayoutFinalityStatus(input).isFinal`, return `isFinal: true` only for `TRANSFERRED` with `openForReturn === false` (`final_transferred`) or `FAILED` (`final_failed`), and fail closed (`isFinal: false`, `isReturnable: true`) whenever `status === 'TRANSFERRED'` and `openForReturn !== false`.

4. **Unified mixed-endpoint webhook dispatcher** (R2)
   **Given** incoming webhooks arriving on a shared endpoint subscribed to both payment and payout events, verified via `verifyWebhook(input, keys, options?)` or `parseWebhook(input, keys, options?)` with `paymentApiKey`, `transferApiKey`, both, or neither
   **When** payment (`{ event, data }` with `data.signatureKeys`), flat payout (top-level `signatureKeys`), ambiguous (having both), or unrecognized payloads are dispatched
   **Then** payment payloads verify with `paymentApiKey` returning `{ kind: 'payment', event: PaymentWebhookEvent }`, payout payloads verify with `transferApiKey` returning `{ kind: 'payout', event: PayoutWebhookEvent }`, and option overrides (`paymentRequiredSignedFields`, `payoutRequiredSignedFields`) forward strictly to their respective verifiers
   **And** missing/blank matched key returns `false` in `verifyWebhook` and throws `KashierConfigError` in `parseWebhook`, while unrecognized or ambiguous shapes return `false` in `verifyWebhook` and throw `KashierSignatureError` (`UNKNOWN_PAYLOAD_SHAPE`) in `parseWebhook`.

5. **Tree-shakeable `kashier-sdk/webhooks` dual ESM/CJS subpath export and root re-exports** (R1, R2, R4)
   **Given** the dual-entry build publishing `.` (`kashier-sdk`) and `./webhooks` (`kashier-sdk/webhooks`) with paired `"types"`-first ESM (`.d.mts`/`.mjs`) and CJS (`.d.cts`/`.cjs`) exports
   **When** consumers import from `kashier-sdk/webhooks` and from root `kashier-sdk` in ESM and CJS
   **Then** `kashier-sdk/webhooks` exports all `15` contracted runtime values (`DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`, `PAYMENT_WEBHOOK_EVENTS`, `PAYOUT_WEBHOOK_STATUSES`, `WEBHOOK_SUBSCRIBABLE_EVENTS`, `KashierError`, `KashierConfigError`, `KashierSignatureError`, `getPayoutFinalityStatus`, `isPayoutFinal`, `parsePaymentWebhook`, `parsePayoutWebhook`, `parseWebhook`, `verifyPaymentWebhook`, `verifyPayoutWebhook`, `verifyWebhook`) and `20` types with zero `HttpClient`, `Kashier`, or REST resource code in its compiled bundle or transitive shared chunks
   **And** root `kashier-sdk` re-exports all `12` new standalone runtime values (`44` total root values alongside existing errors) and standalone verification types without re-exporting internal helpers or breaking acyclic module layering.

6. **Epic 1 `AI-6` packaging/CI hardening and cross-runtime `workerd` subpath gate** (R4)
   **Given** the extended dual-entry build, hardened `audit:dist`, package manifest, Vitest configuration, and GitHub Actions CI workflow
   **When** offline Vitest suites run on both **Node 20+** and **Bun**, alongside `biome check .`, `typecheck:build`, `typecheck`, `tsdown` build, `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`, and Miniflare (`workerd`) runtime smoke tests
   **Then** `100%` of offline unit and contract tests pass identically on Node 20+ and Bun; `audit:dist` verifies all `8` `dist/{index,webhooks}.{mjs,cjs,d.mts,d.cts}` files, `0` runtime dependencies, `0` `node:*` or bare Node built-in (`module.builtinModules`) imports, `0` runtime `process.env` reads, `0` `HttpClient`/REST transport references inside `dist/webhooks.*` and its transitive chunks, and `0` exported `any` across all `.d.{mts,cts}`; `attw --pack .` and `publint` report `0` errors; and `npm pack --dry-run` ships only `dist/`, `package.json`, and `README.md`
   **And** `@types/bun` is pinned to `"1.4.5"` in `package.json`, Vitest suite selection is additive when both runtime and integration test paths are passed (without dropping integration tests), CI runs Bun Vitest once in a dedicated job rather than twice across the Node `20`/`22` matrix, and Miniflare (`workerd`) mounts compiled `dist/webhooks.mjs` (plus emitted shared `dist/*.mjs` chunks) passing standalone payment (`9610477b...`), payout, unified dispatch, `isPayoutFinal`, and secret non-leakage smoke checks.

## Boundaries

- Must not change: Existing Epic 1 `Kashier` client, `HttpClient`, Web Crypto signing, and error hierarchy public contracts; Epic 2 `client.sessions` and redirect signature verification (redirect verification stays on root `kashier-sdk` and `client.sessions`, never pulled into `kashier-sdk/webhooks`); Epic 3 `client.orders` surface; zero runtime dependencies and zero `process.env` reads in runtime code.
- Out of scope for this story: Client-bound `client.webhooks` attachment and all `9` `/v2/webhooks` management HTTP endpoints (Story 2); opt-in live Kashier sandbox integration tests and `OQ-E04-1`–`OQ-E04-4` resolution (Story 3); framework route middleware, webhook idempotency persistence, `v1.1` Payout REST APIs, and prior optional cross-module defensive guards (`F-11`/`F-08`/`F-06`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/epic-04-webhooks.md, sections Requirements (R1, R2, R4), Constraints (C1–C3, C5, C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-3, AD-4, AD-6, AD-9), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/arch-epic-webhooks.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-24, AD-25, AD-26, AD-28), Stack
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml, sections module_layout, public_exports, constants, verification_contracts, packaging_and_ci_hardening, wire_dtos
- retrospective — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/epic-01-core-client-retrospective.md, section Action items (AI-6)

## Notes

- Risk reason (high): Subtle canonicalization bugs (`URLSearchParams` `+` encoding, `localeCompare` sorting, sorting/encoding payout keys, trusting `data.hash`, or leaking `HttpClient` into `kashier-sdk/webhooks`) directly violate `INV-2`, `INV-3`, `OKR-2`, and `OKR-3`.
- High-risk check: Cross-verify both canonicalizers against an independent `node:crypto` HMAC-SHA256 oracle in tests (explicitly proving that sorting or URL-encoding a payout payload fails verification and that `URLSearchParams`-style `+` encoding breaks `"online | e-commerce"` payment verification), and manually inspect the compiled `dist/webhooks.{mjs,cjs}` output and any transitive chunks to confirm zero `HttpClient`/REST transport code and zero raw secret/signature strings in serialized `KashierSignatureError` objects.
