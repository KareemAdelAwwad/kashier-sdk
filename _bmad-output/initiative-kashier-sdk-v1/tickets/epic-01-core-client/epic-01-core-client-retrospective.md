---
epic: epic-01-core-client
date: 2026-11-29
verdict: rejected
criteria: declared
headless: false
---

# Retrospective: Core Client, Transport & Security Primitives (`epic-01-core-client`)

## Epic summary

- **Epic:** [Core Client, Transport & Security Primitives](./epic-01-core-client.md) (`epic-01-core-client`, `risk: high`)
- **Going-in concerns weighted by user:**
  1. Consistent secret/credential redaction across `src/core/errors.ts`, `src/core/http.ts`, and `scripts/probe-sandbox.ts`.
  2. Ensuring verified `OQ-1`–`OQ-5` sandbox findings (and `OQ-4`'s resolution strategy) carry cleanly into `E02`, `E03`, and `E05`.
- **Tickets (in build order):**
  1. `1.1` — [Core Kashier client, Web Crypto signing, error hierarchy, and base types](./tickets/story-core-kashier-client-web-crypto-signing-error-hierarchy-and-b.md) ([plan](./tickets/story-core-kashier-client-web-crypto-signing-error-hierarchy-and-b-plan.md)): `status: built`, `state: review` — range `631dfeca29f70aa303af38b53eb4773543392145..e1fe9a223f8934e9d8c66e65578bcf2a62689c97` (1 non-merge commit, 0 merges).
  2. `1.2` — [Dual-host HTTP transport, safe retries, telemetry hooks, and verified package CI](./tickets/story-dual-host-http-transport-safe-retries-telemetry-hooks-and-ve.md) ([plan](./tickets/story-dual-host-http-transport-safe-retries-telemetry-hooks-and-ve-plan.md)): `status: built`, `state: review` — range `e1fe9a223f8934e9d8c66e65578bcf2a62689c97..2cbd1975c3188a92296302ddce2f7f6dddb818ad` (1 non-merge commit, 0 merges).
  3. `1.3` — [Kashier sandbox probe and recorded contract fixtures for OQ-1 through OQ-5](./tickets/story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq.md) ([plan](./tickets/story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq-plan.md)): `status: built`, `state: review` — range `2cbd1975c3188a92296302ddce2f7f6dddb818ad..ef6708ec75f08072fd74ec6f92b044ae00d0f0c0` (1 non-merge commit, 0 merges; end revision inferred as `HEAD`).
- **Pending tickets:** None (`pending_tickets: []`). All 3 tickets are at `status: built` (finished by build, awaiting epic closure by Sofia / `bmad-agent-po`).
- **Whole-epic commit range:** `631dfeca29f70aa303af38b53eb4773543392145..ef6708ec75f08072fd74ec6f92b044ae00d0f0c0` (3 non-merge commits, 0 merge commits, 0 binary revisions).
- **Evidence inventory:**
  - **Available & read:** [epic-01-core-client.md](./epic-01-core-client.md), [initiative-kashier-sdk-v1.md](../../initiative-kashier-sdk-v1.md), [.memlog.md](./.memlog.md), [arch-epic-core-client.md](./arch-epic-core-client/arch-epic-core-client.md), [contract.yaml](./arch-epic-core-client/contract.yaml), [arch-spine-kashier-sdk-v1.md](../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md), [prd-kashier-sdk-v1.md](../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md), all 3 story files & all 3 built plans (including Review Triage Logs), `git_evidence.py` JSON across all 3 ranges and the whole epic, full unified diff (7,343 lines excluding `bun.lock` and `_bmad-output/`), recorded fixtures (`test/contract/fixtures/oq-1..oq-5.json`, `probe-summary.json`), and downstream epic specs ([epic-02-payment-sessions.md](../epic-02-payment-sessions/epic-02-payment-sessions.md), [epic-03-orders-reconciliation.md](../epic-03-orders-reconciliation/epic-03-orders-reconciliation.md), [epic-05-tokens-recurring.md](../epic-05-tokens-recurring/epic-05-tokens-recurring.md)).
  - **Missing / narrowed:**
    - *Previous retrospective:* None (first epic in initiative).
    - *External session logs:* None outside the plans' `Review Triage Log` and `Implementation Notes` (all 3 stories ran in the same conversation); process lessons derive from plan logs and diff evidence only.
    - *Architecture delta tool:* No `dependency-cruiser` / `madge` installed; module import graph was derived deterministically via static import scan across `src/**/*.ts` and `scripts/*.ts` (narrowed scope recorded).

## Findings

### Aggregate Views

#### Architecture delta
- **Clean runtime layering (Checked & clean):** Static import scan across `src/**/*.ts` confirms a strict acyclic runtime graph (`src/index.ts` → `src/client.ts` → `src/core/{http,auth,crypto,errors,types}` + `src/types/common.ts`), zero `node:*` imports in `src/` or `dist/`, and `scripts/probe-sandbox.ts` isolated outside `tsconfig.build.json` and `dist/`. (`src/core/types.ts` ↔ `src/core/errors.ts` is type-only.)

#### Duplication map (Concern #1 — Redaction drift)
- **F-01 — Redaction key sets and scrubbing logic duplicated and drifted across `errors.ts`, `http.ts`, and `probe-sandbox.ts`**
  - *Sources:* [src/core/errors.ts:6-21,47-59](../../../../src/core/errors.ts), [src/core/http.ts:268-277,383-414](../../../../src/core/http.ts), [scripts/probe-sandbox.ts:102-136](../../../../scripts/probe-sandbox.ts), [test/contract/sandbox-fixtures.test.ts:23-38](../../../../test/contract/sandbox-fixtures.test.ts) (corroborated by `adversarial` and `edge-case-hunter`).
  - *Evidence:* Canonical key normalization (`key.toLowerCase().replace(/[-_]/g, '')`) and key lists were reimplemented in 3 files. `src/core/errors.ts` omits `xapikey`, `xkashiersignature`, `cookie`, and `setcookie`, and `scrubString` does not apply the `ksk_(test|live)_*` fallback regex when `secrets` is empty. `HttpClient` omits the per-request computed `Kashier-Hash` header value from `requestSecrets`.
  - *Disposition:* **Fix now** (consolidate canonical redaction list/regex in `src/core/errors.ts` and include per-request `Kashier-Hash` in `HttpClient` secrets). *Upstream lesson:* Export internal redaction constants/helpers from `src/core/errors.ts` so scripts and tests reuse one source of truth.

#### God-class / size growth
- **Checked & clean (no runtime god-class):** `git_evidence.py` whole-epic ranking (`631dfec..ef6708e`, 0 merges, 0 binary revisions) shows top changed files are `scripts/probe-sandbox.ts` (1,248 lines, dev-only probe fixtures/CLI), `test/unit/http.test.ts` (922 lines, unit suite), `src/core/errors.ts` (634 lines, 12 error classes + 8-shape normalizer + redactors), and `src/core/http.ts` (497 lines, `HttpClient` + abort/sleep helpers). Runtime modules are well-proportioned and cohesive.

#### Pattern divergence
- **F-02 — `.env` loading divergence between `bun run probe:sandbox` and `bun run test:integration`**
  - *Sources:* [test/integration/sandbox.test.ts:1-60](../../../../test/integration/sandbox.test.ts), [.env.example:1-11](../../../../.env.example), [scripts/probe-sandbox.ts:196-221](../../../../scripts/probe-sandbox.ts), Phase 2 Behavior Check (`bun run test:integration` skipped 2/2 with `.env` present; `bunx --bun vitest run test/integration` passed 2/2).
  - *Evidence:* `.env.example` instructs users to copy `.env` for both `probe:sandbox` and `test:integration`, but `test/integration/sandbox.test.ts` runs under Node-hosted Vitest without loading `.env`, passes empty `KASHIER_TEST_TRANSFER_API_KEY=""` verbatim to `validateConfig` (throwing `KashierConfigError`), and accepts `KashierNetworkError` inside its `catch (err)` block.
  - *Disposition:* **Fix now** (load `.env` fallback in `test/integration/sandbox.test.ts` or run via Bun, normalize blank `transferApiKey`, assert `KashierApiError` in `catch`). *Upstream lesson:* Always execute opt-in integration tests via the exact `package.json` script during build verification.
- **F-03 — `audit:dist` misses bare Node built-ins and `process.env`; `@types/bun` unpinned; `vitest.config.ts` `process.argv` fragility**
  - *Sources:* [package.json:29,47](../../../../package.json), [vitest.config.ts:3-10](../../../../vitest.config.ts), [.github/workflows/ci.yml:39-44](../../../../.github/workflows/ci.yml) (`adversarial`, `edge-case-hunter`).
  - *Evidence:* `audit:dist` checks only `/['"]node:[a-z]/` (missing bare `'crypto'`/`'fs'` and `process.env`); `@types/bun` is `"latest"`; `vitest.config.ts` drops `test/integration` if `test/runtime` also appears in argv; CI runs `bunx --bun vitest run` twice across the Node `20`/`22` matrix.
  - *Disposition:* **Defer** (hardening/CI cleanup before `v1.0` publish or during `E04` subpath packaging). *Upstream lesson:* Pin every devDependency and check `module.builtinModules` + `process.env` in dist audits.

#### Spec-to-implementation reconciliation
  - **F-04 — Committed sandbox fixtures contain merchant store-name PII and real HMAC `paymentParams.hash` (`INV-5` / `C5` / `R9`) [BLOCKING]**
  - *Sources:* [test/contract/fixtures/oq-1-connected-account.json:64-66](../../../../test/contract/fixtures/oq-1-connected-account.json), [test/contract/fixtures/oq-3-session-fields.json:101-103,227-229,315-317](../../../../test/contract/fixtures/oq-3-session-fields.json), [scripts/probe-sandbox.ts:102-114](../../../../scripts/probe-sandbox.ts) (`adversarial`, `edge-case-hunter`, verified directly in files).
  - *Evidence:* `EXTRA_REDACTED_KEYS` omits `hash`, `storename`, and `store`, leaving real merchant store-name PII (`storeName`/`store`) and real payment-session HMAC digests in tracked fixtures.
  - *Disposition:* **Fix now** (add `hash`, `signature`, `storename`, `store` to `EXTRA_REDACTED_KEYS` and `sandbox-fixtures.test.ts`, re-sanitize/re-run `probe:sandbox`, and rewrite/amend before pushing). *Upstream lesson:* Inspect raw fixture JSON fields for account PII (`storeName`, `store`, `email`, `hash`) in addition to secret keys.
- **F-05 — Default `globalThis.fetch` invoked with `this = clientConfig`, causing `TypeError: Illegal invocation` in `workerd`/browsers (`INV-2` / `R7` / `OKR-2`) [BLOCKING]**
  - *Sources:* [src/core/http.ts:314](../../../../src/core/http.ts), [src/core/auth.ts:208,226](../../../../src/core/auth.ts), [test/runtime/workerd.test.ts:122-188](../../../../test/runtime/workerd.test.ts) (`adversarial`, `edge-case-hunter`, `verification-gap`).
  - *Evidence:* `this.#config.fetch(url, init)` calls the unbound `globalThis.fetch` as a method on frozen `clientConfig`. In `workerd` and browsers, calling `globalThis.fetch` with a non-global `this` throws `TypeError: Illegal invocation`. `test/runtime/workerd.test.ts` missed this because it injected `mockFetch` (and `/smoke-http` also overwrote `seenAuth`/`seenApiKey` on its second call and discarded `seenUrl`).
  - *Disposition:* **Fix now** (invoke `const fetchFn = this.#config.fetch; await fetchFn(url, init)` or bind default `globalThis.fetch.bind(globalThis)`, and fix `/smoke-http` in `test/runtime/workerd.test.ts` to record all requests and test default `globalThis.fetch` binding). *Upstream lesson:* Always test default `globalThis.fetch` (not only mocked `fetch`) inside Miniflare `workerd`.
- **F-06 — `OQ-5` omits `VOID` probes and `oq5-fep-reversal` omits `transaction`, leaving `E03` routing partially unverified (`R9` / `OKR-3`) [BLOCKING]**
  - *Sources:* [scripts/probe-sandbox.ts:995-1103](../../../../scripts/probe-sandbox.ts), [test/contract/fixtures/oq-5-order-mutations.json](../../../../test/contract/fixtures/oq-5-order-mutations.json), [story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq.md:29](./tickets/story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq.md) (`adversarial`, `verification-gap`, verified directly in file).
  - *Evidence:* Story `1.3` Requirement 1 explicitly specifies `PUT api/v3/payment/{refund,void,capture,reversal}/{orderId}` vs `PUT fep/v3/orders/{orderId}`, but `oq5Cases` probed only `refund`, `capture`, and `reversal` (omitting `void`). Moreover, `oq5-fep-reversal` omitted `transaction`, making its `400 "This request is invalid"` ambiguous between rejected `REVERSAL` vs missing `transaction`.
  - *Disposition:* **Fix now** (add `oq5-fep-void`, `oq5-api-void`, and `oq5-fep-reversal` with `transaction` payload; re-run `bun run probe:sandbox` and assert all 8 `OQ-5` cases in `sandbox-fixtures.test.ts`). *Upstream lesson:* Assert required probe case IDs in the contract test rather than `cases.length > 0`.
- **F-07 — `OQ-1`–`OQ-5` probe outcomes not yet distilled into downstream `E02`/`E03`/`E05` handoff record & `probe-summary.json` cross-check missing (Concern #2)**
  - *Sources:* [test/contract/fixtures/probe-summary.json](../../../../test/contract/fixtures/probe-summary.json), [test/contract/sandbox-fixtures.test.ts:370-382](../../../../test/contract/sandbox-fixtures.test.ts), [epic-02-payment-sessions.md:48](../epic-02-payment-sessions/epic-02-payment-sessions.md), [epic-03-orders-reconciliation.md:48](../epic-03-orders-reconciliation/epic-03-orders-reconciliation.md), [epic-05-tokens-recurring.md:52](../epic-05-tokens-recurring/epic-05-tokens-recurring.md) (`adversarial`, `verification-gap`).
  - *Evidence:* `test/contract/sandbox-fixtures.test.ts:370-382` never cross-checks `oq-1..oq-5.json` (`status`, `hosts`, `observedShape`, `resolutionStrategy`) against `probe-summary.json`; `scripts/probe-sandbox.ts:343-376` omits `resolutionStrategy` on `401`/`403` and `unsupported` branches and has an unconditional `if (questionId === 'OQ-4') return true` on any `404`; `OQ-4` has no optional env override (`KASHIER_TEST_CARD_TOKEN`) for re-probing once a vaulted sandbox token is created; and `E02`/`E03`/`E05` still list `OQ-1`–`OQ-5` as unresolved.
  - *Disposition:* **Fix now** (fix `classifyProbeResult` + fixture-vs-summary cross-check in `sandbox-fixtures.test.ts`; record approved ADR `docs/decisions/adr-sandbox-probe-wire-contracts.md` summarizing settled `OQ-1`–`OQ-5` & `OQ-4` strategy; pass explicit notes to Sofia when refining `E02`/`E03`/`E05`).

### Diff-Scope Review Lenses (Additional Verified Findings)

- **F-08 — `buildRequestUrl` does not guard `spec.path` origin override (`adversarial`, `edge-case-hunter`)**
  - *Source:* [src/core/http.ts:166-180](../../../../src/core/http.ts).
  - *Evidence:* `new URL(path, baseUrl)` allows `//attacker.example` or `https://attacker.example` to replace `baseUrl`, exfiltrating `Authorization` and `api-key` headers if a future resource passes an unsanitized path segment.
  - *Disposition:* **Fix now** (assert `path.startsWith('/') && !path.startsWith('//')` and `url.origin === base.origin` in `buildRequestUrl`). *Upstream lesson:* Enforce origin-pinning at the transport boundary before `E02`–`E06` build URL templates.
- **F-09 — `#waitForRetry` aborts without emitting `onError` telemetry (`adversarial`, `edge-case-hunter`)**
  - *Source:* [src/core/http.ts:444-458](../../../../src/core/http.ts).
  - *Evidence:* Caller abort during backoff sleep throws `KashierTimeoutError` without calling `this.#emitError(...)`, leaving observability listeners blind to the terminal abort.
  - *Disposition:* **Fix now** (emit `onError` before throwing inside `#waitForRetry`).
- **F-10 — `scrubCause` drops Node 20+ `undici` nested `cause.cause` diagnostics and throws on `Symbol`/`Object.create(null)` causes (`adversarial`, `edge-case-hunter`)**
  - *Source:* [src/core/http.ts:193-212](../../../../src/core/http.ts), [src/core/errors.ts:150-161](../../../../src/core/errors.ts).
  - *Evidence:* Recreating `Error`/`TypeError` with only `cause.message` discards `undici`'s inner socket/DNS/TLS `cause.cause`; `String(cause)` throws `TypeError` on `Symbol` or `Object.create(null)`.
  - *Disposition:* **Fix now** (recursively preserve scrubbed nested `cause` up to bounded depth and wrap `String(cause)` in `try/catch`).
- **F-11 — Edge-case guards in core modules (`edge-case-hunter`, `adversarial`)**
  - *Sources:* [src/core/errors.ts:122-130,340,554-557](../../../../src/core/errors.ts) (`__proto__` key in `redactValueInternal`, numeric `code`, `messages.ar` fallback, `options.messages` clone), [src/core/http.ts:267-314,363-371](../../../../src/core/http.ts) (fresh `new Headers(headers)` per attempt, `JSON.stringify` error wrapped in `KashierConfigError`, `204` + `responseType: 'text'` returning `''`), [src/core/auth.ts:198-201,223-230](../../../../src/core/auth.ts) (`timeoutMs <= 2_147_483_647` 32-bit timer cap, runtime `typeof hook === 'function'` validation), [src/core/crypto.ts:8-13,44-140](../../../../src/core/crypto.ts) (runtime `Uint8Array` guard in `toUint8Array`, trim alignment & unsigned decimal regex on `createOrderHash`).
  - *Disposition:* **Defer** (batch into a hardening chore or fold into the pre-E02 remediation pass at user's choice; none block `E01` core contracts today, though `timeoutMs` cap, `new Headers(headers)` clone, and `Uint8Array` guard are cheap 2-line wins).
- **F-12 — Verification gaps in unit tests (`verification-gap`)**
  - *Sources:* [test/unit/http.test.ts:167-223,743-855](../../../../test/unit/http.test.ts), [test/unit/client.test.ts:50-73](../../../../test/unit/client.test.ts).
  - *Evidence:* (1) `3ds`/`tokenization` hashes in `buildRequestHeaders` & `client.crypto` only assert 64-hex regex rather than exact digests, and `customerReference` is untested in both; (2) no `HttpClient.request()` test uses `auth: 'secretAndHash'`; (3) no `HttpClient` test asserts `transferApiKey` scrubbing; (4) `stripQueryFromPath` is never tested with an inline `?` in `spec.path`.
  - *Disposition:* **Fix now** (add targeted assertions alongside the remediation pass so `E02`/`E05` hash seams cannot silently regress).

## Behavior verification

Exercised end-to-end runtime artifacts directly (beyond unit tests):
- **Node 24.15.0 ESM (`dist/index.mjs`):** Instantiated concurrent trimmed `'test'` + `'live'` `Kashier` clients, verified official `Kashier-Hash` vector `606a8a13...` (bound + standalone) and `verifyHmacSha256Hex`, verified `KashierAuthError` redaction in `JSON.stringify` and `util.inspect` (`leaked: false`), and verified `"NA"` sentinels — **PASS**.
- **Node 24.15.0 CJS (`dist/index.cjs`):** Loaded via `require('./dist/index.cjs')`, verified 20 exports, legacy unprefixed live key acceptance, and official `Kashier-Hash` vector — **PASS**.
- **Bun 1.4.5 ESM (`dist/index.mjs`):** Instantiated `Kashier`, computed & verified official `Kashier-Hash` vector — **PASS**.
- **Cloudflare Workers (`workerd` via Miniflare, `bun run test:runtime`):** 2/2 smoke tests passed over mocked `fetch` — **PASS with gap noted in F-05** (default `globalThis.fetch` untested inside `workerd` and would hit `Illegal invocation`).
- **Live Kashier Sandbox Probe (`bun run probe:sandbox`):** Executed against `test-api.kashier.io` and `test-fep.kashier.io`; `OQ-1`, `OQ-2`, `OQ-3`, `OQ-5` captured as `verified` and `OQ-4` as `account_gated` — **PASS with gaps noted in F-04 (`storeName` PII) and F-06 (missing `OQ-5` `VOID`)**.
- **Live Opt-In Sandbox Integration Harness:**
  - `bun run test:integration` (Node-hosted Vitest with `.env` present): **SKIPPED 2/2** (exposed F-02).
  - `bunx --bun vitest run test/integration` (Bun auto-loading `.env`): **PASSED 2/2** against live `test-api.kashier.io` (621ms).

## Previous-retro follow-through

None — `epic-01-core-client` is the first epic in `initiative-kashier-sdk-v1`; no previous epic retrospective file exists.

## Action items

*(Approved by user on 2026-11-29: `AI-1`–`AI-4` approved as fix-now remediation before re-accepting/closing Epic 01, with local commit `ef6708e` amended so fixture PII never reaches `origin`; `AI-5` approved as spec reconciliation; `AI-6` approved as deferred.)*

| ID | Action | Owner | Kind | Linked Findings |
|----|--------|-------|------|-----------------|
| AI-1 | Scrub PII (`storeName`, `store`) and real `paymentParams.hash` from `scripts/probe-sandbox.ts` (`EXTRA_REDACTED_KEYS`), add `OQ-5` `VOID` + `fep` `REVERSAL` (with `transaction`), fix `classifyProbeResult` (`resolutionStrategy` on all gated/unsupported branches & `OQ-4` guard), re-run `bun run probe:sandbox`, and add fixture-vs-summary + PII/hash assertions in `test/contract/sandbox-fixtures.test.ts` (rewrite commit `ef6708e` or scrub history before pushing). | Dev (`bmad-build`) | Remediation (blocking) | F-04, F-06, F-07 |
| AI-2 | Fix `this.#config.fetch` `Illegal invocation` on `workerd`/browsers (`src/core/http.ts`, `src/core/auth.ts`), pin `buildRequestUrl` to single leading `/` + origin match, emit `onError` on `#waitForRetry` abort, preserve scrubbed nested `cause.cause` in `scrubCause`, and fix `test/runtime/workerd.test.ts` `/smoke-http` to verify all requests + default `globalThis.fetch`. | Dev (`bmad-build`) | Remediation (blocking) | F-05, F-08, F-09, F-10 |
| AI-3 | Unify secret redaction across `src/core/errors.ts`, `src/core/http.ts`, and `scripts/probe-sandbox.ts`: export canonical key set (adding `xapikey`, `xkashiersignature`, `cookie`, `setcookie`), add `ksk_(test\|live)_*` fallback in `scrubString`, include per-request `Kashier-Hash` in `HttpClient` redaction, and close the 4 unit test verification gaps (exact `3ds`/`tokenization`/`customerReference` hashes, `HttpClient` `secretAndHash`, `transferApiKey` scrubbing, inline `?` path stripping). | Dev (`bmad-build`) | Remediation (blocking) | F-01, F-12 |
| AI-4 | Fix `test/integration/sandbox.test.ts` to load `.env` fallback cleanly (or run via Bun), normalize blank `KASHIER_TEST_TRANSFER_API_KEY`, and assert `KashierApiError` (not `KashierNetworkError`) on live reachability. | Dev (`bmad-build`) | Remediation | F-02 |
| AI-5 | Carry verified `OQ-1`–`OQ-5` outcomes and `OQ-4`'s approved `resolutionStrategy` into `epic-02-payment-sessions`, `epic-03-orders-reconciliation`, and `epic-05-tokens-recurring` during Epic Inception / refinement (and adopt `docs/decisions/adr-sandbox-probe-wire-contracts.md` if approved below). | PO (`bmad-agent-po`) & Architect (`bmad-agent-architect`) | Spec reconciliation | F-07 |
| AI-6 | *(Deferred hardening)* Harden `audit:dist` against bare Node built-ins + `process.env`, pin `@types/bun`, clean up `vitest.config.ts` suite selection & duplicate Bun CI job, and fold minor core edge-case guards (`F-11`: `__proto__`, `204` text, `timeoutMs` 32-bit cap, `new Headers(headers)` clone, `Uint8Array` guard). | Dev (`bmad-build` / `E04`) | Deferred remediation | F-03, F-11 |

## Decision records

- **ADR 1 — [adr-sandbox-probe-wire-contracts.md](../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md)** (*Status: approved by user and written on 2026-11-29*):
  - *Source:* Plan `1.3` ([story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq-plan.md](./tickets/story-kashier-sandbox-probe-and-recorded-contract-fixtures-for-oq-plan.md)), commit `ef6708ec75f08072fd74ec6f92b044ae00d0f0c0`, and [probe-summary.json](../../../../test/contract/fixtures/probe-summary.json).
  - *Why it passes the ADR test:* Hard to reverse once `E02`/`E03`/`E05` freeze public TypeScript types, surprising without sandbox evidence (`connectedAccount` is strictly `string` despite `connected-accounts.md`; `customer` is required on sessions even without `saveCard`; `DELETE /v3/cards/tokens/{token}` accepts `Kashier-Hash` alone and requires `merchantId`; `fep` rejects `REVERSAL` while `api` accepts it; `OQ-4` is token-gated and resolved via safe union typing / Kashier support confirmation per `OKR-3`), and not yet recorded in an `adr-*.md` file.
- *(Checked other plan decisions: `AD-1`–`AD-15` are already formally recorded in `arch-spine-kashier-sdk-v1.md` and `arch-epic-core-client.md`; `vitest.config.ts` `pool: 'threads'` is easily reversible tooling config and does not need an ADR.)*

## Acceptance verdict

- **Verdict:** **`rejected`** *(human confirmed on 2026-11-29; Phase 3 Team Discussion skipped; criteria: `declared` from `epic-01-core-client.md` Requirements `R1`–`R9`, Constraints `C1`–`C6`, and `Done when`)*.
- **Basis:** All 3 stories (`1.1`, `1.2`, `1.3`) are `built` (`pending_tickets: []`), 69/69 offline Vitest tests pass on Node 20+ and Bun, `attw`/`publint` pass, and live sandbox probing succeeded for 4 of 5 questions with `OQ-4`'s resolution strategy approved. However, Phase 2 uncovered **three blocking defects** against declared epic criteria that will be remediated in `AI-1`–`AI-4` before re-accepting and closing `epic-01-core-client`:
  1. **F-04 (`C5` / `INV-5` / `R9`):** Committed fixtures contained merchant store-name PII (`storeName`/`store`) and live-key HMAC `paymentParams.hash` values.
  2. **F-05 (`C2` / `INV-2` / `R7` / `OKR-2`):** Default `globalThis.fetch` invocation (`this.#config.fetch(url, init)`) throws `TypeError: Illegal invocation` in Cloudflare Workers (`workerd`) when custom `fetch` is omitted.
  3. **F-06 (`R9` / `OKR-3`):** `OQ-5` omitted `VOID` probes and sent `oq5-fep-reversal` without `transaction`.

## Open questions

None — all Phase 4 decisions (verdict, ADR approval, action item routing, and local commit `ef6708e` amend) were confirmed by the user on 2026-11-29.
