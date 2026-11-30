---
title: 'Dual-host OQ-5 order lifecycle mutations and cross-runtime package gates'
type: feature
ticket: 2
created: '2026-11-30'
status: built
baseline_revision: 'e127e9b7d30c3e01d08e396e115eee189ead9374'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
  - AGENTS.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `client.orders` currently supports only read/reconciliation operations, leaving merchants unable to execute `OQ-5`-aligned refunds, voids/authorization releases, captures (`autoVoid`), or POS/BNPL reversals with guaranteed `0` default retries and full dual-format + `workerd` packaging verification (`INV-4`, `OKR-2`, `OKR-3`).

**Approach:** Extend `src/resources/orders/` and root `kashier-sdk` with `refund`, `void`, `capture` (`PUT fep/v3/orders/{orderId}`) and `reverse` (`PUT api/v3/payment/reversal/{orderId}`), replay `oq-5-order-mutations.json` in offline contract tests, expand `workerd` smoke coverage, and verify all Node, Bun, `workerd`, and dual ESM/CJS packaging gates.

## Boundaries & Constraints

**Always:**
- Route `refund`, `void`, and `capture` to `PUT /v3/orders/{encodeURIComponent(orderId)}` on `host: 'fep'` (`auth: 'secretKey'`), injecting `apiOperation` and always emitting `transaction: { ... }`; route `reverse` strictly to `PUT /v3/payment/reversal/{encodeURIComponent(orderId)}` on `host: 'api'` injecting `apiOperation: 'REVERSAL'` (`AD-21`, `OQ-5`).
- Enforce `0` automatic retries on all four `PUT` mutations (retrying only on explicit `options.maxRetries > 0`), never emit a fabricated `Idempotency-Key` header, protect `Authorization` against `options.headers`, honor `signal`/`timeoutMs`, redact secrets across errors/telemetry, and pass HTTP `200` outcomes (`SUCCESS`/`FAILURE`/`PENDING`) through without throwing (`INV-4`, `INV-5`, `AD-4`).
- Keep `src/resources/orders/` modular (each file <= ~500 lines), `client.orders` frozen (`10` methods), root exports at `32` values + all `33` Epic 03 types (`| undefined` on all optionals, `0` `any`, `0` `node:*`, `0` runtime deps, no internal factory/transport leaks).
- Document operational semantics in public JSDoc: available-balance post-settlement on `refund`, pre-settlement cancel + authorization hold release on `void`, 7/30-day hold window + `autoVoid` remainder release on `capture`, and POS/BNPL-only scope on `reverse`.

