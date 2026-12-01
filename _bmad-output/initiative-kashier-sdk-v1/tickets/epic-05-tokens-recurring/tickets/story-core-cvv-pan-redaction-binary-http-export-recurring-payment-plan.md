---
title: 'Core CVV/PAN redaction, binary HTTP export, recurring Payment Sessions v3 consent, and dual-host token management'
type: feature
ticket: '1'
created: '2026-12-01'
status: built
baseline_revision: 'f885b236eae340cd2dc6db8e8362268219586a86'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/arch-epic-tokens-recurring.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
  - AGENTS.md
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** The SDK lacks canonical CVV/PAN redaction, Web-Standard binary HTTP response support for token export, typed recurring `SessionAgreement` consent with mandatory `customer.reference` pre-flight validation on `client.sessions.create()`, and a `client.tokens` resource for customer `/v3/cards/*` (`fep`) and merchant-admin `/v3/payment/tokenization/tokens*` (`api`) operations.

**Approach:** Extend `src/core/errors.ts` and `src/core/http.ts` with CVV/PAN redaction, request-scoped `extraSecrets` PAN scrubbing, and `'binary'` `Uint8Array` response handling; extract `src/resources/sessions/validation.ts` to add backward-compatible `SessionAgreement` validation and `customer.reference` enforcement; and implement modular `src/resources/tokens/` attached privately as frozen `client.tokens` covering all 4 customer `fep` operations and all 3 merchant `api` operations.

## Boundaries & Constraints

