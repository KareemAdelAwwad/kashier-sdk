---
title: 'Reference helpers, installment companion helpers, and cross-runtime isolation gates'
type: feature
ticket: 3
created: '2026-12-01'
status: built
baseline_revision: 'c3c0bc20b2b5f77a2dceef836edeaefddee1aad9'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml'
  - 'AGENTS.md'
warnings: []
deferred: []
---

<intent-contract>

## Intent

**Problem:** Applications lack typed SDK access to Kashier's read-only reference catalog, fee calculation, discounts, unwrapped exchange-rate, and 2-step bank installment endpoints (`client.reference`, `R3`), and the compiled package lacks Epic 06 OXC AST subpath-isolation guards (`AD-40`) and Miniflare `workerd` runtime coverage across all three `E06` resources (`R4`, `R5`).

**Approach:** Implement the modular `src/resources/reference/` directory (`types.ts`, `validation.ts`, `helpers.ts`, `index.ts`), attach privately constructed frozen `client.reference` (`10` `GET` routes + `2` `AD-5` helpers) completing the `10`-key `Kashier` client and `59`-value root export surface, extend `scripts/audit-dist.mjs` and `test/unit/audit-dist.test.ts` with all `7` `E06` path regexes and `3` factory names, and add `workerd` runtime smoke coverage for `customers`, `paymentLinks`, and `reference`.

## Boundaries & Constraints

**Always:**
- Zero runtime dependencies, zero `node:*` imports, zero `process.env` reads under `src/` and `dist/`, compiling under `tsconfig.build.json` (`types: []`, `exactOptionalPropertyTypes: true`), never invoking `globalThis.fetch` with a non-global `this`.
- Explicit `| undefined` on all optional public/internal interface properties and `0` exported `any` in `.d.{mts,cts}`.
- `client.reference` constructed privately in `Kashier` from `#http` and `#credentials`, frozen via `Object.freeze`, typed strictly as `ReferenceResource`.
- All `5` `/v2/constants/*` routes and both `/merchant/installments/*` routes execute on `host: 'api'` with `auth: 'none'` (zero `Authorization`, `api-key`, or `Kashier-Hash` headers emitted even if caller passes auth headers in `options.headers`); `/v2/payment-fees/calculate`, `/v2/discounts`, and `/v3/payment/exchange-rate` execute on `host: 'api'` with `auth: 'secretKey'` (raw `Authorization: <secretKey>`, no `Bearer ` prefix). All `10` `GET` routes inherit safe `GET` retries.
- Preserve exact raw Kashier wire keys (`minimunInstallmentAmount`, `banknSystemID`, `"Minimum installment amount"`, `"Merchant Plan ID"`, `"Supported BINs"`) without mutating raw payloads; expose `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` on both `client.reference` and root `kashier-sdk`.
- Keep `src/resources/reference/` modular (`<= ~500` lines per file), strictly acyclic, with zero sibling imports from other `src/resources/*` directories.

