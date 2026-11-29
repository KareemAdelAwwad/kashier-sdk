---
id: 1
type: story
title: "Core Kashier client, Web Crypto signing, error hierarchy, and base types"
parent: epic-01-core-client
covers: [R1, R3, R4, R6, R7]
after: []
refined: true
hitl: false
risk: high
---

# Core Kashier client, Web Crypto signing, error hierarchy, and base types

## Description

Delivers the isolated `Kashier` client core, Web Crypto HMAC-SHA256 engine and `Kashier-Hash` signers, 12-class 8-shape secret-redacted error hierarchy, shared base domain types with `"NA"` sentinel helpers, and the cleaned Web-Standard workspace baseline (package manifest cleanup, isolated Web-Standard strict TypeScript build config, Vitest, Biome, and `.env*` gitignore protection). This establishes the isolated client, crypto, error-normalizer, and shared-type foundation that Story 2 builds dual-host HTTP transport and dual-format packaging onto, while leaving HTTP request execution and HTTP `200` response handling to Story 2.

## Requirements

1. **Isolated concurrent client instantiation and credential validation** (R1)
   **Given** two distinct tenant configurations — one in `'test'` mode (with `ksk_test_` or legacy unprefixed Secret Key) and one in `'live'` mode (with `ksk_live_` or legacy unprefixed Secret Key)
   **When** a caller instantiates both `Kashier` clients concurrently in the same process without setting any `process.env` variables
   **Then** each instance exposes only its own read-only `mode`, `merchantId`, and bound `crypto` helpers with zero shared mutable state and zero credential leakage across instances or enumerable properties
   **And** constructor inputs with surrounding whitespace are trimmed before validation, optional `timeoutMs` (finite `> 0`) and `maxRetries` (integer `>= 0`) are validated, and the configured `fetch` and telemetry callbacks are accepted cleanly for transport use.

2. **Fail-fast credential and mode-vs-prefix rejection without secret echo** (R1, R4)
   **Given** an invalid `Kashier` configuration — missing or whitespace-only `merchantId`, `secretKey`, or `paymentApiKey`, an empty `transferApiKey`, an invalid `mode`, a `ksk_test_` secret in `'live'` mode, a `ksk_live_` secret in `'test'` mode, or invalid `timeoutMs`/`maxRetries`
   **When** `new Kashier(config)` is called
   **Then** it throws `KashierConfigError` immediately
   **And** the error message and serialized JSON never echo raw `secretKey`, `paymentApiKey`, or `transferApiKey` values.

3. **Constant-time Web Crypto HMAC-SHA256 and `Kashier-Hash` signing** (R3)
   **Given** the official Kashier order hash vector (`merchantId: "mid-0-1"`, `orderReference: "99"`, `amount: "20"`, `currency: "EGP"`, `paymentApiKey: "11111"`), an order hash with an optional `customerReference`, 3DS resume and tokenization hash inputs, and both `string` and `Uint8Array` HMAC payloads
   **When** the standalone and client-bound async Web Crypto helpers (`hmacSha256Hex`, `verifyHmacSha256Hex`, `createOrderHash`, `create3dsResumeHash`, `createTokenizationHash`) execute
   **Then** `createOrderHash` produces the exact 64-character lowercase hex digest `606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec`, appends `.{customerReference}` when provided, and preserves exact decimal string formatting (`"20"` vs. `"20.00"` yield distinct digests), while `create3dsResumeHash` signs `/?payment={merchantId}.{kashierOrderId}` and `createTokenizationHash` signs `/?tokenization={merchantId}.{customerReference}`
   **And** `createOrderHash` rejects non-string or blank `amount` or blank `customerReference` with `KashierConfigError`, while `hmacSha256Hex` and `verifyHmacSha256Hex` support both `string` and `Uint8Array` inputs, verifying valid digests in constant time and returning `false` without throwing on `null`, `undefined`, wrong-length/non-hex input, or digest mismatch.

