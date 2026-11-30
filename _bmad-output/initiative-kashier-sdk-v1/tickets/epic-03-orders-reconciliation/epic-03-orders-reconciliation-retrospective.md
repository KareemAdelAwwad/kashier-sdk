---
epic: epic-03-orders-reconciliation
date: 2026-11-30
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective — Epic 3: Orders & Reconciliation

## Epic summary

- **Epic:** [Orders, Reconciliation & Lifecycle Operations](./epic-03-orders-reconciliation.md) (`epic-03-orders-reconciliation`, `risk: high`)
- **Going-in concerns weighted by user:**
  1. **Modular file boundaries (`AGENTS.md` §1):** Check file sizes and concern separation under `src/resources/orders/` (Story `3.2`'s `quick` lens flagged a soft `~500`-line note).
  2. **Financial & reconciliation safety (`INV-4`, `OQ-5`):** Verify strict `0` default retries and zero fabricated `Idempotency-Key` across `refund`/`void`/`capture`/`reverse`, exact `fep`/`api` routing (`VOID` → `fep`, `REVERSAL` → `api`), and fail-closed `getReconciliationStatus`/`isSafeToRetry` edge cases (`reconcilation: "OK"` declines vs. `UNKNOWN`/`INITIATED` and 3DS pre-steps).
  3. **Fixture hygiene & contract sync (`OQ-E03-1`–`OQ-E03-4`):** Confirm zero PII (`storeName`, `store`), real HMAC hashes/signatures, or credential leaks in Story `3.3`'s fixtures, and verify that live sandbox wire findings from `3.3` are fully reconciled with `contract.yaml` and `arch-epic-orders-reconciliation.md` (no drift).
- **Tickets (in build order):**
  1. `3.1` — [Order lookup, transaction reads and export, and fail-closed reconciliation helpers](./tickets/story-order-lookup-transaction-reads-and-export-and-fail-closed-re.md) ([plan](./tickets/story-order-lookup-transaction-reads-and-export-and-fail-closed-re-plan.md)): `status: built`, `state: review` — range `5523b25eaaeb8e25e7f096b81dd6e1e2ca7f2726..e127e9b7d30c3e01d08e396e115eee189ead9374` (`1` non-merge commit, `0` merges).
  2. `3.2` — [Dual-host OQ-5 order lifecycle mutations and cross-runtime package gates](./tickets/story-dual-host-oq-5-order-lifecycle-mutations-and-cross-runtime-p.md) ([plan](./tickets/story-dual-host-oq-5-order-lifecycle-mutations-and-cross-runtime-p-plan.md)): `status: built`, `state: review` — range `e127e9b7d30c3e01d08e396e115eee189ead9374..b62719dec29cd8537a1485046f210c5117e6ed24` (`1` non-merge commit, `0` merges).
  3. `3.3` — [Opt-in sandbox orders integration suite and OQ-E03-1 through OQ-E03-4 wire verification](./tickets/story-opt-in-sandbox-orders-integration-suite-and-oq-e03-1-through.md) ([plan](./tickets/story-opt-in-sandbox-orders-integration-suite-and-oq-e03-1-through-plan.md)): `status: built`, `state: review` — range `b62719dec29cd8537a1485046f210c5117e6ed24..26dc050cc45051a25b46a637ff73b31370bb6fbe` (`1` non-merge commit, `0` merges; end revision inferred as `HEAD`).
- **Pending tickets:** None (`pending_tickets: []`). All `3` tickets are at `status: built` (finished by the build, awaiting epic closure by Sofia / `bmad-agent-po`).
- **Whole-epic commit range:** `5523b25eaaeb8e25e7f096b81dd6e1e2ca7f2726..26dc050cc45051a25b46a637ff73b31370bb6fbe` (`3` non-merge commits, `0` merges, `0` binary revisions).
- **Evidence inventory:**
  - **Available & read:** [epic-03-orders-reconciliation.md](./epic-03-orders-reconciliation.md), [arch-epic-orders-reconciliation.md](./arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md), [contract.yaml](./arch-epic-orders-reconciliation/contract.yaml), [adr-orders-live-wire-contracts.md](../../../../docs/decisions/adr-orders-live-wire-contracts.md), [epic-02-payment-sessions-retrospective.md](../epic-02-payment-sessions/epic-02-payment-sessions-retrospective.md), all `3` story files & all `3` built plans (including `Review Triage Log`, `Design Notes`, and `Implementation Notes`), `git_evidence.py` JSON across all `3` ranges and the whole epic, `src/resources/orders/{types,reconciliation,index}.ts`, `test/contract/fixtures/oq-e03-orders-wire-contracts.json`, `test/integration/orders.sandbox.test.ts`, and `test/contract/orders.contract.test.ts`.
  - **Missing / narrowed:**
    - *External session logs:* None outside the plans' `Review Triage Log`, `Design Notes`, and `Implementation Notes`; process lessons derive from plan logs and diff evidence only.
    - *Architecture delta tool:* No `dependency-cruiser` or `madge` installed; module import graph derived deterministically via static import scan across `src/**/*.ts`.

## Findings

### Aggregate Views

#### Architecture delta
- **Clean runtime layering & financial mutation routing (Checked & clean):** Static import scan across `src/**/*.ts` confirms a strict acyclic graph (`src/index.ts` → `src/client.ts` → `src/resources/orders/index.ts` → `{reconciliation.ts, types.ts}` → `src/core/{errors,http,types}` + `src/types/common.ts`), zero cross-imports with `src/resources/sessions/`, zero `node:*` imports in `src/` or `dist/`, zero `process.env` reads in `src/`, and zero leakage of `createOrdersResource`, `HttpClient`, or `MerchantCredentials` into `dist/index.d.{mts,cts}`. All 4 `PUT` mutations enforce `0` default retries (`INV-4`), never emit a fabricated `Idempotency-Key`, and route per `OQ-5` (`refund`/`void`/`capture` → `PUT fep/v3/orders/{orderId}`; `reverse` → `PUT api/v3/payment/reversal/{orderId}`).
- **Fixture hygiene (Checked & clean):** Manual inspection of [oq-e03-orders-wire-contracts.json](../../../../test/contract/fixtures/oq-e03-orders-wire-contracts.json) and `test/contract/sandbox-fixtures.test.ts` (`13/13` passing) confirm `merchantId: "MID-TEST-REDACTED"`, `storeName: "[REDACTED]"`, zero `store` key, anonymized email (`sample-customer@example.com`) and cardholder (`Sample Cardholder`), zero `ksk_*` keys, zero UUIDs, and zero real HMAC hashes/signatures.

#### God-class / size growth & duplication map
- **F-04 — `src/resources/orders/index.ts` (555 lines) & `types.ts` (530 lines) exceed the `~500`-line modular target, and `index.ts` duplicates `sessions/index.ts` validators**
  - *Sources:* `git_evidence.py` whole-epic ranking (`5523b25..26dc050`: `src/resources/orders/index.ts` `+562/-7`, net `555` lines; `src/resources/orders/types.ts` `+530/-0`, net `530` lines), [src/resources/orders/index.ts:69-381](../../../../src/resources/orders/index.ts) vs [src/resources/sessions/index.ts](../../../../src/resources/sessions/index.ts).
  - *Evidence:* `src/resources/orders/index.ts` combines `312` lines of pure pre-flight validation and query/body serialization (`L69-381`, duplicating `ISO_8601_DATE_PATTERN`, `serializeIsoDate`, `requireTrimmedString`, `requirePositiveInteger`, and `requirePathId` from `sessions/index.ts`) with `173` lines of HTTP wiring (`L388-555`). Not an entangled god-class today (~11% over `~500`), while `types.ts` (`530` lines) is pure type declarations and JSDoc for `33` exported types.
  - *Disposition:* **Defer** (extract `src/resources/orders/validation.ts` if desired to keep `index.ts` at ~240 lines, and centralize shared ISO-date/string/int validators into `src/core/validation.ts` before `E05`/`E06`; accept `types.ts` at `530` lines of pure DTO declarations as-is). *Upstream lesson:* Separate pure validation/serialization from HTTP resource wiring once a resource exceeds ~400 lines, and share core validators rather than copying per resource.

#### Spec-to-implementation reconciliation
- **F-01 — Cross-story boundary bug: live 3DS pre-step `3dsecure_process_acs_result` (Story `3.3`) is missing from `NON_PAYMENT_PRESTEP_OPERATIONS` in Story `3.1`'s `reconciliation.ts`** *(Converged: `edge-case-hunter`, `verification-gap`, `adversarial`, Behavior Check)*
  - *Sources:* [src/resources/orders/reconciliation.ts:5-8](../../../../src/resources/orders/reconciliation.ts), [oq-e03-orders-wire-contracts.json:101-108](../../../../test/contract/fixtures/oq-e03-orders-wire-contracts.json), [adr-orders-live-wire-contracts.md:3](../../../../docs/decisions/adr-orders-live-wire-contracts.md), [test/contract/orders.contract.test.ts:552-557](../../../../test/contract/orders.contract.test.ts).
  - *Evidence:* Story `3.3` empirically observed `operation: "3dsecure_process_acs_result"` (`status: "SUCCESS"`, `reconcilation: "NA"`) on live 3DS card orders and documented it in `adr-orders-live-wire-contracts.md:3`, yet `reconciliation.ts:5-8` only excludes `3dsecure_verify` and `authenticate_payer`. Exercising `dist/index.mjs` confirmed that a declined 3DS order (`status: 'FAILED'`, `pay` row `{ status: 'FAILURE', reconcilation: 'OK' }`) containing `3dsecure_process_acs_result` (`status: 'SUCCESS', reconcilation: 'NA'`) is misclassified as `outcome: 'ambiguous'`, `safeToRetry: false`, `reconcilation: 'NA'`; and `oq-e03-1-search-paginated`'s `CAPTURED` order resolves `reconcilation` to `'NA'` instead of the `pay` row's `'Pending'` (unobserved because `orders.contract.test.ts:552-557` omitted `reconcilation` from `toMatchObject`).
  - *Disposition:* **Fix now** (add `'3dsecure_process_acs_result'` to `NON_PAYMENT_PRESTEP_OPERATIONS`, update `contract.yaml` & `arch-epic-orders-reconciliation.md`, assert `reconcilation: 'Pending'` in `orders.contract.test.ts`, and add a `FAILED` + `3dsecure_process_acs_result` test in `orders-reconciliation.test.ts`). *Upstream lesson:* When a sandbox story discovers new live enum/operation values, re-run pure domain helpers against the new fixture asserting every output field.
- **F-03 — Contract, technical design, DTO, and ADR drift after Story `3.3`** *(Converged: `adversarial`, Aggregate Views)*
  - *Sources:* [contract.yaml:15-17,327,552-571,637-653](./arch-epic-orders-reconciliation/contract.yaml), [arch-epic-orders-reconciliation.md:222-229](./arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md), [src/resources/orders/types.ts:319-338](../../../../src/resources/orders/types.ts), [adr-orders-live-wire-contracts.md:1-3](../../../../docs/decisions/adr-orders-live-wire-contracts.md), [AGENTS.md:30-35](../../../../AGENTS.md).
  - *Evidence:* (1) `contract.yaml` and `arch-epic-orders-reconciliation.md` still list `OQ-E03-1`–`OQ-E03-4` as unprobed open questions, omit `oq-e03-orders-wire-contracts.json` and `adr-orders-live-wire-contracts.md`, and omit `3dsecure_process_acs_result`; (2) `TransactionDetails` (`types.ts:319-338`, `contract.yaml:552-571`) omits `amount?: number | string | undefined`, even though live fixture `oq-e03-2-get-transaction-live` (`oq-e03-orders-wire-contracts.json:261`) returns `"amount": 700` directly on `body`; (3) `adr-orders-live-wire-contracts.md:3` packs all 4 decisions into one ~2.5KB line, implies `oq-e03-orders-wire-contracts.json` records `fep` mutation runs despite `hosts: ["api"]` (those live in `oq-5-order-mutations.json` + `orders.sandbox.test.ts`), and is not yet listed in `AGENTS.md` §5.
  - *Disposition:* **Fix now** (add `amount?: number | string | undefined` to `TransactionDetails`, reconcile `contract.yaml` and `arch-epic-orders-reconciliation.md` marking `OQ-E03-1`–`OQ-E03-4` settled, fix `adr-orders-live-wire-contracts.md` formatting/attribution, and register it in `AGENTS.md` §5). *Upstream lesson:* Every sandbox story resolving `OQ-*` questions must include syncing `contract.yaml`, `arch-epic-*.md`, and `AGENTS.md` §5 in its task list.

### Diff-Scope Review Lenses (`adversarial`, `edge-case-hunter`, `verification-gap`)

- **F-02 — Four fail-closed gaps in `getReconciliationStatus()` (`INV-4` / `AD-22`)** *(Converged: `edge-case-hunter`, `adversarial`)*
  - *Sources:* [src/resources/orders/reconciliation.ts:10,87-104,106-135,152-228,257-273](../../../../src/resources/orders/reconciliation.ts).
  - *Evidence:*
    1. `L258` (`if (tx.status !== undefined)`) skips financial transactions with missing `status` on a `FAILED` order, allowing an incomplete `{ operation: 'pay' }` entry to return `safeToRetry: true` (fails open).
    2. `L126-127` short-circuits `effectiveReconcilation = topReconcilation` when `topReconcilation === 'OK'` even if a child financial transaction has `reconcilation: 'Pending'` (observed live in Story `3.3`), `'NA'`, or `undefined`, allowing a `FAILED` order with an unreconciled child `pay` attempt to return `safeToRetry: true`.
    3. `L152-228` ignores `hasInvalidTransactions` on `CAPTURED`/`AUTHORIZED`/`SUCCESS`/`terminal_other` orders (only checked at `L231` for `FAILED_STATUSES`), so corrupted non-array/non-object `transactions` still return `confirmed_paid` or `terminal_other`.
    4. `L10` checks `MISMATCH_RECONCILIATIONS` (`'Failed'`, `'Not_Exists'`) case-sensitively, so `'FAILED'` or `'NOT_EXISTS'` casing variants bypass `hasMismatch`.
  - *Disposition:* **Fix now** (tighten all 4 fail-closed branches in `reconciliation.ts` and cover each with unit tests in `orders-reconciliation.test.ts`).
- **F-05 — Five targeted verification gaps across unit, integration, and `workerd` suites** *(Converged: `verification-gap`, `adversarial`)*
  - *Sources:* [test/unit/orders.test.ts:15-40,210-250,319-347](../../../../test/unit/orders.test.ts), [test/unit/orders-reconciliation.test.ts:300-313](../../../../test/unit/orders-reconciliation.test.ts), [test/integration/orders.sandbox.test.ts:201-205,267-271](../../../../test/integration/orders.sandbox.test.ts), [test/runtime/workerd.test.ts:385-472](../../../../test/runtime/workerd.test.ts).
  - *Evidence:*
    1. `test/unit/orders.test.ts:319-347` only echoes a `ksk_test_*` `secretKey` in the malformed-200 `getTransaction()` test, which `KSK_KEY_PATTERN` scrubs even if `secrets` (`paymentApiKey`, `transferApiKey`) were omitted from `redactObject(response, secrets)`.
    2. `test/unit/orders-reconciliation.test.ts:300-313` never tests `!Array.isArray(input.transactions)` (`reconciliation.ts:90-91`).
    3. `test/unit/orders.test.ts:210-250` never tests valid string `amountFrom`/`amountTo` values (`index.ts:185-187`).
    4. `test/integration/orders.sandbox.test.ts:201-205` silently accepts HTTP `403` on `exportTransactions()` even though `OQ-E03-3` confirmed HTTP `200` in test mode; and `L267-271` labels a single-attempt `404` as `0`-retry enforcement without asserting absence of `Idempotency-Key` / `Bearer ` in `guardedFetch`.
    5. `test/runtime/workerd.test.ts:385-472` omits `listTransactions()`, `getTransaction()` (unwrapping), and `exportTransactions()` from `/smoke-orders`.
  - *Disposition:* **Fix now** (close all 5 test gaps in the Epic 03 remediation pass).
- **F-06 — Defensive pre-flight & response-envelope edge-case hardening in `src/resources/orders/index.ts`** *(Converged: `edge-case-hunter`, `adversarial`)*
  - *Sources:* [src/resources/orders/index.ts:158-191,270-275,397-427](../../../../src/resources/orders/index.ts).
  - *Evidence:* (1) `validateDateRange` (`L167-176`) compares `Date.parse(startDate)` vs `Date.parse(endDate)` directly, mixing UTC midnight for date-only strings with local timezone for timezone-naive datetimes (spurious `KashierConfigError` on positive-offset hosts like Egypt `UTC+2`); (2) `serializeAmountFilter` (`L178-191`) accepts non-numeric or negative strings (`"-50"`, `"abc"`) and does not check `amountFrom <= amountTo`; (3) `search()` and `listTransactions()` (`L397-427`) cast `http.request<...>()` without plain-object/array HTTP `200` guards.
  - *Disposition:* **Defer** (batch UTC date-range normalization + numeric string amount validation into Epic 03 polish if approved, and keep malformed-200 list guards aligned with Epic 02's deferred `F-08` hardening in `E04`).

## Behavior verification

Exercised compiled dual ESM/CJS artifacts, Miniflare `workerd`, and live Kashier sandbox directly (beyond unit tests):
- **Offline Vitest suites (Node 24.15.0 & Bun 1.4.5):** `14/14` test files, `165/165` tests passed identically on both runtimes; `biome check .` (`50` files), `typecheck:build`, and `typecheck` exited `0` — **PASS**.
- **Compiled Node 24 ESM (`dist/index.mjs`), Node 24 CJS (`dist/index.cjs`), and Bun 1.4.5 ESM (`dist/index.mjs`):** Confirmed `32` root exports, `Kashier` keys `['crypto', 'merchantId', 'mode', 'orders', 'sessions']`, frozen `client.orders` (`10` methods), exact `fep` (`VOID`) and `api` (`REVERSAL`) routing, and `0` declaration leaks (`createOrdersResource`/`HttpClient`/`MerchantCredentials`) in `dist/index.d.{mts,cts}` — **PASS** *(empirically reproduced `F-01`: declined 3DS order with `3dsecure_process_acs_result` returned `outcome: 'ambiguous'`, `safeToRetry: false`)*.
- **Cloudflare Workers (`workerd` via Miniflare, `npm run test:runtime`):** `4/4` smoke tests passed against compiled `dist/index.mjs` including `/smoke-orders` — **PASS**.
- **Live Kashier Sandbox (`npm run test:integration` against `test-api.kashier.io` & `test-fep.kashier.io`):** `3/3` files, `9/9` tests passed (`sandbox.test.ts` `2/2`, `sessions.sandbox.test.ts` `3/3`, `orders.sandbox.test.ts` `4/4`) — **PASS**.
- **Dual-Format Packaging & Tarball (`build`, `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`):** `0` errors across all `4` `attw` targets, `publint` `All good!`, `0` `node:*` imports, `0` exported `any`, `0` runtime deps, `8`-file tarball (`README.md`, `package.json`, and `6` `dist/*` files only) — **PASS**.
- **Credential-absent skip check:** Local workspace has `.env` present; invoking Vitest from an empty temp `cwd` without `node_modules` failed ESM loader resolution (Vitest 5 resolves `vitest` from `cwd`), so offline credential-absent skip was verified by code inspection of `loadSandboxEnv()` (`test/integration/_env.ts:16-39`) and `describe.skipIf(!hasSandboxCredentials)` (`orders.sandbox.test.ts:24`) plus Story `3.3`'s recorded run (`4/4` skipped).

## Previous-retro follow-through

Checked every action item from [epic-02-payment-sessions-retrospective.md](../epic-02-payment-sessions/epic-02-payment-sessions-retrospective.md#action-items):

- **AI-1** *(Owner: Dev / `bmad-build` — Relax `PaymentSessionDetails.method`/`paymentChannel` to optional, trim `paymentApiKey` in standalone `parseRedirectParams`, add unsigned JSDoc on `VerifiedRedirectParams.mode`, add index signatures on `PaymentSession` / list items)*: **Landed** — commit `c9f5c39` (`src/resources/sessions/types.ts`, `src/resources/sessions/redirect.ts`).
- **AI-2** *(Owner: Dev / `bmad-build` — Close 6 verification gaps in sessions/redirect/sandbox tests)*: **Landed** — commit `c9f5c39` (`test/unit/sessions.test.ts`, `test/unit/redirect-signature.test.ts`, `test/integration/sessions.sandbox.test.ts`).
- **AI-3** *(Owner: Architect / PO — Reconcile `contract.yaml` & mark `OQ-E02-1` resolved in `arch-epic-payment-sessions.md`)*: **Landed** — commit `c9f5c39` (`arch-epic-payment-sessions/contract.yaml`, `arch-epic-payment-sessions.md`).
- **AI-4** *(Owner: Dev / `bmad-build` — Split `src/resources/sessions.ts` by concern, deduplicate `isPlainRecord`/`HEX_64_REGEX`/`loadSandboxEnv`, fix `audit:dist` string-aware comment stripping)*: **Landed** — commits `61f6a79`, `ba47013`, and `b7a7312` (`src/resources/sessions/{types,iframe,redirect,index}.ts`, `test/integration/_env.ts`, `scripts/audit-dist.mjs`, `AGENTS.md`).
- **Epic 01 `AI-6` + Epic 02 `F-08`** *(Owner: Dev / `E04` — Deferred hardening: `audit:dist` bare built-ins + `process.env`, pin `@types/bun`, `vitest.config.ts` argv & duplicate Bun CI job, `F-11`/`F-08` optional defensive guards)*: **Deferred (unchanged, as approved for `E04`)**.

## Action items

*(Approved by user on 2026-11-30: all four action items `AI-1`–`AI-4` applied immediately in a post-retrospective remediation commit and re-verified across all offline, `workerd`, live sandbox, and packaging gates: `166/166` Node & Bun offline, `4/4` `workerd`, `4/4` live `orders.sandbox.test.ts`, `lint`, `typecheck:build`, `typecheck`, `audit:dist`, `attw`/`publint`, and `8`-file `npm pack --dry-run`. Remaining non-blocking `F-06` malformed-200 list-envelope guards stay aligned with Epic 01 `AI-6` / Epic 02 `F-08` deferred hardening for `E04`.)*

| ID | Action | Owner | Kind | Linked Findings |
|----|--------|-------|------|-----------------|
| AI-1 | Add `'3dsecure_process_acs_result'` to `NON_PAYMENT_PRESTEP_OPERATIONS` in `src/resources/orders/reconciliation.ts`; harden fail-closed branches (reject missing child `tx.status` on `FAILED` orders, prevent top-level `'OK'` from overriding non-`'OK'` child financial `reconcilation`, enforce `hasInvalidTransactions` on paid/terminal statuses, case-insensitive `Failed`/`Not_Exists` mismatch check); add `amount?: number \| string \| undefined` to `TransactionDetails`. | Dev (`bmad-build`) | Remediation (applied) | F-01, F-02, F-03 |
| AI-2 | Close the 5 verification gaps: non-`ksk_` `paymentApiKey`/`transferApiKey` malformed-200 redaction test (`orders.test.ts`), `!Array.isArray(transactions)` & `3dsecure_process_acs_result` + `F-02` matrix tests (`orders-reconciliation.test.ts`), string `amountFrom`/`amountTo` test (`orders.test.ts`), `reconcilation: 'Pending'` assertion (`orders.contract.test.ts`), remove silent `403` catch + add header guards (`orders.sandbox.test.ts`), and cover `listTransactions`/`getTransaction`/`exportTransactions` in `workerd.test.ts`. | Dev (`bmad-build`) | Remediation (applied) | F-01, F-02, F-05 |
| AI-3 | Reconcile `contract.yaml` (`empirical_fixtures`, `validation.ts`, `3dsecure_process_acs_result`, `TransactionDetails.amount`, mark `OQ-E03-1`–`OQ-E03-4` resolved) and `arch-epic-orders-reconciliation.md` (`Open questions`); format `docs/decisions/adr-orders-live-wire-contracts.md` cleanly with accurate `fep` fixture attribution and register it in `AGENTS.md` §5. | Architect (`bmad-agent-architect`) / PO (`bmad-agent-po`) | Spec reconciliation (applied) | F-01, F-03 |
| AI-4 | Extract pure validation/serialization (`L69-381`) from `src/resources/orders/index.ts` (`555` → `236` lines) into `src/resources/orders/validation.ts` (`330` lines), and apply `F-06` UTC date-range normalization + numeric string amount & `amountFrom <= amountTo` validation. | Dev (`bmad-build`) | Refactor / hardening (applied) | F-04, F-06 |

## Decision records

- **No new ADR file required:** `OQ-E03-1`–`OQ-E03-4` (Plan `3.3`, commit `26dc050cc45051a25b46a637ff73b31370bb6fbe`) are already recorded in [adr-orders-live-wire-contracts.md](../../../../docs/decisions/adr-orders-live-wire-contracts.md) (formatting/attribution cleanup and `AGENTS.md` §5 registration applied under `AI-3`). Architectural decisions `AD-20`–`AD-23` are formally documented in [arch-epic-orders-reconciliation.md](./arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md), [contract.yaml](./arch-epic-orders-reconciliation/contract.yaml), and [adr-sandbox-probe-wire-contracts.md](../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md). Local Plan `3.1`/`3.2` helper-decomposition choices are internal and easily reversible.

## Acceptance verdict

- **Verdict:** **`accepted-with-open-items`** *(human confirmed on 2026-11-30; Phase 3 Team Discussion skipped; criteria: `declared` from [epic-03-orders-reconciliation.md](./epic-03-orders-reconciliation.md) Requirements `R1`–`R5`, Constraints `C1`–`C6`, and `Done when`)*.
- **Basis:** All `3` stories (`3.1`, `3.2`, `3.3`) are `built` (`pending_tickets: []`), and every declared Requirement (`R1`–`R5`), Constraint (`C1`–`C6`), and `Done when` gate passes across Node 24 ESM/CJS, Bun 1.4.5, Miniflare `workerd` (`4/4`), live Kashier sandbox (`orders.sandbox.test.ts` `4/4`), `166/166` offline Vitest tests (post-`AI-1`–`AI-4`), `attw`/`publint`, and `npm pack --dry-run` (`8` files) with zero secret/PII leaks. All four approved action items (`AI-1`–`AI-4`) were applied and re-verified, leaving only Epic 01 `AI-6` / Epic 02 `F-08` + optional malformed-200 list guards deferred to `E04`.

## Open questions

None — all Phase 4 decisions (`accepted-with-open-items` verdict, `AI-1`–`AI-4` remediation/reconciliation, and skipping Phase 3) were confirmed by the user on 2026-11-30.