**Never:**
- Never export `createReferenceResource`, `createPaymentLinksResource`, `createCustomersResource`, `src/core/validation.ts` primitives, `HttpClient`, or `MerchantCredentials` from `src/index.ts` or `src/webhooks/index.ts`.
- Never import any `E06` resource or `src/core/validation.ts` from `src/webhooks/*`; `kashier-sdk/webhooks` must remain `100%` isolated (`15` exports).
- Never alter Story `6.1`/`6.2` (`src/core/validation.ts`, `client.customers`, `client.paymentLinks`) or `E01`–`E05` behavior, and never make live network calls against `test-api.kashier.io` or resolve `OQ-E06-1`–`OQ-E06-5` (Story `6.4`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| Public constants (`auth: 'none'`) | `listBanks()`, `listCities()`, `listCountries()`, `listIndustries()`, `getPaymentMethodDefinitions()` (even with spoofed `Authorization` in `options.headers`) | `GET /v2/constants/*` on `api` with zero `Authorization`/`api-key`/`Kashier-Hash` headers; safe `GET` retries; honors trailing `RequestOptions` | Non-2xx normalizes into `KashierError` subclasses |
| Authenticated fees, discounts, exchange rate | `calculateFees({ amount, interactionSource, apiVersion? })`, `listDiscounts()`, `getExchangeRate({ from?, to? })` | `GET` on `api` with raw `Authorization: <secretKey>`; `calculateFees` serializes positive `amount` as string; `getExchangeRate` uppercases 3-letter ISO 4217 `from`/`to` and returns unwrapped HTTP `200` `{ success, timestamp, base, date, rates }`; strips runtime `undefined` | Non-positive `amount`, invalid `interactionSource`, invalid ISO 4217 `from`/`to` throws `KashierConfigError` pre-flight; all `8` error envelopes normalize with secrets redacted |
| Installments (`auth: 'none'`, auto `mid`, guards) | `getInstallmentBanks({ amount, mid?, clientType? })`, `getInstallmentPlans({ amount, fiId \| cardBin, currency?, mid?, clientType? })` | `GET /merchant/installments/{banks/plans,plans}` with `auth: 'none'`, auto-injected `mid = credentials.merchantId` when omitted, default `currency: 'EGP'`, raw wire keys preserved verbatim | Non-positive `amount`, non-`'EGP'` currency, missing both `fiId` & `cardBin`, or passing both `fiId` & `cardBin` throws `KashierConfigError` pre-flight |
| `AD-5` installment companion helpers | `getMinimumInstallmentAmount(bank \| planGroup \| null \| undefined)` & `normalizeInstallmentBank(bank)` via root `kashier-sdk` and `client.reference` | Reads `minimunInstallmentAmount` (Step 1) or `'Minimum installment amount'` (Step 2) returning finite `number \| undefined`; `normalizeInstallmentBank` returns `{ minimumInstallmentAmount, bankSystemId, ... }` without mutating input | Nullish / missing / non-finite values return `undefined` without throwing |
| OXC AST `audit:dist` & `workerd` gates | Compiled `dist/index.{mjs,cjs}`, `dist/webhooks.{mjs,cjs}`, negative AST fixtures for all `7` `E06` path regexes & `3` factory names, Miniflare `workerd` exercising `customers`, `paymentLinks`, `reference`, and `./webhooks` | `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`, and `workerd` pass; `Kashier` has `10` keys, root has `59` value exports, `./webhooks` has `15` | Any leaked `E06` route regex or factory identifier in `dist/webhooks.*` fails `auditDist()` |

</intent-contract>

## Code Map

- `src/core/validation.ts` -- Existing Story 1 internal primitives (`requireTrimmedString`, `requirePositiveFiniteNumber`). Reuse verbatim.
- `src/resources/reference/types.ts` -- NEW `FEE_INTERACTION_SOURCES`, constants catalog DTOs, fee/discount/exchange-rate DTOs, raw installment DTOs (`minimunInstallmentAmount`, `banknSystemID`, spaced plan keys), `NormalizedInstallmentBank`, `ReferenceResource`.
- `src/resources/reference/validation.ts` -- NEW pre-flight guards and query serializers for `calculateFees`, `getExchangeRate`, `getInstallmentBanks`, and `getInstallmentPlans` (auto `mid`, `EGP`-only, `fiId` XOR `cardBin`).
- `src/resources/reference/helpers.ts` -- NEW pure sync `AD-5` helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()`.
- `src/resources/reference/index.ts` -- NEW internal `createReferenceResource(http, credentials)` returning `Object.freeze<ReferenceResource>` over `10` `GET` routes (`7` `auth: 'none'`, `3` `auth: 'secretKey'`) + `2` sync helpers, plus barrel re-exports.
- `src/client.ts` -- Attach privately constructed, frozen `readonly reference: ReferenceResource` (`10` public keys total).
- `src/index.ts` -- Export `FEE_INTERACTION_SOURCES`, `getMinimumInstallmentAmount`, `normalizeInstallmentBank` (`59` root runtime exports) and Reference public types; never export `createReferenceResource`.
- `scripts/audit-dist.mjs` -- Add `7` `E06` path regexes to `WEBHOOKS_FORBIDDEN_STRING_MARKERS` and `3` `E06` factory names to `FORBIDDEN_HTTP_IDENTIFIER_REGEX` (`AD-40`).
- `test/unit/audit-dist.test.ts` -- Add negative AST unit tests covering all `7` `E06` path regexes and `3` factory names in `dist/webhooks.*`.
- `test/unit/client.test.ts` -- Update `Object.keys(client)` (`10` keys), `Object.keys(client.reference)`, `inspect(client.reference)`, and root export manifest (`59` exports, asserting `createReferenceResource` is absent).
- `test/unit/reference.test.ts` -- NEW unit & contract tests covering all `10` `GET` routes, `auth: 'none'` vs `secretKey`, `mid` auto-injection, `EGP` + `fiId` XOR `cardBin`, unwrapped exchange-rate, `AD-5` helpers, `GET` retries, all `8` error envelopes, redaction, and `./webhooks` isolation.
- `test/runtime/workerd.test.ts` -- Extend Miniflare `workerd` smoke suite with `/smoke-e06` exercising `client.customers`, `client.paymentLinks`, and `client.reference` (including `auth: 'none'`, unwrapped exchange-rate, and installment helpers) alongside isolated `dist/webhooks.mjs`.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/reference/types.ts` -- Define `FEE_INTERACTION_SOURCES`, all constants/fees/discounts/exchange-rate/installment DTOs preserving raw Kashier wire keys (`minimunInstallmentAmount`, `banknSystemID`, spaced plan keys), `NormalizedInstallmentBank`, param interfaces with explicit `| undefined`, and `ReferenceResource` -- Establishes strict public contract (`AD-38`, `AD-39`, `INV-6`).
- [x] `src/resources/reference/validation.ts` -- Implement pre-flight guards and query serializers for `calculateFees`, `getExchangeRate`, `getInstallmentBanks`, and `getInstallmentPlans` (`mid` auto-injection, positive `amount` string serialization, 3-letter ISO 4217 uppercase, `EGP`-only currency, mutually exclusive `fiId` vs `cardBin`, runtime `undefined` stripping) -- Enforces `R3` pre-flight safety.
- [x] `src/resources/reference/helpers.ts` -- Implement pure synchronous `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` without mutating raw wire objects or throwing on nullish inputs -- Delivers `AD-5` installment ergonomics (`AD-39`).
- [x] `src/resources/reference/index.ts` -- Implement internal `createReferenceResource(http, credentials)` wiring all `10` `api` `GET` routes (`7` `auth: 'none'` + `3` `auth: 'secretKey'`) plus the `2` companion helpers, freezing the facade, and barrel re-exporting public types/values -- Delivers `R3` (`AD-38`, `AD-39`).
- [x] `src/client.ts` & `src/index.ts` -- Attach privately constructed frozen `client.reference` (`10` client keys) and export `FEE_INTERACTION_SOURCES`, `getMinimumInstallmentAmount`, `normalizeInstallmentBank` (`59` root runtime exports) + Reference types without exporting `createReferenceResource` -- Completes `E06` public API (`R4`, `AD-16`).
- [x] `scripts/audit-dist.mjs` & `test/unit/audit-dist.test.ts` -- Add all `7` `E06` path regexes and `3` factory names (`createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`) to OXC AST guards and prove each fails `dist/webhooks.*` via negative AST unit tests -- Mechanically enforces `AD-40` subpath isolation.
- [x] `test/unit/client.test.ts`, `test/unit/reference.test.ts`, `test/runtime/workerd.test.ts` -- Update final `E06` client/root manifest assertions (`10` keys, `59` exports), add full `client.reference` unit/contract coverage, and add Miniflare `workerd` `/smoke-e06` coverage across `customers`, `paymentLinks`, and `reference` -- Verifies `R3`, `R4`, and offline/`workerd`/packaging `R5`.

**Acceptance Criteria:**
- Given an instantiated `Kashier` client calling `client.reference`, when invoking `listBanks`, `listCities`, `listCountries`, `listIndustries`, `getPaymentMethodDefinitions`, `calculateFees`, `listDiscounts`, and `getExchangeRate`, then `Object.isFrozen(client.reference)` is `true`, all `5` `/v2/constants/*` calls emit zero auth headers (`auth: 'none'`), the `3` authenticated calls emit raw `Authorization: <secretKey>`, `getExchangeRate()` returns unwrapped HTTP `200` `{ success, timestamp, base, date, rates }` while normalizing non-2xx errors across all `8` Kashier error envelopes with secrets redacted, all `GET` calls inherit safe retries, and `FEE_INTERACTION_SOURCES` is exported from root `kashier-sdk`.
- Given callers invoking `getInstallmentBanks`, `getInstallmentPlans`, `getMinimumInstallmentAmount`, and `normalizeInstallmentBank`, when valid or invalid queries and raw payloads are processed, then both routes use `auth: 'none'`, auto-inject `mid` when omitted, preserve raw wire keys (`minimunInstallmentAmount`, `banknSystemID`, spaced plan keys), reject non-`'EGP'` currency and missing/simultaneous `fiId` + `cardBin` pre-flight with `KashierConfigError`, and both pure sync helpers work identically from root `kashier-sdk` and `client.reference` without mutating inputs or throwing on nullish values.
- Given compiled root and webhooks bundles alongside `test/unit/client.test.ts` and `test/unit/audit-dist.test.ts`, when running `npm run audit:dist` and the unit suite, then `Kashier` exposes exactly `10` keys, root exports exactly `59` runtime values (zero internal factories or `src/core/validation.ts` primitives), `kashier-sdk/webhooks` retains `15` exports, and all `7` `E06` path regexes and `3` factory names fail negative OXC AST tests on `dist/webhooks.*`.
- Given the built `dist/` package, when running `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm run test:runtime`, and `npm pack --dry-run`, then every gate passes with `0` errors, `0` `node:*` imports, `0` `process.env` reads, `0` exported `any`, green `workerd` `E06` smoke coverage, and a clean tarball shipping only `dist/`, `package.json`, and `README.md`.

## Implementation Notes

- Created modular `src/resources/reference/{types,validation,helpers,index}.ts` (`372`, `186`, `41`, `209` lines; zero sibling imports), wired privately constructed frozen `client.reference` in `src/client.ts` (`10` public keys), and exported `FEE_INTERACTION_SOURCES`, `getMinimumInstallmentAmount`, `normalizeInstallmentBank` + Reference types in `src/index.ts` (`59` root runtime exports).
- Extended `scripts/audit-dist.mjs` with all `7` `E06` path regexes and `3` factory names (`createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`) and added negative AST tests in `test/unit/audit-dist.test.ts`.
- Updated `test/unit/client.test.ts`, added `test/unit/reference.test.ts` (8 suites), and extended `test/runtime/workerd.test.ts` with `/smoke-e06` exercising `customers`, `paymentLinks`, `reference`, and isolated `dist/webhooks.mjs`.
- Verified all gates (`lint`, `typecheck:build`, `typecheck`, `npm test` 272 tests, `bunx --bun vitest run` 272 tests, `build`, `audit:dist`, `verify:pack`, `test:runtime` 8 tests, `npm pack --dry-run` 18 files) — all green.

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 2 findings — high 0, medium 1, low 1, false 0, maybe-false 0
- findings:
  - `medium` `patch` `src/resources/reference/helpers.ts:33-41` (`normalizeInstallmentBank` threw `TypeError` on nullish/non-object input) — Patched with `if (bank == null || typeof bank !== 'object') return { minimumInstallmentAmount: undefined, bankSystemId: undefined };` and added unit tests in `test/unit/reference.test.ts`.
  - `low` `patch` `src/resources/reference/validation.ts:157` (`serializeInstallmentPlansQuery` used `params.currency ?? 'EGP'`, coercing `currency: null` instead of throwing `KashierConfigError`) — Patched to `params.currency === undefined ? 'EGP' : params.currency` and added `currency: null` test in `test/unit/reference.test.ts`.

## Design Notes

- **Positive amount string serialization (`calculateFees`, `getInstallmentBanks`, `getInstallmentPlans`):** Accept `number | string` (positive finite number or positive decimal string `/^(?:\d+(?:\.\d+)?|\.\d+)$/` with numeric value `> 0`) and serialize to a trimmed string query parameter, throwing `KashierConfigError` without echoing raw inputs on zero, negative, non-finite, or non-numeric values.
- **`getInstallmentPlans` discriminated union + runtime guard:** Type `InstallmentPlansParams` as a union of `{ fiId: string; cardBin?: undefined; ... } | { cardBin: string; fiId?: undefined; ... }` AND enforce at runtime in `validation.ts` that providing both or neither throws `KashierConfigError`. Default `currency` to `'EGP'` when omitted and reject any value other than exact `'EGP'` with `KashierConfigError`.
- **`getMinimumInstallmentAmount` & `normalizeInstallmentBank` (`AD-5`):** `getMinimumInstallmentAmount` checks `input == null` -> `undefined`; reads `minimunInstallmentAmount` first, else `'Minimum installment amount'`, returning `val` only if `typeof val === 'number' && Number.isFinite(val)` (else `undefined`). `normalizeInstallmentBank` returns a new object with `minimumInstallmentAmount` and `bankSystemId` mapped from `minimunInstallmentAmount` and `banknSystemID` alongside the other bank properties without mutating `bank`.

## Verification

**Commands:**
- `npm run lint` -- expected: `biome check .` exits `0` with zero diagnostics.
- `npm run typecheck:build && npm run typecheck` -- expected: both exit `0` under strict `exactOptionalPropertyTypes: true` and `types: []`.
- `npm test` -- expected: all unit and contract tests pass on Node 20+.
- `bunx --bun vitest run` -- expected: all unit and contract tests pass on Bun.
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: build, hardened OXC AST `audit:dist`, `attw --pack .`, and `publint` all exit `0`.
- `npm run test:runtime` -- expected: Miniflare `workerd` smoke suite passes including `/smoke-e06`.
- `npm pack --dry-run` -- expected: tarball ships only `dist/`, `package.json`, and `README.md`.

## Auto Run Result

Status: built

### Summary

Implemented the modular, privately constructed, frozen `client.reference` resource (`AD-38`, `AD-39`, `R3`) covering all `10` read-only `GET` routes on `api` (`7` unauthenticated `auth: 'none'` routes across `/v2/constants/*` and `/merchant/installments/*`, plus `3` `auth: 'secretKey'` routes across `/v2/payment-fees/calculate`, `/v2/discounts`, and unwrapped `/v3/payment/exchange-rate`) alongside dual-exported pure sync `AD-5` helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()`. Completed the final `10`-key `Kashier` client and `59`-value root export surface, extended `scripts/audit-dist.mjs` OXC AST guards with all `7` `E06` path regexes and `3` factory names (`AD-40`, `R4`), and added Miniflare `workerd` `/smoke-e06` runtime coverage across `customers`, `paymentLinks`, `reference`, and isolated `dist/webhooks.mjs` (`R5`).

### Files Changed

- `src/resources/reference/types.ts` -- Readonly `FEE_INTERACTION_SOURCES`, constants/fees/discounts/unwrapped exchange-rate/installment DTOs preserving raw wire keys (`minimunInstallmentAmount`, `banknSystemID`, spaced plan keys), `NormalizedInstallmentBank`, and `ReferenceResource`.
- `src/resources/reference/validation.ts` -- Pre-flight `KashierConfigError` guards and query serializers for `calculateFees`, `getExchangeRate`, `getInstallmentBanks`, and `getInstallmentPlans` (`mid` auto-injection, `'EGP'`-only currency, mutually exclusive `fiId` vs `cardBin`).
- `src/resources/reference/helpers.ts` -- Pure synchronous `AD-5` helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` guarding nullish/non-object inputs without mutating raw payloads.
- `src/resources/reference/index.ts` -- Internal `createReferenceResource(http, credentials)` wiring all `10` `api` `GET` routes (`7` `auth: 'none'`, `3` `auth: 'secretKey'`) + `2` sync helpers and barrel re-exports.
- `src/client.ts` -- Privately constructed and attached frozen `readonly reference: ReferenceResource` (`10` public keys).
- `src/index.ts` -- Exported `FEE_INTERACTION_SOURCES`, `getMinimumInstallmentAmount`, `normalizeInstallmentBank` (`59` root runtime exports) and Reference public types without leaking internal factories.
- `scripts/audit-dist.mjs` -- Added all `7` `E06` path regexes and `3` `E06` factory names to OXC AST subpath isolation checks.
- `test/unit/audit-dist.test.ts` -- Added negative AST unit tests proving all `7` `E06` path markers and `3` factory names fail `dist/webhooks.*`.
- `test/unit/client.test.ts` -- Updated final `E06` client (`10` keys), frozen `client.reference` (`12` methods), `inspect` secret check, and root export manifest (`59` exports).
- `test/unit/reference.test.ts` -- Added `8` test suites covering all `10` routes, `auth: 'none'` vs `secretKey`, auto `mid`, `EGP` + `fiId` XOR `cardBin`, unwrapped exchange-rate, `AD-5` helpers (including nullish inputs), `GET` retries/abort, all `8` error envelopes + redaction, and `./webhooks` isolation.
- `test/runtime/workerd.test.ts` -- Added `/smoke-e06` exercising `client.customers`, `client.paymentLinks`, `client.reference`, and isolated `dist/webhooks.mjs` inside Miniflare `workerd`.

### Review Findings Breakdown

- Patches applied: `2` (high `0`, medium `1`, low `1`)
  - `medium` `src/resources/reference/helpers.ts`: guarded `normalizeInstallmentBank` against nullish/non-object inputs.
  - `low` `src/resources/reference/validation.ts`: rejected `currency: null` in `serializeInstallmentPlansQuery` with `KashierConfigError`.
- Deferred: `0`
- Rejected: `0`
- Follow-up review recommended: `false` (patched counts: high `0`, medium `1`, low `1`)

### Verification

- `npm run lint` (`biome check .`, 97 files) -- PASS
- `npm run typecheck:build && npm run typecheck` (`tsconfig.build.json` + `tsconfig.json`) -- PASS
- `npm test` (Node 20+, 25 files, 272 tests) -- PASS
- `bunx --bun vitest run` (Bun, 25 files, 272 tests) -- PASS
- `npm run build && npm run audit:dist` (`tsdown`, 0 node built-ins, 0 `process.env`, 0 exported `any`, 0 runtime deps, webhooks isolated across 4 transitive files) -- PASS
- `npm run verify:pack` (`attw --pack .` + `publint`) -- PASS
- `npm run test:runtime` (Miniflare `workerd`, 8 tests including `/smoke-e06`) -- PASS
- `npm pack --dry-run` (18 files: `dist/` + `package.json` + `README.md`) -- PASS

### Residual Risks

- Live sandbox verification of `OQ-E06-4` (`GET /v3/payment/exchange-rate` auth/unwrapped payload) and `OQ-E06-5` (`/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/merchant/installments/*` live wire shapes) remains scoped to Story `6.4` per `contract.yaml`.