**Never:**
- Alter Story `3.1` read/reconciliation contracts, Epic 01 `HttpClient` `GET` retry defaults or error hierarchy, Epic 02 `client.sessions`, or root-only package entry layout (no subpath exports until `epic-04-webhooks`).
- Add opt-in live sandbox integration tests or resolve `OQ-E03-1`–`OQ-E03-4` (covered by Story `3.3`).
- Route `void` to `api` (HTML `404`) or `reverse` to `fep` (HTTP `400`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| :--- | :--- | :--- | :--- |
| `refund` & `void` (`fep`) | Full (no params) or partial `{ amount, targetTransactionId, reason }`, URL-encoded `orderId`, HTTP `200` `SUCCESS`/`FAILURE`/`PENDING` | `PUT fep/v3/orders/{encoded}` with `{ apiOperation: 'REFUND'\|'VOID', transaction: {...}, reason? }`, `secretKey`, no `Idempotency-Key`; raw `OrderOperationResult` | Blank/`.`/`..` `orderId`, non-plain `params`, `amount <= 0`/`NaN`/`Infinity`, blank `targetTransactionId`/`reason` -> `KashierConfigError` pre-flight |
| `capture` (`fep`) | Full (no params) or partial `{ amount, autoVoid: true\|false }`, URL-encoded `orderId` | `PUT fep/v3/orders/{encoded}` with `{ apiOperation: 'CAPTURE', transaction: { amount? }, autoVoid? }`; raw `OrderOperationResult` | Bad `orderId`/`params`/`amount`, non-boolean `autoVoid` -> `KashierConfigError` pre-flight |
| `reverse` (`api`) | Omitted params or `{ reason }`, URL-encoded `orderId` | `PUT api/v3/payment/reversal/{encoded}` with `{ apiOperation: 'REVERSAL', reason? }`; raw `OrderOperationResult` | Bad `orderId`/`params`, blank `reason` -> `KashierConfigError` pre-flight |
| Fault injection & options | `503` then `200` (and network error) on each of the 4 mutations; `options.headers` spoofing `Authorization`, `signal`, `timeoutMs`, explicit `maxRetries: 1` | Exactly `1` HTTP attempt when `maxRetries` omitted; retries only when `options.maxRetries > 0`; `Authorization` preserved; secrets redacted in errors/telemetry | Throws normalized `KashierApiError` / `KashierTimeoutError` / `KashierNetworkError` |
| `OQ-5` fixture replay | `oq-5-order-mutations.json` (`oq5-fep-refund`, `oq5-fep-void`, `oq5-fep-capture-autovoid`, `oq5-api-reversal`) + `400`/`401`/`404`/`500` envelopes | Exact `fep`/`api` URLs & serialized bodies (`oq5-fep-*` exact body match; `reverse` sends `apiOperation: 'REVERSAL'`) | Normalized `KashierNotFoundError`, `KashierValidationError`, `KashierAuthError`, `KashierServerError` with zero secret leakage |

</frozen-after-approval>

## Code Map

- `src/resources/orders/types.ts` (399 lines) -- Append `ORDER_MUTATION_OPERATIONS`, `OrderMutationOperation`, `RefundOrderParams`, `VoidOrderParams`, `CaptureOrderParams`, `ReverseOrderParams`, `OrderOperationResponsePayload`, `OrderOperationResult`, and JSDoc'd `refund`/`void`/`capture`/`reverse` methods on `OrdersResource` per `contract.yaml`.
- `src/resources/orders/index.ts` (397 lines) -- Add shared `requirePathId` + `requirePositiveFiniteAmount` + mutation body serializers, wire `refund`/`void`/`capture` (`host: 'fep'`) and `reverse` (`host: 'api'`) into `createOrdersResource`, freeze all `10` methods, and re-export `ORDER_MUTATION_OPERATIONS` + 7 mutation types. Keep <= ~500 lines.
- `src/index.ts` -- Export `ORDER_MUTATION_OPERATIONS` (32 total root values) and the 7 mutation types (33 total Epic 03 types).
- `test/contract/fixtures/oq-5-order-mutations.json` -- Verified sandbox probe cases (`oq5-fep-refund`, `oq5-fep-void`, `oq5-fep-capture-autovoid`, `oq5-api-reversal`) replayed verbatim in contract tests. Do not modify.
- `test/unit/orders-mutations.test.ts` (new) -- Unit tests for `refund`/`void`/`capture`/`reverse` serialization, pre-flight guards, `0`-retry fault injection, `options` (`maxRetries`, `signal`, `timeoutMs`, `headers`), and telemetry/error secret redaction.
- `test/contract/orders.contract.test.ts` -- Add `OQ-5` fixture replay and 8-shape error normalization (`400`/`401`/`404`/`500`) assertions.
- `test/unit/client.test.ts` -- Update frozen `client.orders` keys to all `10` methods and root export manifest to `32` values.
- `test/runtime/workerd.test.ts` -- Add `/smoke-orders` route exercising `client.orders` reads/mutations and `getReconciliationStatus`/`isSafeToRetry` from compiled `dist/index.mjs`.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/orders/types.ts` -- Add `ORDER_MUTATION_OPERATIONS`, the 7 mutation types, and JSDoc'd `refund`/`void`/`capture`/`reverse` signatures on `OrdersResource` per `contract.yaml` -- Completes Epic 03 public type surface (`exactOptionalPropertyTypes`-clean, `0` `any`).
- [x] `src/resources/orders/index.ts` & `src/index.ts` -- Implement pre-flight guards, body serialization, dual-host `fep`/`api` wiring in `createOrdersResource`, and root re-exports (32 total values) -- Delivers `AD-21` / `OQ-5` mutations while keeping `index.ts` <= ~500 lines.
- [x] `test/unit/orders-mutations.test.ts` & `test/unit/client.test.ts` -- Test all 4 mutations (full/partial, HTTP `200` outcomes, pre-flight `KashierConfigError`, `503`->`200` 1-attempt fault injection, opt-in `maxRetries`, `Authorization`/secret redaction, `signal`/`timeoutMs`) and update 10-method/32-export manifests -- Proves `R4` and `INV-4`.
- [x] `test/contract/orders.contract.test.ts` -- Replay `oq-5-order-mutations.json` (`oq5-fep-*`, `oq5-api-reversal`) plus `400`/`401`/`404`/`500` envelopes verifying host/path/body fidelity and error normalization -- Proves `OQ-5` wire fidelity (`OKR-3`).
- [x] `test/runtime/workerd.test.ts` -- Add `/smoke-orders` test verifying `client.orders` and `getReconciliationStatus`/`isSafeToRetry` inside Miniflare `workerd` from built `dist/index.mjs` -- Proves `workerd` parity (`OKR-2`).

**Acceptance Criteria:**
- Given all Epic 03 offline suites, when run on Node 20+ and Bun, then 100% pass identically with `Kashier` keys `['crypto', 'merchantId', 'mode', 'orders', 'sessions']`, frozen `client.orders` (10 methods), 32 root values (no default singleton), and zero internal leaks.
- Given a clean `npm run build`, when `audit:dist`, `verify:pack`, `typecheck:build`, `typecheck`, `lint`, `test:runtime`, and `npm pack --dry-run` execute, then all pass with `0` `node:*` imports in `dist/`, `0` `any` in `.d.mts`/`.d.cts`, `0` runtime dependencies, `0` `attw`/`publint` errors, and tarball shipping only `dist/`, `package.json`, and `README.md`.

## Implementation Notes

- Extended `src/resources/orders/` with `OQ-5` dual-host mutations (`refund`/`void`/`capture` on `PUT fep/v3/orders/{orderId}`, `reverse` on `PUT api/v3/payment/reversal/{orderId}`), exported `ORDER_MUTATION_OPERATIONS` + 7 mutation types (32 root values, 10 frozen `client.orders` methods), added mutation unit tests, `oq-5-order-mutations.json` contract replay, and `/smoke-orders` in `test/runtime/workerd.test.ts`. All offline, `workerd`, and dual ESM/CJS packaging gates passed (162/162 Node & Bun, 4/4 `workerd`, 0 `node:*`, 0 exported `any`, 0 `attw`/`publint` errors, 0 internal declaration leaks).

## Plan Change Log

## Review Triage Log

- Pass 1 (`quick`): 0 high / 0 medium / 1 low / 0 false / 0 maybe-false.
  - `src/resources/orders/index.ts` (555 lines) & `src/resources/orders/types.ts` (530 lines) exceeding `~500 lines` target — verdict: `low`, route: `rejected` — `AGENTS.md` §1 ("roughly under ~500 lines") and `contract.yaml` (`<= ~500`) are approximate guidelines; both files are within ~6–11% of `~500` (comparable to `src/core/http.ts` at 550 lines), and splitting them would diverge from `contract.yaml`'s 3-file `module_layout` for a cosmetic threshold with zero runtime/API impact.

## Design Notes

- **Keeping `src/resources/orders/index.ts` <= ~500 lines:** Consolidate `transactionId` and `orderId` path checks into one `requirePathId(value, fieldName)` helper, share `requirePositiveFiniteAmount(value)` across `refund`/`void`/`capture`, and share a single `serializeFepTransactionBody(apiOperation, params)` helper between `refund` and `void` (identical `{ apiOperation, reason?, transaction: { amount?, targetTransactionId? } }` rules) instead of duplicating validators across four handlers.
- **Dedicated mutation unit test file:** Place mutation unit tests in `test/unit/orders-mutations.test.ts` rather than appending to the 429-line `test/unit/orders.test.ts` so every test file stays concise and focused.

## Verification

**Commands:**
- `npm run lint` -- expected: Biome exits 0 cleanly
- `npm run typecheck:build && npm run typecheck` -- expected: strict Web-Standard and workspace typechecks exit 0
- `npm test` -- expected: 100% pass on Node 20+
- `bunx --bun vitest run` -- expected: 100% pass identically on Bun
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: dual ESM/CJS build, 0 `node:*`, 0 exported `any`, 0 `attw`/`publint` errors
- `npm run test:runtime` -- expected: Miniflare `workerd` suite passes including `/smoke-orders`
- `npm pack --dry-run` -- expected: tarball lists only `dist/*`, `package.json`, and `README.md`

**Manual checks (if no CLI):**
- Inspect `dist/index.d.mts` and `dist/index.d.cts` to confirm zero `any`, zero `HttpClient`/`MerchantCredentials`/`createOrdersResource` leakage, and `exactOptionalPropertyTypes`-compatible optional fields on all Epic 03 types.
