---
title: 'CIT/MIT Pay-with-Token charging, MEEZA_NOT_ALLOWED outcome helpers, and cross-runtime package gates'
type: feature
ticket: '2'
created: '2026-12-01'
status: built
baseline_revision: '16024e0ab1275d3ffc44f16882dbeb55b6dfebf7'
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

**Problem:** `client.tokens` currently lacks CIT/MIT Pay-with-Token charging (`POST fep/v3/orders`), pure fail-closed outcome/Meeza classification helpers (`getTokenChargeOutcome`, `isMeezaNotAllowed`), static `audit:dist` subpath-isolation markers for `E05` routes/factories, and Cloudflare Workers (`workerd`) runtime smoke coverage for the complete `E05` surface.

**Approach:** Extend `src/resources/tokens/` with strict discriminated-union CIT/MIT Pay-with-Token types, validation, `pay.ts` (`POST fep/v3/orders`), and `outcomes.ts` (`getTokenChargeOutcome`, `isMeezaNotAllowed`), expose the complete 10-method `client.tokens` and 50-value root export manifest, harden `scripts/audit-dist.mjs` for `E05` subpath isolation, and prove full cross-runtime parity across Node 20+, Bun, Miniflare `workerd`, and dual-format packaging gates.

## Boundaries & Constraints