**Always:** Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/`, pure Web Standards (`fetch`, `crypto.subtle`, `Uint8Array`, `TextDecoder`, `URL`), explicit `| undefined` on all optional public properties (`exactOptionalPropertyTypes: true`), zero `any` in public types, files under ~500 lines, acyclic imports with zero sibling cross-imports across `src/resources/*`, `0` default retries and zero `Idempotency-Key` headers on `POST`/`DELETE` mutations, protected auth headers un-overridable by caller `options.headers`, raw `secretKey` (`Authorization: <secretKey>`, no `Bearer `) on `api`, Web Crypto `Kashier-Hash` (`/?tokenization={merchantId}.{customerReference}`) + mandatory `merchantId` query on `DELETE /v3/cards/tokens/{token}` (`OQ-2`) on `fep`, private frozen `client.tokens` without exporting internal factories, and zero raw PAN/CVV/secret leakage in errors or telemetry.

**Never:** Do not modify existing `E01` hash/retry behavior, `E02` one-time session/redirect behavior, `E03` `client.orders`, or `E04` `src/webhooks/*` (`kashier-sdk/webhooks` must stay 100% isolated). Do not add short 3–4 digit CVVs to literal substring scrubbing. Do not implement Story `5.2` scope (CIT/MIT Pay-with-Token `POST fep/v3/orders` `charge()`, `getTokenChargeOutcome`, `isMeezaNotAllowed`, `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, `scripts/audit-dist.mjs` subpath-marker additions, or Miniflare `workerd` smoke tests) or Story `5.3` scope (opt-in live sandbox integration tests or `OQ-E05-1`–`OQ-E05-5` wire probes), nor prior deferred hardening (`F-11`, `F-08`, `F-06`, `F-07`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| CVV/PAN key redaction | Error body/headers with `securityCode`, `cvv`, `cvc`, `cvv2`, `pan`, `cardNumber` (any case/`-`/`_`) | Every key redacted to `"[REDACTED]"` in `rawBody`, `toJSON()`, and telemetry | No error; secrets never echoed |
| Context-aware `card.number` redaction | Nested `card: { number: "5123450000002346" }` vs masked `"512345******2346"` vs non-card `{ number: "5123450000002346" }` | Unmasked 13–19 digit `card.number` redacted to `"[REDACTED]"`; masked card and non-card `number` preserved | No error |
| Binary HTTP response | `responseType: 'binary'` on `200` bytes, `204` empty, and `4xx`/`5xx` UTF-8 JSON/text | `200` returns `{ data: Uint8Array, contentType, contentDisposition }` without forcing `Accept: application/json`; `204` returns empty `Uint8Array` | Non-2xx decodes UTF-8 bytes into normalized `KashierApiError` subclass |
| Recurring session consent | `client.sessions.create()` with `saveCard`, `retrieveSavedCard: true`, `interactionSource: 'RECURRING'`, or `agreement` (including `Date` `expiryDate` and custom `<TAgreement>` keys) | Serializes defined schedule fields, strips `undefined`, converts `Date` via `toISOString()`, preserves custom keys | Missing/blank `customer.reference` or invalid agreement/field throws `KashierConfigError` pre-flight (0 HTTP calls) |
| Customer `/v3/cards/*` (`fep`) | `listByCustomer`, `get`, `deleteByCustomer`, `create` across concurrent `Kashier` instances | Routes to `fep` with `Kashier-Hash` (`tokenization`), injects `merchantId` (including `DELETE` query), `0` retries & no `Idempotency-Key` on `POST`/`DELETE`, safe `GET` retries on reads, `extraSecrets` scrubs raw PAN on `create()` | Blank or `.`/`..` token or invalid PAN/expiry/CVV throws `KashierConfigError` without echoing PAN/CVV; all 8 API error envelopes normalized |
| Merchant `/v3/payment/tokenization/tokens*` (`api`) | `list({ page, limit, sortType, unknown })`, `export()`, `delete(token)` | Routes to `api` with raw `Authorization: <secretKey>`, `list` forwards only whitelisted `page`/`limit`/`sortType` (`1 \| -1`) preserving `{ message, data, pagination }`, `export` returns `BinaryResponse`, `delete` enforces `0` retries & no `Idempotency-Key` | Invalid `page`/`limit`/`sortType` or blank/`.`/`..` token throws `KashierConfigError` pre-flight; all 8 API error envelopes normalized |

</intent-contract>

## Code Map

- `src/core/errors.ts` -- Canonical `REDACTED_CANONICAL_KEYS` (lines 8–19) and `redactValueInternal()` (lines 92–137); extend with CVV/PAN keys and context-aware nested `card.number` redaction.
- `src/core/types.ts` -- Internal `ResponseType` (line 26) and `RequestSpec` (lines 51–61); add `'binary'`, `BinaryResponse`, and `extraSecrets`.
- `src/core/http.ts` -- `HttpClient.request()` (lines 259–488); merge `spec.extraSecrets` into `requestSecrets` and handle `responseType === 'binary'` via `response.arrayBuffer()` + `TextDecoder('utf-8')`.
- `src/core/auth.ts` -- `buildRequestHeaders()` (lines 92–150); already omits `Accept: application/json` when `responseType !== 'json'` (read-only verification).
- `src/resources/sessions/types.ts` -- `SessionAgreementBase` (lines 135–137), `CreatePaymentSessionParams` (lines 175–180), `PaymentSessionParamsEcho` (line 218), `SessionsResource.create` (line 409); add `SessionAgreement`, `SessionAgreementAmountVariability`, `SessionAgreementFrequency` and update default generic to `SessionAgreement`.
- `src/resources/sessions/index.ts` -- Currently 479 lines; extract validation/serialization into `src/resources/sessions/validation.ts` and re-export new agreement types.
- `src/resources/tokens/` -- New modular directory (`types.ts`, `validation.ts`, `customer.ts`, `merchant.ts`, `index.ts`) implementing Story 5.1's 7 token methods and `CARD_BRANDS`.
- `src/client.ts` -- Attach private frozen `readonly tokens: TokensResource = createTokensResource(this.#http, this.#credentials)`.
- `src/index.ts` -- Export `CARD_BRANDS` (45 root values) and Story 5.1 token + recurring session types; never export `createTokensResource` or sub-factories.
- `src/webhooks/types.ts` -- Read-only `PaymentWebhookData` (`cardToken`, `cardDataToken`, `agreementId`, `customerReference`, `card`, `agreement`) paired in tests.
- `test/unit/client.test.ts` -- Update public instance key manifest (`tokens`), freeze/inspect checks, and 45-export root manifest (`CARD_BRANDS`).
- `test/unit/errors.test.ts`, `test/unit/http.test.ts`, `test/unit/sessions.test.ts`, `test/contract/sessions.contract.test.ts` -- Extend existing suites for core redaction/binary HTTP and recurring session consent.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/errors.ts` -- Add `'securitycode'`, `'cvv'`, `'cvc'`, `'cvv2'`, `'pan'`, `'cardnumber'` to `REDACTED_CANONICAL_KEYS` and redact unmasked 13–19 digit `card.number` inside `redactValueInternal()` -- Enforces single canonical CVV/PAN redaction across errors, telemetry, and fixture scans.
- [x] `src/core/types.ts` & `src/core/http.ts` -- Add `'binary'` to `ResponseType`, `BinaryResponse`, and `RequestSpec.extraSecrets`; implement Web-Standard `Uint8Array` binary response handling (`200`, `204`, UTF-8 non-2xx error decode) and `extraSecrets` merging in `HttpClient.request()` -- Enables binary token export and request-scoped raw PAN scrubbing without Node `Buffer`.
- [x] `src/resources/sessions/types.ts`, `src/resources/sessions/validation.ts`, & `src/resources/sessions/index.ts` -- Add `SessionAgreement` types and default generic; extract validation into `validation.ts` with `saveCard`/`retrieveSavedCard`/`interactionSource`/`agreement` checks and mandatory `customer.reference` pre-flight guard -- Delivers backward-compatible recurring session consent while keeping both files well under ~500 lines.
- [x] `src/resources/tokens/types.ts` & `src/resources/tokens/validation.ts` -- Define Story 5.1 customer/merchant token DTOs, `CARD_BRANDS`, `TokensResource` (7 methods), and pre-flight `KashierConfigError` validators (path traversal, PAN/expiry/CVV without echoing secrets, merchant list whitelist) -- Establishes strict public types and fail-fast input guards.
- [x] `src/resources/tokens/customer.ts`, `src/resources/tokens/merchant.ts`, & `src/resources/tokens/index.ts` -- Implement the 4 `fep` `/v3/cards/*` operations (with `Kashier-Hash`, `merchantId` injection, `extraSecrets` PAN scrubbing, PCI SAQ-D JSDoc warning on `create()`) and 3 `api` `/v3/payment/tokenization/tokens*` operations (with raw `secretKey` and binary `export()`), composed into frozen `Object.freeze<TokensResource>` -- Delivers dual-host token management with strict `0`-retry mutations.
- [x] `src/client.ts` & `src/index.ts` -- Attach private frozen `client.tokens` on `Kashier` and export `CARD_BRANDS` plus all Story 5.1 public types -- Exposes `client.tokens` and recurring session types without leaking internal factories.
- [x] `test/unit/errors.test.ts`, `test/unit/http.test.ts`, `test/unit/sessions.test.ts`, `test/unit/client.test.ts`, `test/unit/tokens.test.ts`, & `test/contract/tokens.contract.test.ts` -- Add comprehensive unit and contract tests covering the I/O matrix, fault-injection `503`/`429`→`200` `0`-retry mutation proofs, all 8 error envelopes, concurrent tenant isolation, and `E04` `PaymentWebhookData` handoff -- Proves every requirement on Node 20+ and Bun.

**Acceptance Criteria:**
- Given API errors or telemetry containing CVV/PAN keys, nested unmasked `card.number`, or request-scoped raw PANs from `client.tokens.create()`, when errors are normalized or serialized via `toJSON()`, then all CVV/PAN values are `"[REDACTED]"` while masked cards (`512345******2346`) and unrelated numeric fields remain intact.
- Given `client.tokens.export()` receiving HTTP `200` binary bytes, `204` empty body, or non-2xx UTF-8 error payloads, when executed, then `200`/`204` return `{ data: Uint8Array, contentType, contentDisposition }` without sending `Accept: application/json`, and non-2xx throws normalized `KashierApiError` subclasses.
- Given `client.sessions.create()` invoked with existing `E02` one-time inputs, minimal `SessionAgreementBase`, extended `SessionAgreement` (including `Date` `expiryDate`), or custom `<TAgreement>`, when validated and serialized, then `E02` callers remain 100% compatible, card-saving/recurring calls without trimmed `customer.reference` throw `KashierConfigError` pre-flight, and `E04` `PaymentWebhookData` pairs with `client.tokens` with zero unsafe casts.
- Given two concurrent `Kashier` instances invoking all 7 `client.tokens` methods (`listByCustomer`, `get`, `deleteByCustomer`, `create`, `list`, `export`, `delete`), when executed with mocked `fetch` including `503`/`429`→`200` fault injection on mutations, then `fep`/`api` routing, `Kashier-Hash` / raw `secretKey` auth, `DELETE` `merchantId` query, query whitelisting, `0`-retry mutations with zero `Idempotency-Key`, safe `GET` retries, and `Object.isFrozen(client.tokens)` all hold.
- Given the completed implementation, when `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, and `bunx --bun vitest run` run, then all checks pass 100% on Node 20+ and Bun with zero `node:*` imports, zero `process.env` reads, zero sibling resource cross-imports, and all files under ~500 lines.

## Implementation Notes

- Implemented by subagent (`e90321ac-dc5e-47c5-98cc-0251ecd36b7b`) across 19 files (`src/core/{errors,types,http}.ts`, `src/resources/sessions/{types,validation,index}.ts`, `src/resources/tokens/{types,validation,customer,merchant,index}.ts`, `src/client.ts`, `src/index.ts`, and 6 unit/contract test files).
- Extracted `src/resources/sessions/validation.ts` (458 lines) from `src/resources/sessions/index.ts` (now 169 lines), keeping every source file cleanly under ~500 lines.
- Verified with `npm run lint` (75 files, 0 issues), `npm run typecheck:build`, `npm run typecheck`, `npm test` (20/20 files, 221/221 tests on Node 20+), and `bunx --bun vitest run` (20/20 files, 221/221 tests on Bun). All 6 I/O & Edge-Case Matrix rows audited and confirmed covered and passing.

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 1 findings — high 0, medium 0, low 1, false 0, maybe-false 0
- findings:
  - `[low]` `[patch]` `test/unit/tokens.test.ts:61` & `test/unit/tokens.test.ts:454` `Math.random` spy not restored (`vitest.config.ts` does not enable `restoreMocks`) — Confirmed in `vitest.config.ts` and `test/unit/tokens.test.ts`; patched by re-engaging implementer subagent (`e90321ac-dc5e-47c5-98cc-0251ecd36b7b`) to import `afterEach` and add `afterEach(() => { vi.restoreAllMocks(); });`, then re-ran full verification suite.

## Design Notes

- **Context-aware `card.number` redaction:** Pass `insideCardObject: boolean` through `redactValueInternal()` (set `true` when key normalizes to `'card'`). When `insideCardObject && normalizeRedactionKey(key) === 'number'` and `typeof entryValue === 'string'`, redact to `'[REDACTED]'` if `!entryValue.includes('*')` and stripping ASCII spaces/hyphens leaves 13–19 ASCII digits (`/^\d{13,19}$/`). This preserves masked strings (`512345******2346`) and non-card `number` fields without false positives.
- **PAN validation & `extraSecrets`:** Normalize `card.number` by stripping ASCII spaces/hyphens before validating `/^\d{13,19}$/` (and also pass both raw trimmed input and normalized digits if they differ in `extraSecrets` so neither form can leak in error messages). Never add 3–4 digit `securityCode` to `extraSecrets`.
- **Standalone Story 5.1 `TokensResource` surface:** Export only Story 5.1's 7 methods (`listByCustomer`, `get`, `deleteByCustomer`, `create`, `list`, `export`, `delete`) and `CARD_BRANDS` (45 root exports total). Story 5.2 extends `src/resources/tokens/` with `pay.ts` (`charge`) and `outcomes.ts` (`getTokenChargeOutcome`, `isMeezaNotAllowed`) cleanly without modifying existing files' public contracts.

## Verification

**Commands:**
- `npm run lint` -- expected: 0 Biome errors or warnings
- `npm run typecheck:build && npm run typecheck` -- expected: 0 TypeScript errors under both `tsconfig.build.json` (`"types": []`) and `tsconfig.json`
- `npm test` -- expected: 100% pass on Node 20+ (including all existing `E01`–`E04` tests and new `E05` tests)
- `bunx --bun vitest run` -- expected: 100% pass on Bun matching Node 20+


## Auto Run Result

Status: built

- **Summary:** Implemented Story 5.1 end to end: extended canonical CVV/PAN and context-aware `card.number` redaction in `src/core/errors.ts`, added Web-Standard `Uint8Array` binary HTTP response handling and request-scoped `extraSecrets` PAN scrubbing in `src/core/{types,http}.ts`, extracted `src/resources/sessions/validation.ts` with backward-compatible `SessionAgreement` validation and mandatory `customer.reference` pre-flight enforcement, implemented modular dual-host `src/resources/tokens/` attached privately as frozen `client.tokens` covering all 4 customer `/v3/cards/*` (`fep`) and 3 merchant `/v3/payment/tokenization/tokens*` (`api`) operations, and verified full unit/contract/packaging/runtime parity on Node 20+, Bun, and `workerd`.
- **Files Changed:**
  - `src/core/errors.ts` — Added CVV/PAN canonical redaction keys and context-aware unmasked `card.number` redaction.
  - `src/core/types.ts` — Added `'binary'` to `ResponseType`, `BinaryResponse`, and `RequestSpec.extraSecrets`.
  - `src/core/http.ts` — Merged `extraSecrets` into request scrubbing and implemented Web-Standard binary `Uint8Array` response handling (`200`, `204`, non-2xx UTF-8 error decode).
  - `src/resources/sessions/types.ts` — Added `SessionAgreement`, `SessionAgreementAmountVariability`, `SessionAgreementFrequency`, and updated default generic parameters.
  - `src/resources/sessions/validation.ts` — Extracted session validation/serialization with recurring `SessionAgreement` checks and mandatory `customer.reference` guard.
  - `src/resources/sessions/index.ts` — Wired extracted validation helpers and re-exported new agreement types (reduced to 169 lines).
  - `src/resources/tokens/types.ts` — Defined `CARD_BRANDS`, customer/merchant token DTOs, and Story 5.1 `TokensResource` (7 methods).
  - `src/resources/tokens/validation.ts` — Added pre-flight `KashierConfigError` guards for path segments, customer references, PCI card tokenization, and merchant list query whitelisting.
  - `src/resources/tokens/customer.ts` — Wired the 4 `fep` `/v3/cards/*` operations with `Kashier-Hash` tokenization auth, mandatory `DELETE` `merchantId`, `0` mutation retries, and PAN `extraSecrets`.
  - `src/resources/tokens/merchant.ts` — Wired the 3 `api` `/v3/payment/tokenization/tokens*` operations with raw `secretKey` auth, binary `export()`, and `0`-retry `delete()`.
  - `src/resources/tokens/index.ts` — Composed frozen `Object.freeze<TokensResource>` and barrel re-exports.
  - `src/client.ts` — Attached private frozen `readonly tokens: TokensResource` on `Kashier`.
  - `src/index.ts` — Exported `CARD_BRANDS` (45 root values) and Story 5.1 public token & recurring session types.
  - `test/unit/errors.test.ts` — Added CVV/PAN key and context-aware `card.number` redaction unit tests.
  - `test/unit/http.test.ts` — Added binary HTTP (`200`, `204`, non-2xx UTF-8) and `extraSecrets` unit tests.
  - `test/unit/sessions.test.ts` — Added recurring `SessionAgreement` serialization and `customer.reference` pre-flight guard tests.
  - `test/unit/client.test.ts` — Updated instance key manifest (`tokens`), freeze/inspect checks, and 45-export root manifest.
  - `test/unit/tokens.test.ts` — Added unit tests for all 7 `client.tokens` methods, `503`/`429`→`200` `0`-retry fault injection, all 8 error envelopes, and concurrent tenant isolation.
  - `test/contract/tokens.contract.test.ts` — Added `OQ-2` fixture replay and `E04` `PaymentWebhookData` handoff contract tests.
- **Review Findings Breakdown:**
  - Patches applied: `1` (`low`: `1`, `medium`: `0`, `high`: `0`) — Added `afterEach(() => { vi.restoreAllMocks(); });` in `test/unit/tokens.test.ts` to restore `Math.random` spies.
  - Items deferred: `0`
  - Rejected findings: `0`
- **Follow-up Review Recommendation:** `false` (patched counts: `high: 0`, `medium: 0`, `low: 1`).
- **Verification Performed:**
  - `npm run lint` (`biome check .`) — passed (75 files, 0 errors/warnings)
  - `npm run typecheck:build && npm run typecheck` — passed (0 errors)
  - `npm test` (Node 20+) — passed (20/20 files, 221/221 tests)
  - `bunx --bun vitest run` (Bun) — passed (20/20 files, 221/221 tests)
  - `npm run build && npm run audit:dist && npm run verify:pack` — passed (0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated across 4 transitive files, `attw` & `publint` clean)
  - `npm run test:runtime` (Miniflare `workerd`) — passed (6/6 tests)
  - `npm pack --dry-run` — passed (18 files: `dist/`, `package.json`, `README.md`)
- **Residual Risks:** None within Story 5.1 scope. Live wire observations (`OQ-E05-1`–`OQ-E05-3`, `OQ-E05-5`) are intentionally deferred to Story 5.3's opt-in sandbox suite, and CIT/MIT Pay-with-Token `charge()` + `MEEZA_NOT_ALLOWED` helpers + `audit:dist`/`workerd` E05 additions are scoped to Story 5.2.