4. **8-shape Kashier API error normalization and 12-class hierarchy** (R4)
   **Given** representative non-2xx error fixtures covering all 8 Kashier error envelopes (`ErrorEnvelope`, `InputValidationError`, `MessageError`, `AuthorizationError`, `FieldError`, `DuplicateKeyError`, `TokenizationError`, `InstantSettlementError`/`PosError`), non-JSON HTML/text error bodies, unmapped non-2xx statuses, and direct construction of non-API error classes (`KashierSignatureError`, `KashierConfigError`, `KashierNetworkError`, `KashierTimeoutError`)
   **When** the error normalizer classifies each response and non-API errors are constructed
   **Then** every non-2xx response maps to the matching `KashierApiError` subclass (`401`/`403` → `KashierAuthError`, `400`/`422` → `KashierValidationError`, `404` → `KashierNotFoundError`, `409` → `KashierConflictError`, `429` → `KashierRateLimitError` with parsed `retryAfterMs`, `5xx` → `KashierServerError`, unmapped → `KashierApiError`), and `KashierSignatureError` (with `code` and `cause`), `KashierConfigError`, `KashierNetworkError`, and `KashierTimeoutError` (with `isCallerAbort` and `timeoutMs`) all extend `KashierError` with exact class `name` and redacted `toJSON()`
   **And** human messages follow the exact precedence order (`messages.en` → `message` → `error` string/`error.message`/`error.explanation`/`error.cause` → `more_info[0].message` → HTTP status text) with `httpStatus`, `code`, `cause`, `messages`, `moreInfo`, query-free `endpoint`, and `rawBody` populated.

5. **Eager secret redaction on error instances and serialization** (R4)
   **Given** an API error body or header map echoing `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `api-key`, or `Kashier-Hash` (including hyphenated/snake_case variants and literal client secret strings embedded in error text)
   **When** the error is normalized and inspected via `toJSON()`, `JSON.stringify()`, or custom runtime inspect (`Symbol.for('nodejs.util.inspect.custom')`)
   **Then** all sensitive keys and literal credential values are scrubbed to `[REDACTED]` before message and field extraction
   **And** zero `node:*` modules are imported to implement inspection or redaction.

6. **Shared base domain types and `"NA"` sentinel helpers** (R6)
   **Given** strict TypeScript consumers and sibling epics (`E02`–`E06`) importing the root entry's shared types and helpers
   **When** they reference `ChargeCurrency`, `TransactionStatus`, `OrderStatus`, `ReconciliationStatus`, `NotApplicableSentinel`, `RequestOptions`, `isNotApplicableSentinel`, and `normalizeSentinel`
   **Then** `ChargeCurrency` accepts strictly `'EGP' | 'USD' | 'GBP' | 'EUR'`, raw wire values such as `'NA'` remain unmutated in types, `isNotApplicableSentinel('NA')` narrows to `'NA'` (returning `false` for all other values), and `normalizeSentinel` maps `'NA'`, `null`, and `undefined` to `undefined` while returning concrete values unchanged.

7. **Cleaned Web-Standard workspace baseline and cross-runtime offline verification** (R7)
   **Given** the fresh Bun starter repository with leaked `peerDependencies`, starter placeholder entry, and global Bun/JSX TypeScript settings
   **When** strict Web-Standard type-checking (`tsconfig.build.json` restricted to `ES2022` + `DOM` with empty `types` and `exactOptionalPropertyTypes: true`), workspace type-checking, Biome linting, and offline Vitest unit/contract suites run on both **Node 20+** and **Bun**
   **Then** `100%` of offline unit and contract tests pass identically on both Node 20+ and Bun with zero `node:*` imports, zero runtime dependencies, zero `process.env` reads in runtime source, and `.env*` (except `.env.example`) ignored by Git.

## Boundaries

- Must not change: Locked package identity (`kashier-sdk` with ESM `"type": "module"`), existing strict TypeScript compiler checks (`strict`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`), or existing git history.
- Out of scope for this story: Dual-host `HttpClient` request execution, retry/backoff loops, telemetry hook invocation, HTTP `200` response pass-through, `tsdown` dual ESM/CJS bundling, `attw`/`publint`, Miniflare `workerd` smoke tests, and GitHub Actions CI workflow (all delivered in Story 2).
- Out of scope for this story: `scripts/probe-sandbox.ts` and live Kashier sandbox fixtures (Story 3); `kashier-sdk/webhooks` subpath (`E04`); resource endpoint wrappers (`E02`–`E06`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/epic-01-core-client.md, sections Requirements (R1, R3, R4, R6, R7), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-4, AD-5, AD-6, AD-9), Consistency conventions, Stack
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md, sections Codebase grounding, Story seam contracts, Invariants and decisions (AD-11, AD-12, AD-14), Stack
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml, sections public_exports, merchant_credentials, client_config, http_transport (request_options), crypto_primitives, error_hierarchy, shared_types_and_sentinels

## Notes

- High-risk check: Manually audit all exported symbols and error serialization outputs to verify zero raw credentials leak through `Object.keys`, `JSON.stringify`, `util.inspect`, or `KashierConfigError` messages, and confirm `tsconfig.build.json` fails compilation if a `node:*` or `Bun` global reference is introduced.