**Always:** Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/`, pure Web Standards, explicit `| undefined` on all optional public properties (`exactOptionalPropertyTypes: true`), zero `any` in public `.d.{mts,cts}`, every runtime file under ~500 lines, acyclic imports with zero sibling cross-imports across `src/resources/*`, Web Crypto `Kashier-Hash` order signing (`/?payment={merchantId}.{order.reference}.{order.amount}.{order.currency}.{customer.reference}` preserving strict `string` `order.amount`), strictly `0` default retries and zero `Idempotency-Key` headers on `POST fep/v3/orders` (retrying only on explicit `options.maxRetries > 0`), HTTP `200` business declines/3DS outcomes returned without throwing, zero `ccvToken` accepted on inputs, zero CVV/secret echo in errors or telemetry, and 100% `kashier-sdk/webhooks` subpath isolation (`15` exports untouched).

**Never:** Do not modify Story 5.1's CVV/PAN redaction semantics, binary HTTP transport, `E02` recurring session compatibility, or the 7 existing customer/merchant token endpoints; do not modify `E01`–`E04` public surfaces or `src/webhooks/*`. Do not implement Story `5.3` scope (opt-in live Kashier sandbox integration tests or empirical `OQ-E05-1`–`OQ-E05-5` wire probing), Direct API raw-card/Wallet/InstaPay/Kiosk/BNPL rails (`v1.2`), bulk recurring XLSX endpoints, or a fake Subscriptions API.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| CIT `ECOMMERCE` charge | `interactionSource: 'ECOMMERCE'`, 3–4 digit `securityCode`, optional `enable3DS` (defaults `true`), optional `installments: { planId } \| { plandId }` | `POST fep/v3/orders` with `Kashier-Hash` (`order` kind + `.{customer.reference}`), `apiOperation: 'PAY'`, `merchantId`, ISO `timestamp`, `paymentMethod.card.cardToken`, `0` retries, no `Idempotency-Key` | Missing/invalid `securityCode`, `agreement` present, both `planId` & `plandId`, or any `ccvToken` throws `KashierConfigError` pre-flight without echoing `securityCode` |
| MIT `MOTO` charge | `interactionSource: 'MOTO'`, `cardToken`, `order`, `customer`, `enable3DS?: false` | Serializes `enable3DS: false`, omits `securityCode`/`agreement`/`installments`, `0` retries | `securityCode`, `agreement`, `installments`, `enable3DS: true`, or `ccvToken` throws `KashierConfigError` pre-flight |
| MIT Recurring charge (`OQ-4`) | `interactionSource: 'CONTAUTH' \| 'RECURRING'`, `agreement: { id }`, `cardToken`, `order`, `customer` | Serializes `agreement: { id }` and `enable3DS: false`, `0` retries, HTTP `200` declines/3DS returned without throwing | Missing/blank `agreement.id`, `securityCode`, `installments`, `enable3DS: true`, or `ccvToken` throws `KashierConfigError` pre-flight |
| Retry & hash precision | `503`/`429`→`200` fault injection on `charge()`; `"20"` vs `"20.00"` amounts | Default stops after 1 attempt with zero `Idempotency-Key`; explicit `options.maxRetries: 1` retries; `Kashier-Hash` matches independent `node:crypto` oracle | Throws `KashierServerError`/`KashierRateLimitError` on default 1st attempt |
| `isMeezaNotAllowed` & `getTokenChargeOutcome` | HTTP `200` `CAPTURED`/`AUTHORIZED`, 3DS `AUTHENTICATION_INITIATED`/`AUTHENTICATION_IN_PROGRESS`/`redirectUrl`, `FAILED`/`FAILURE`/`REJECTED`, `PENDING`/`INITIATED`, `MEEZA_NOT_ALLOWED` (200 or `KashierApiError`), unknown/malformed inputs | Never throws; classifies fail-closed into `'declined'` (`isMeezaNotAllowed`), `'authentication_required'` (`requires3DS`, `redirectUrl`), `'captured'`, `'pending'`, or `'unknown'` | Never throws even on `null`/primitives/circular objects |
| Dist audit & `workerd` isolation | Compiled `dist/` with `audit:dist`, `attw`, `publint`, `npm pack --dry-run`, and Miniflare `workerd` | Bans `/v3/cards/`, `/v3/orders`, `createTokensResource`, `createSessionsResource`, `createOrdersResource` in `dist/webhooks.*`; `workerd` executes full `E05` smoke suite cleanly | `auditDist()` fails on any leaked marker in transitive `dist/webhooks` chunks |

</intent-contract>

## Code Map

- `src/resources/tokens/pay-types.ts` -- New type-only module holding `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, CIT/MIT `PayWithTokenParams` union, `PayWithTokenResult`, and `TokenChargeAssessment` (keeps `types.ts` well under ~500 lines).
- `src/resources/tokens/types.ts` -- Re-export `pay-types.ts` symbols and extend `TokensResource` with `charge`, `getChargeOutcome`, and `isMeezaNotAllowed` (10 keys total).
- `src/resources/tokens/validation.ts` -- Currently 196 lines; add `serializePayWithTokenRequest()` enforcing strict CIT/MIT invariants, zero `ccvToken`, strict `string` `order.amount`, `connectedAccount` normalization, `reconciliation`, and `timestamp` default.
- `src/resources/tokens/outcomes.ts` -- New pure synchronous module implementing fail-closed `isMeezaNotAllowed()` and `getTokenChargeOutcome()`.
- `src/resources/tokens/pay.ts` -- New internal `createPayWithTokenOp(http, credentials)` wiring `POST fep/v3/orders` with `Kashier-Hash` (`order` kind).
- `src/resources/tokens/index.ts` -- Compose `pay` and `outcomes` into frozen `Object.freeze<TokensResource>` and barrel re-export all Story 5.2 constants, helpers, and types.
- `src/index.ts` -- Export the 5 new runtime values (50 root values total) and all 22 new Story 5.2 types; never export `createPayWithTokenOp` or other internal factories.
- `scripts/audit-dist.mjs` -- Add `/\/v3\/cards\//`, `/\/v3\/orders\b/`, `createTokensResource`, `createSessionsResource`, and `createOrdersResource` to `WEBHOOKS_FORBIDDEN_STRING_MARKERS` and `FORBIDDEN_HTTP_IDENTIFIER_REGEX`.
- `test/unit/client.test.ts` -- Update frozen `client.tokens` manifest (10 keys), 50-value root export manifest, and forbidden factory checks.
- `test/unit/audit-dist.test.ts` -- Add tests proving `E05` route/factory markers fail `auditDist()` when leaked into `dist/webhooks.*`.
- `test/unit/tokens-pay.test.ts` & `test/contract/tokens.contract.test.ts` -- Unit/contract tests for `charge()`, `getTokenChargeOutcome`, `isMeezaNotAllowed`, `OQ-4` fixtures, `node:crypto` hash oracle, and `E04` webhook → MIT `charge()` handoff.
- `test/runtime/workerd.test.ts` -- Add `/smoke-tokens` Miniflare `workerd` smoke test covering `client.tokens` (all customer, merchant, binary export, CIT/MIT charge, outcomes, redaction) and recurring `client.sessions.create()`.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/tokens/pay-types.ts` & `src/resources/tokens/types.ts` -- Define frozen constants (`RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`), strict CIT/MIT `PayWithTokenParams` discriminated union, response/assessment types, and extend `TokensResource` with `charge`, `getChargeOutcome`, and `isMeezaNotAllowed` -- Locks public types with explicit `| undefined` and zero `any` while keeping files under ~500 lines.
- [x] `src/resources/tokens/validation.ts` -- Add `serializePayWithTokenRequest()` rejecting `ccvToken`, enforcing CIT `securityCode` & mutually exclusive `planId`/`plandId`, MIT `MOTO`/`CONTAUTH`/`RECURRING` invariants, strict `string` `order.amount`, `connectedAccount` (`string` or `{ merchantId }`), `reconciliation`, and ISO `timestamp` default -- Fails fast with `KashierConfigError` without echoing CVV or secrets.
- [x] `src/resources/tokens/outcomes.ts` -- Implement pure fail-closed `isMeezaNotAllowed()` and `getTokenChargeOutcome()` matching `contract.yaml` truth matrix -- Enables deterministic 3DS, capture, decline, and Meeza handling without throwing.
- [x] `src/resources/tokens/pay.ts`, `src/resources/tokens/index.ts`, & `src/index.ts` -- Wire `POST fep/v3/orders` (`Kashier-Hash` order auth, `0` default retries), compose all 10 methods into frozen `TokensResource`, and export all 50 root values and 44 `E05` types -- Completes `E05` public SDK surface with zero internal leaks.
- [x] `scripts/audit-dist.mjs` & `test/unit/audit-dist.test.ts` -- Add `/v3/cards/`, `/v3/orders`, `createTokensResource`, `createSessionsResource`, and `createOrdersResource` checks and unit tests -- Mechanically guards `kashier-sdk/webhooks` subpath isolation.
- [x] `test/unit/client.test.ts`, `test/unit/tokens-pay.test.ts`, & `test/contract/tokens.contract.test.ts` -- Update manifests and add comprehensive unit/contract tests for CIT/MIT charging, `503`/`429`→`200` `0`-retry & `maxRetries: 1` fault injection, `node:crypto` hash oracle (`"20"` vs `"20.00"`), outcome helpers, `OQ-4` fixtures, and `E04` webhook → MIT `charge()` handoff -- Proves `R4` on Node 20+ and Bun.
- [x] `test/runtime/workerd.test.ts` -- Add Miniflare `workerd` smoke test exercising `client.tokens` (customer, merchant, binary `Uint8Array` export, CIT/MIT `charge`, outcomes, CVV/PAN redaction) and recurring `client.sessions.create()` alongside isolated `dist/webhooks.mjs` -- Proves `R5` Cloudflare Workers runtime parity.

**Acceptance Criteria:**
- Given CIT (`ECOMMERCE`), MIT `MOTO`, and MIT recurring (`CONTAUTH` | `RECURRING`) calls to `client.tokens.charge()`, when validated and executed against mocked `fetch` (including `503`/`429`→`200` fault injection and `"20"` vs `"20.00"` amounts), then `POST fep/v3/orders` signs exact `Kashier-Hash` matching an independent `node:crypto` oracle, enforces `0` default retries with zero `Idempotency-Key` (retrying only on explicit `options.maxRetries > 0`), rejects `ccvToken` and invalid CIT/MIT inputs pre-flight without echoing CVV, returns HTTP `200` declines/3DS without throwing, and normalizes all 8 non-2xx error envelopes with CVV/secrets redacted.
- Given HTTP `200` `PayWithTokenResult` payloads, `KashierApiError` instances, and malformed inputs, when passed to `client.tokens.getChargeOutcome()`, root `getTokenChargeOutcome()`, `client.tokens.isMeezaNotAllowed()`, or root `isMeezaNotAllowed()`, then neither helper ever throws and every case classifies accurately per the truth matrix.
- Given the completed root `kashier-sdk` and subpath `kashier-sdk/webhooks` exports, when verified on Node 20+ and Bun, then `client.tokens` is frozen with all 10 public keys, root exports exactly 50 runtime values (zero internal factories, zero `any`), and `./webhooks` remains unchanged at 15 values.
- Given the compiled dual ESM/CJS package, when `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm pack --dry-run`, and `npm run test:runtime` run, then every gate exits `0` with `dist/webhooks.*` isolated from `E05` markers and Miniflare `workerd` passing all `E05` smoke checks.

## Implementation Notes

- Implemented by subagent (`5b5ee3ae-7820-4af1-b50b-2c761a995475`) across 14 files (`src/resources/tokens/{pay-types,pay-validation,outcomes,pay,types,validation,index}.ts`, `src/index.ts`, `scripts/audit-dist.mjs`, and 5 test files).
- Kept every runtime file well under ~500 lines (`pay-types.ts` 285 lines, `pay-validation.ts` 359 lines, `outcomes.ts` 326 lines, `pay.ts` 34 lines) with a strictly acyclic import graph and zero sibling cross-imports.
- Verified with `npm run lint` (80 files, 0 issues), `npm run typecheck:build && npm run typecheck`, `npm test` (21/21 files, 230/230 tests on Node 20+), `bunx --bun vitest run` (21/21 files, 230/230 tests on Bun), `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run` (`attw` 8/8 green, `publint` clean, 4 transitive webhook files isolated), and `npm run test:runtime` (7/7 `workerd` tests). All 6 I/O & Edge-Case Matrix rows audited and passing.

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `src/resources/tokens/outcomes.ts:151-175` `extractOutcomeFields` ignored `code` and `rawBody` on plain-object `TokenChargeOutcomeInput` snapshots (e.g. `err.toJSON()`) — Confirmed in `outcomes.ts` and `pay-types.ts`; patched by re-engaging implementer subagent (`5b5ee3ae-7820-4af1-b50b-2c761a995475`) to read `code` and unwrap `rawBody` on plain-object wrappers as fallback, with unit tests in `test/unit/tokens-pay.test.ts`.
  - `[low]` `[patch]` `test/unit/tokens-pay.test.ts:535` 422 error-matrix test used camelCase `moreInfo` instead of Kashier's snake_case `more_info` wire field — Confirmed against `src/core/errors.ts:548`; patched by changing fixture to `more_info` and asserting `err.moreInfo` population and CVV redaction.

## Design Notes

- **Splitting `pay-types.ts` from `types.ts`:** `src/resources/tokens/types.ts` is already 325 lines from Story 5.1. Placing the Pay-with-Token constants and DTOs in `src/resources/tokens/pay-types.ts` (re-exported by `types.ts` and `index.ts`) keeps every file under ~350 lines while preserving the exact public import graph.
- **`isMeezaNotAllowed` exact matching:** Check exact string equality `=== 'MEEZA_NOT_ALLOWED'` (and word-boundary `/\bMEEZA_NOT_ALLOWED\b/` on human-readable `message`/`messages.en`/`messages.ar` strings where Kashier may embed the code) across `KashierApiError` (`code`, `cause`, `message`, `messages`, `rawBody`) and `PayWithTokenResult` (`status`, `transactionResponseCode`, `response.*`, `error`, `messages`), guarding cycles with a `WeakSet` so malformed objects never throw.
- **`audit-dist.mjs` `/v3/orders` marker:** Replace `/\/v3\/orders\//` with `/\/v3\/orders\b/` in `WEBHOOKS_FORBIDDEN_STRING_MARKERS` so both `/v3/orders` (`POST fep/v3/orders`) and `/v3/orders/{id}` are caught cleanly.

## Verification

**Commands:**
- `npm run lint` -- expected: 0 Biome errors or warnings
- `npm run typecheck:build && npm run typecheck` -- expected: 0 TypeScript errors under both `tsconfig.build.json` and `tsconfig.json`
- `npm test` -- expected: 100% pass on Node 20+
- `bunx --bun vitest run` -- expected: 100% pass on Bun
- `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run` -- expected: 0 errors, `attw` 8/8 green, `publint` clean, tarball contains only `dist/`, `package.json`, `README.md`
- `npm run test:runtime` -- expected: 100% pass in Miniflare `workerd` including `E05` smoke checks


## Auto Run Result

Status: built

- **Summary:** Implemented Story 5.2 end to end: added strict discriminated-union CIT (`ECOMMERCE`) and MIT (`MOTO`, `CONTAUTH`, `RECURRING`) Pay-with-Token charging (`POST fep/v3/orders`) with Web Crypto `Kashier-Hash` order signing, `0` default retries, zero `ccvToken`, and HTTP `200` business-decline passthrough; added pure fail-closed `getTokenChargeOutcome` and `isMeezaNotAllowed` helpers and frozen constants on both `client.tokens` (10 keys) and root `kashier-sdk` (50 values, 44 `E05` types); hardened `scripts/audit-dist.mjs` with `E05` subpath-isolation markers; and proved cross-runtime parity on Node 20+, Bun, Miniflare `workerd`, and dual-format packaging gates.
- **Files Changed:**
  - `src/resources/tokens/pay-types.ts` — Defined `RECURRING_INTERACTION_SOURCES`, `TOKEN_CHARGE_ERROR_CODES`, `TOKEN_CHARGE_OUTCOMES`, `CARD_BRANDS`, strict CIT/MIT `PayWithTokenParams` union, and response/assessment DTOs.
  - `src/resources/tokens/types.ts` — Re-exported `pay-types.ts` and extended `TokensResource` with `charge`, `getChargeOutcome`, and `isMeezaNotAllowed`.
  - `src/resources/tokens/pay-validation.ts` — Implemented `serializePayWithTokenRequest()` enforcing zero `ccvToken`, strict `string` `order.amount`, CIT/MIT invariants, `connectedAccount`, `reconciliation`, and ISO `timestamp`.
  - `src/resources/tokens/validation.ts` — Re-exported `serializePayWithTokenRequest` and `SerializedPayWithTokenRequest`.
  - `src/resources/tokens/outcomes.ts` — Implemented pure fail-closed `isMeezaNotAllowed()` and `getTokenChargeOutcome()` covering HTTP `200`, `KashierApiError`, `err.toJSON()` snapshots, and malformed inputs.
  - `src/resources/tokens/pay.ts` — Wired internal `createPayWithTokenOp()` to `POST fep/v3/orders` with `Kashier-Hash` order auth and `0` default retries.
  - `src/resources/tokens/index.ts` — Composed all 10 methods into frozen `TokensResource` and barrel re-exports.
  - `src/index.ts` — Exported 5 new root runtime values (50 total) and 22 new Pay-with-Token/outcome types (44 `E05` types total).
  - `scripts/audit-dist.mjs` — Added `/v3/cards/`, `/v3/orders`, `createTokensResource`, `createSessionsResource`, and `createOrdersResource` subpath-isolation guards.
  - `test/unit/audit-dist.test.ts` — Added unit tests verifying `E05` leak detection in transitive `dist/webhooks.*` chunks.
  - `test/unit/client.test.ts` — Updated frozen `client.tokens` (10 keys), 50-value root export manifest, and forbidden factory checks.
  - `test/unit/tokens-pay.test.ts` — Added comprehensive unit tests for CIT/MIT charging, `node:crypto` hash oracle (`"20"` vs `"20.00"`), `503`/`429`→`200` `0`-retry & `maxRetries: 1` fault injection, CVV/secret redaction across all 8 error classes, and `getTokenChargeOutcome`/`isMeezaNotAllowed` truth matrix.
  - `test/contract/tokens.contract.test.ts` — Added `OQ-4` fixture replay and `E04` `PaymentWebhookData` → MIT `client.tokens.charge()` handoff tests.
  - `test/runtime/workerd.test.ts` — Added `/smoke-tokens` Miniflare `workerd` smoke suite covering full `E05` surface alongside isolated `dist/webhooks.mjs`.
- **Review Findings Breakdown:**
  - Patches applied: `2` (`high`: `0`, `medium`: `1`, `low`: `1`) — Unwrapped plain-object `code`/`rawBody` in `extractOutcomeFields()` (`src/resources/tokens/outcomes.ts`) and fixed 422 `more_info` wire key in `test/unit/tokens-pay.test.ts`.
  - Items deferred: `0`
  - Rejected findings: `0`
- **Follow-up Review Recommendation:** `false` (patched counts: `high: 0`, `medium: 1`, `low: 1`).
- **Verification Performed:**
  - `npm run lint` (`biome check .`) — passed (80 files, 0 errors/warnings)
  - `npm run typecheck:build && npm run typecheck` — passed (0 errors)
  - `npm test` (Node 20+) — passed (21/21 files, 230/230 tests)
  - `bunx --bun vitest run` (Bun) — passed (21/21 files, 230/230 tests)
  - `npm run build && npm run audit:dist && npm run verify:pack && npm pack --dry-run` — passed (0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated across 4 transitive files, `attw` 8/8 green, `publint` clean, 18 tarball files)
  - `npm run test:runtime` (Miniflare `workerd`) — passed (7/7 tests)
- **Residual Risks:** None within Story 5.2 scope. Live sandbox wire confirmation (`OQ-E05-1`–`OQ-E05-5`, including vaulted `OQ-4` token confirmation) is scoped to Story 5.3.
