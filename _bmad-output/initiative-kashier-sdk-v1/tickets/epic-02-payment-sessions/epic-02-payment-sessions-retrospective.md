---
epic: epic-02-payment-sessions
date: 2026-11-29
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: Payment Sessions & Checkout (`epic-02-payment-sessions`)

## Epic summary

- **Epic:** [Payment Sessions & Checkout](./epic-02-payment-sessions.md) (`epic-02-payment-sessions`, `risk: high`)
- **Going-in concerns weighted by user:** None (`none` — default coverage).
- **Tickets (in build order):**
  1. `2.1` — [Payment Sessions v3 resource and Hosted Checkout iframe event contracts](./tickets/story-payment-sessions-v3-resource-and-hosted-checkout-iframe-even.md) ([plan](./tickets/story-payment-sessions-v3-resource-and-hosted-checkout-iframe-even-plan.md)): `status: built`, `state: review` — range `b03d5c75b0088914e4430ae93694dce175007784..1306a5baa9a4ffb20a7b848cbdabf6504de7f16c` (1 non-merge commit, 0 merges).
  2. `2.2` — [Constant-time redirect callback verification and cross-runtime package gates](./tickets/story-constant-time-redirect-callback-verification-and-cross-runti.md) ([plan](./tickets/story-constant-time-redirect-callback-verification-and-cross-runti-plan.md)): `status: built`, `state: review` — range `1306a5baa9a4ffb20a7b848cbdabf6504de7f16c..43206a20146231e375cce70eec4a57a14aa62bd2` (1 non-merge commit, 0 merges).
  3. `2.3` — [Opt-in sandbox session integration suite and OQ-E02-1 list envelope verification](./tickets/story-opt-in-sandbox-session-integration-suite-and-oq-e02-1-list-e.md) ([plan](./tickets/story-opt-in-sandbox-session-integration-suite-and-oq-e02-1-list-e-plan.md)): `status: built`, `state: review` — range `43206a20146231e375cce70eec4a57a14aa62bd2..4504901c09f8058fb634eea3c42dde5be8e1a3a1` (1 non-merge commit, 0 merges; end revision inferred as `HEAD`).
- **Pending tickets:** None (`pending_tickets: []`). All 3 tickets are at `status: built` (finished by build, awaiting epic closure by Sofia / `bmad-agent-po`).
- **Whole-epic commit range:** `b03d5c75b0088914e4430ae93694dce175007784..4504901c09f8058fb634eea3c42dde5be8e1a3a1` (3 non-merge commits, 0 merges, 0 binary revisions).
- **Evidence inventory:**
  - **Available & read:** [epic-02-payment-sessions.md](./epic-02-payment-sessions.md), [arch-epic-payment-sessions.md](./arch-epic-payment-sessions/arch-epic-payment-sessions.md), [contract.yaml](./arch-epic-payment-sessions/contract.yaml), [arch-spine-kashier-sdk-v1.md](../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md), [adr-sandbox-probe-wire-contracts.md](../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md), [epic-01-core-client-retrospective.md](../epic-01-core-client/epic-01-core-client-retrospective.md), all 3 story files & all 3 built plans (including `Review Triage Log` and `Implementation Notes`), `git_evidence.py` JSON across all 3 ranges and the whole epic, full unified epic diff (`3,955` lines excluding `_bmad-output/`), compiled `dist/index.{mjs,cjs,d.mts,d.cts}`, and recorded fixtures (`oq-1-connected-account.json`, `oq-3-session-fields.json`, `oq-e02-1-sessions-list.json`).
  - **Missing / narrowed:**
    - *External session logs:* None outside the plans' `Review Triage Log` and `Implementation Notes` (all 3 stories built in one session); process lessons derive from plan logs and diff evidence only.
    - *Architecture delta tool:* No `dependency-cruiser` / `madge` installed; module import graph derived deterministically via static import scan across `src/**/*.ts`.

## Findings

### Aggregate Views

#### Architecture delta
- **Clean runtime layering (Checked & clean):** Static import scan across `src/**/*.ts` confirms a strict acyclic runtime graph (`src/index.ts` → `src/client.ts` → `src/resources/sessions.ts` → `src/core/{crypto,errors}` + type-only `src/core/{http,types}` + `src/types/common.ts`), zero `node:*` imports in `src/` or `dist/`, zero `process.env` reads in `src/`, and zero leakage of `createSessionsResource`, `HttpClient`, or `MerchantCredentials` into `dist/index.d.{mts,cts}`.

#### God-class / size growth
- **F-01 — `src/resources/sessions.ts` grew across 3 stories to 1,361 lines spanning 3 low-coupling concerns**
  - *Sources:* `git_evidence.py` whole-epic ranking (`b03d5c7..4504901`: `src/resources/sessions.ts` `+1,363/-2`, net `1,361` lines across 3 commits), [src/resources/sessions.ts:12-23,415-580,657-703,1009-1268](../../../../src/resources/sessions.ts).
  - *Evidence:* `47%` (`640` lines) are types/constants/JSDoc and `53%` (`715` lines) are runtime code partitioned into three nearly independent domains: Sessions CRUD/status (~850 lines), Hosted Checkout iframe `postMessage` (~143 lines, sharing only `isPlainRecord` and type-only `SessionRedirectMethod`), and Redirect signature verification (~333 lines, sharing only `isPlainRecord`). Not an entangled god-class today, but an early modularization boundary before `E03`–`E06` mirror the pattern.
  - *Disposition:* **Defer** (optional internal split into `src/resources/sessions.ts`, `src/resources/redirect-signature.ts`, and `src/resources/iframe.ts` with zero public API impact). *Upstream lesson:* Separate standalone browser/crypto sub-concerns into sibling internal files once a resource module exceeds ~600–800 lines.

#### Duplication map
- **F-02 — Minor private helper duplication across `src/core/` and `src/resources/sessions.ts` & integration test bootstrap**
  - *Sources:* [src/core/errors.ts:29-35](../../../../src/core/errors.ts) vs [src/resources/sessions.ts:657-663](../../../../src/resources/sessions.ts) (`isPlainRecord`), [src/core/crypto.ts:5](../../../../src/core/crypto.ts) vs [src/resources/sessions.ts:1009](../../../../src/resources/sessions.ts) (`HEX_64_REGEX`), [src/core/http.ts:248-252](../../../../src/core/http.ts) vs [src/resources/sessions.ts:1279-1282](../../../../src/resources/sessions.ts) (`secrets` array), [test/integration/sandbox.test.ts:8-24](../../../../test/integration/sandbox.test.ts) vs [test/integration/sessions.sandbox.test.ts:14-30](../../../../test/integration/sessions.sandbox.test.ts) (`readEnv` bootstrap).
  - *Evidence:* Exact behavioral parity today (zero divergence), caused by `isPlainRecord`/`HEX_64_REGEX` being unexported in `src/core/` and Story `2.3` forbidding edits to `sandbox.test.ts`.
  - *Disposition:* **Defer** (export internal `isPlainRecord`/`HEX_64_REGEX` from `src/core/` and extract `test/integration/_env.ts` helper when `E03` adds its resource and integration suite). *Upstream lesson:* Export shared internal guards (`isPlainRecord`, `HEX_64_REGEX`) from `src/core/` rather than re-declaring per resource.

#### Spec-to-implementation reconciliation
- **F-03 — Live `GET /v3/payment/sessions/{id}/payment` omits `method` on freshly `CREATED` sessions, conflicting with non-optional `PaymentSessionDetails.method` (`R2` / `C6` / `INV-6`)**
  - *Sources:* [src/resources/sessions.ts:286-304](../../../../src/resources/sessions.ts), [contract.yaml:273-293](./arch-epic-payment-sessions/contract.yaml), [test/integration/sessions.sandbox.test.ts:120-129](../../../../test/integration/sessions.sandbox.test.ts) (corroborated by `adversarial` and Aggregate Views).
  - *Evidence:* `PaymentSessionDetails` types `method` and `paymentChannel` as required `string | NotApplicableSentinel` (neither optional nor `| undefined`). During live Story `2.3` testing against `test-api.kashier.io`, freshly `CREATED` sessions omitted `method` (`undefined` at runtime) while returning `'NA'` for `orderId`, `rfsDate`, `lastTransactionType`, and `issuerAuthorizationCode`; `sessions.sandbox.test.ts` skipped asserting `method` and `paymentChannel` as a result.
  - *Disposition:* **Fix now** (make `method?: string | NotApplicableSentinel | undefined` and `paymentChannel?: string | NotApplicableSentinel | undefined` in `PaymentSessionDetails` and `contract.yaml`, and assert observed live values in `sessions.sandbox.test.ts`). *Upstream lesson:* Assert every required field of a response interface during live sandbox integration tests so omitted fields surface immediately.
- **F-04 — Story `2.3` tightened `PaymentSessionListResponse` inline without syncing `contract.yaml`, closing `OQ-E02-1` in `arch-epic-payment-sessions.md`, or naming `PaymentSessionListItem`**
  - *Sources:* [src/resources/sessions.ts:331-413](../../../../src/resources/sessions.ts), [contract.yaml:304-314](./arch-epic-payment-sessions/contract.yaml), [arch-epic-payment-sessions.md:196-198](./arch-epic-payment-sessions/arch-epic-payment-sessions.md), [oq-e02-1-sessions-list.json](../../../../test/contract/fixtures/oq-e02-1-sessions-list.json) (`adversarial`, Aggregate Views).
  - *Evidence:* Commit `4504901` replaced `data?: readonly PaymentSession[]` with a 42-line anonymous inline item type (omitting `readonly [key: string]: unknown`) and added `stats`, leaving `contract.yaml:307` stale (`readonly PaymentSession[]`, no `stats`) and `arch-epic-payment-sessions.md:196-198` still listing `OQ-E02-1` as open.
  - *Disposition:* **Fix now** (add `readonly [key: string]: unknown` to the list item type — optionally extracting named `PaymentSessionListItem`/`PaymentSessionListStats` — and reconcile `contract.yaml` + `arch-epic-payment-sessions.md` to record `OQ-E02-1` as settled). *Upstream lesson:* Whenever a sandbox story resolves an `OQ-*` wire contract, include syncing `contract.yaml` and the `arch-epic` Open Questions section in the same story's tasks.

### Diff-Scope Review Lenses (`adversarial`, `edge-case-hunter`, `verification-gap`)

- **F-05 — Bound vs. standalone `paymentApiKey` trimming asymmetry on redirect verification (`adversarial`)**
  - *Sources:* [src/core/auth.ts:180](../../../../src/core/auth.ts) vs [src/resources/sessions.ts:1184-1208,1347-1352](../../../../src/resources/sessions.ts).
  - *Evidence:* `Kashier` constructor trims `paymentApiKey` via `requireTrimmedString`, so `client.sessions.verifyRedirectSignature`/`parseRedirectParams` sign with the trimmed key; standalone `parseRedirectParams`/`verifyRedirectSignature` check `paymentApiKey.trim().length === 0` (`L1184`) but pass untrimmed `paymentApiKey` to `verifyHmacSha256Hex` (`L1208`), causing whitespace-padded keys (e.g., from mounted secret files) to pass on bound calls and fail on standalone calls.
  - *Disposition:* **Fix now** (use `const trimmedKey = paymentApiKey.trim()` in `parseRedirectParams` after the non-empty check and add a unit test verifying bound/standalone parity).
- **F-06 — `VerifiedRedirectParams.mode` lacks an explicit unsigned-parameter security warning (`adversarial`)**
  - *Sources:* [src/resources/sessions.ts:578,1108-1131,1237-1239](../../../../src/resources/sessions.ts).
  - *Evidence:* `mode` is excluded from Kashier's HMAC (`AD-18`), yet sits on an interface named `VerifiedRedirectParams` without a JSDoc warning that it is attacker-controllable and must never be trusted for environment routing or fulfillment gating; `readOptionalRecordMode` also silently takes `rawMode[0]` on duplicate `mode` params.
  - *Disposition:* **Fix now** (add explicit JSDoc warning on `VerifiedRedirectParams.mode` noting it is NOT HMAC-signed and must not be used for trust/environment decisions).
- **F-07 — Six concrete verification gaps in Epic 02 unit & integration tests (`verification-gap`, `adversarial`)**
  - *Sources:* [test/unit/sessions.test.ts:370-412,598-623,666-712](../../../../test/unit/sessions.test.ts), [test/unit/redirect-signature.test.ts:236-255](../../../../test/unit/redirect-signature.test.ts), [test/integration/sessions.sandbox.test.ts:32-44](../../../../test/integration/sessions.sandbox.test.ts), [test/runtime/workerd.test.ts:224-380](../../../../test/runtime/workerd.test.ts).
  - *Evidence:*
    1. `SESSION_STATUSES` is never asserted against the 14 literal strings (`test/unit/sessions.test.ts:598-623` compares the constant to itself).
    2. Per-request `RequestOptions` (`headers`, `signal`, `timeoutMs`, `maxRetries`) are never passed to `client.sessions.{create,list,getStatus}` in any test.
    3. `transferApiKey` redaction in `createSessionsResource` (`sessions.ts:1279-1282`) on malformed HTTP `200` `getStatus` envelopes is untested.
    4. `validateHttpUrl`'s `new URL()` catch branch (`sessions.ts:730-737`) is never reached (all tested invalid URLs fail the earlier `^https?://` regex).
    5. `test/unit/redirect-signature.test.ts:236-255` claims `"without echoing the key"` but never inspects `caught.message` or `caught.toJSON()`, and never tests `mode: ['test']` or omitted `mode`.
    6. `assertNoCredentialLeak` (`test/integration/sessions.sandbox.test.ts:32-44`) skips `value.stack` on `KashierApiError` and uses `.not.toContain(secret)` (which would dump `serialized` in Vitest failure output if a leak occurred).
  - *Disposition:* **Fix now** (close all 6 targeted test gaps in a single small remediation pass).
- **F-08 — Defensive edge-case hardening in `src/resources/sessions.ts` & `package.json` `audit:dist` (`edge-case-hunter`, `adversarial`)**
  - *Sources:* [src/resources/sessions.ts:654-655,693-696,716-742,832-986,1017-1061,1134-1158,1284-1345](../../../../src/resources/sessions.ts), [package.json:29](../../../../package.json).
  - *Evidence:*
    - `isKashierIframeMessage` (`L693-696`): does not validate optional field types (`redirectMethod`, `redirectUrl`, `status`, `response`) or reject `javascript:` URIs on `urlRedirection`/`merchantStoreRedirect`.
    - `validateHttpUrl` (`L723-742`): WHATWG `new URL()` silently strips `\r`/`\n`/`\t`, letting control characters pass into the returned raw `trimmed` string.
    - `isFullUrlString` (`L1017-1046`): checks `indexOf('://')` before `startsWith('/')`, misclassifying rare relative paths containing `://` before `?`.
    - `requirePositiveInteger` (`L716-721`): uses `Number.isInteger` rather than `Number.isSafeInteger`; `getStatus` (`L1324`) lets unpaired UTF-16 surrogates throw raw `URIError`; `create`/`list` (`L1284-1312`) lack plain-record 2xx guards, and `getStatus` malformed-200 fires `onResponse` rather than `onError`.
    - `ISO_8601_DATE_PATTERN` (`L654-655`): rejects space-separated RFC 3339 timestamps (`"2030-01-01 00:00:00+00:00"`).
    - `extractRedirectParams` (`L1134-1158`): same-realm `instanceof URL`/`URLSearchParams` misses framework wrappers like Next.js `NextURL`.
    - `package.json:29` (`audit:dist`): `.replace(/\/\/[^\n]*/g,'')` strips from `//` inside string literals like `"https://payments.kashier.io"` (extends Epic 01 deferred `AI-6`).
  - *Disposition:* **Defer** (batch cheap guards — control-char URL check, `Number.isSafeInteger`, `startsWith('/')` before `isFullUrlString`, `isKashierIframeMessage` optional-field/protocol checks — into the Epic 02 polish pass if user chooses, and fold `audit:dist` + cross-realm/telemetry hooks into deferred `AI-6` / `E04` hardening).

## Behavior verification

Exercised compiled dual ESM/CJS artifacts and live Kashier sandbox directly (beyond unit tests):
- **Node 24 ESM (`dist/index.mjs`):** Instantiated `Kashier`, exercised `client.sessions.create` (with `Date` `expireAt`, array `allowedMethods`, `redirectMethod: null`), `client.sessions.getStatus` (HTTP `200` `FAILED` with `"NA"` sentinel + `normalizeSentinel`), `client.sessions.list({ page: 1, limit: 1 })`, `client.sessions.verifyRedirectSignature`, standalone `parseRedirectParams` against independent `node:crypto` HMAC-SHA256, and `isKashierIframeMessage` (`26` root exports) — **PASS**.
- **Node 24 CJS (`dist/index.cjs`):** Loaded via `require('./dist/index.cjs')`, verified `26` exports, `SESSION_STATUSES.length === 14`, `REDIRECT_SIGNATURE_FIELDS.length === 10`, and `isKashierIframeMessage` — **PASS**.
- **Bun 1.4.5 ESM (`dist/index.mjs`):** Instantiated `Kashier`, verified frozen `client.sessions`, computed `hmacSha256Hex`, and verified relative-URL redirect signature — **PASS**.
- **Cloudflare Workers (`workerd` via Miniflare, `npm run test:runtime`):** `3/3` smoke tests passed against compiled `dist/index.mjs` including `/smoke-sessions` (`create`, `list`, `getStatus`, bound + standalone redirect verification, tampered/missing signature non-leakage) — **PASS**.
- **Live Kashier Sandbox (`npm run test:integration` against `test-api.kashier.io`):** `5/5` tests passed (`sandbox.test.ts` 2/2 + `sessions.sandbox.test.ts` 3/3: live `create`, live `getStatus`, live `list` settling `OQ-E02-1`, and live 404 secret non-leakage) — **PASS** *(surfaced F-03: live `CREATED` session omits `method`)*.
- **Credential-Absent Offline Skip (`vitest run test/integration` from empty temp dir with `KASHIER_TEST_*` unset):** `2/2` files skipped (`5/5` tests skipped), exit code `0`, `170ms` — **PASS**.
- **Dual-Format Packaging & Tarball (`build`, `audit:dist`, `attw --pack .`, `publint`, `npm pack --dry-run`):** `0` errors across all 4 `attw` targets, `publint` `All good!`, `0` `node:*` imports, `0` exported `any`, `0` runtime deps, `8`-file tarball (`README.md`, `package.json`, and 6 `dist/*` files only) — **PASS**.

## Previous-retro follow-through

Checked every action item from [epic-01-core-client-retrospective.md](../epic-01-core-client/epic-01-core-client-retrospective.md#action-items):

- **AI-1** *(Owner: Dev / `bmad-build` — Scrub PII `storeName`/`store` & `paymentParams.hash`, add `OQ-5` `VOID` + `fep` `REVERSAL` w/ `transaction`, fix `classifyProbeResult`, add fixture-vs-summary assertions)*: **Landed** — commit `348cef8` (`scripts/probe-sandbox.ts:106-112,304-397,1060-1152`, `test/contract/fixtures/oq-{1,3,5}-*.json`, `test/contract/sandbox-fixtures.test.ts:370-429`).
- **AI-2** *(Owner: Dev / `bmad-build` — Fix `globalThis.fetch` `Illegal invocation`, pin `buildRequestUrl` origin, emit `onError` on `#waitForRetry` abort, preserve scrubbed nested `cause`, fix `workerd` `/smoke-http`)*: **Landed** — commit `bc72c97` (`src/core/auth.ts:208-210`, `src/core/http.ts:171-180,202-234,305,342,508`, `test/runtime/workerd.test.ts:128-221`).
- **AI-3** *(Owner: Dev / `bmad-build` — Unify redaction constants/helpers, `ksk_*` fallback in `scrubString`, per-request `Kashier-Hash` scrubbing, close 4 unit test gaps)*: **Landed** — commits `348cef8` + `bc72c97` (`src/core/errors.ts:6-23,53-62`, `scripts/probe-sandbox.ts:9-14,106-112`, `src/core/http.ts:298-302`, `test/unit/client.test.ts:72-100`, `test/unit/http.test.ts:191-240,867,961-1068`).
- **AI-4** *(Owner: Dev / `bmad-build` — Fix `test/integration/sandbox.test.ts` `.env` fallback, blank `transferApiKey` normalization, `KashierApiError` assertion)*: **Landed** — commit `bc72c97` (`test/integration/sandbox.test.ts:1-22,67-73`).
- **AI-5** *(Owner: PO / Architect — Carry `OQ-1`–`OQ-5` & `OQ-4` strategy into `E02`/`E03`/`E05` + adopt ADR)*: **Landed** — commits `bc72c97` (`docs/decisions/adr-sandbox-probe-wire-contracts.md`) and `e90bab1` (`epic-02`, `epic-03`, `epic-05`, `initiative-kashier-sdk-v1.md`, `.memlog.md`).
- **AI-6** *(Owner: Dev / `E04` — Approved deferred hardening: `audit:dist` bare built-ins + `process.env`, pin `@types/bun`, `vitest.config.ts` argv & duplicate Bun CI job, `F-11` core guards)*: **Deferred (unchanged, as approved)** — verified still open in `package.json:29,43`, `vitest.config.ts:7-11`, `.github/workflows/ci.yml:22-41`, and `src/core/*`; extended here with the `audit:dist` `//` URL-literal stripper bug (`F-08`).

## Action items

*(Approved by user on 2026-11-29: `AI-1`–`AI-3` applied in `c9f5c39`; `AI-4` modularization, helper deduplication, and `audit:dist` string-aware comment-stripper fix applied immediately afterward in a zero-API-change refactor commit, leaving only optional `F-08` defensive edge-case guards + Epic 01's `AI-6` CI/devDep cleanup deferred to `E04`.)*

| ID | Action | Owner | Kind | Linked Findings |
|----|--------|-------|------|-----------------|
| AI-1 | Relax `PaymentSessionDetails.method` and `paymentChannel` to optional `string \| NotApplicableSentinel \| undefined` (matching live `CREATED` session responses), trim `paymentApiKey` in standalone `parseRedirectParams` for parity with `client.sessions`, add unsigned-field JSDoc on `VerifiedRedirectParams.mode`, and add `readonly [key: string]: unknown` on `PaymentSession` and `PaymentSessionListResponse.data` items. | Dev (`bmad-build`) | Remediation (applied) | F-03, F-04, F-05, F-06 |
| AI-2 | Close the 6 verification gaps (`SESSION_STATUSES` literal assertion, `RequestOptions` forwarding tests on `create`/`list`/`getStatus`, `transferApiKey` malformed-200 redaction test, `validateHttpUrl` `new URL()` catch test, `parseRedirectParams` blank-key non-echo & `mode` array/omitted assertions, and safe `assertNoCredentialLeak` stack/boolean check + live `method`/`paymentChannel` assertions in `sessions.sandbox.test.ts`). | Dev (`bmad-build`) | Remediation (applied) | F-03, F-07 |
| AI-3 | Reconcile `contract.yaml` (`PaymentSessionDetails.method`/`paymentChannel`, `PaymentSessionListResponse` live envelope + `stats`, `oq-e02-1-sessions-list.json` in `empirical_fixtures`) and mark `OQ-E02-1` resolved in `arch-epic-payment-sessions.md`. | Architect (`bmad-agent-architect`) / PO (`bmad-agent-po`) | Spec reconciliation (applied) | F-03, F-04 |
| AI-4 | Split `src/resources/sessions.ts` (`1,361` lines) cleanly by concern (`src/resources/sessions/{types,iframe,redirect,index}.ts`), deduplicate internal helpers (`isPlainRecord` from `src/core/errors.ts`, `HEX_64_REGEX` from `src/core/crypto.ts`, `loadSandboxEnv` in `test/integration/_env.ts`), and fix `audit:dist` string-aware comment stripping so `//` inside URL literals is preserved. *(Remaining non-blocking `F-08` defensive edge-case guards + Epic 01's `AI-6` CI/devDep cleanup stay deferred to `E04`.)* | Dev (`bmad-build`) | Refactor remediation (applied) | F-01, F-02, F-08 (`audit:dist`) |

## Decision records

- **ADR 1 — [adr-sessions-list-wire-contract.md](../../../../docs/decisions/adr-sessions-list-wire-contract.md)** *(Status: approved by user and written on 2026-11-29)*:
  - *Source:* Plan `2.3` ([story-opt-in-sandbox-session-integration-suite-and-oq-e02-1-list-e-plan.md](./tickets/story-opt-in-sandbox-session-integration-suite-and-oq-e02-1-list-e-plan.md)), commit `4504901c09f8058fb634eea3c42dde5be8e1a3a1`, and [oq-e02-1-sessions-list.json](../../../../test/contract/fixtures/oq-e02-1-sessions-list.json).
  - *Why it passes the ADR test:* Hard to reverse once `v1.0` freezes `PaymentSessionListResponse` and `PaymentSessionDetails`; surprising without sandbox evidence (`openapi.yaml` leaves `listPaymentSessions` untyped with `parameters: []`, while live `test-api.kashier.io` returns `{ message, data, pagination: { total, limit, page, pages }, stats }` with summarized session items omitting create-only fields, enforces `page`/`limit` only when explicitly passed, and omits `method` on freshly `CREATED` `getStatus()` responses); and not yet recorded in any `adr-*.md` file.
- *(Checked other plan decisions: `AD-16`–`AD-19` are already formally documented in `arch-epic-payment-sessions.md` and `contract.yaml`; placing live session tests in a separate `sessions.sandbox.test.ts` file is trivial and reversible.)*

## Acceptance verdict

- **Verdict:** **`accepted-with-open-items`** *(human confirmed on 2026-11-29; Phase 3 Team Discussion skipped; criteria: `declared` from [epic-02-payment-sessions.md](./epic-02-payment-sessions.md) Requirements `R1`–`R5`, Constraints `C1`–`C6`, and `Done when`)*.
- **Basis:** All 3 stories (`2.1`, `2.2`, `2.3`) are `built` (`pending_tickets: []`), every declared Requirement (`R1`–`R5`), Constraint (`C1`–`C6`), and `Done when` gate passes across Node 24 ESM/CJS, Bun 1.4.5, Miniflare `workerd` (`3/3`), live `test-api.kashier.io` (`5/5` + clean `5/5` credential-absent skip), `104/104` offline Vitest tests, `attw`/`publint`, and `npm pack --dry-run` (`8` files), with zero secret/PII leaks. Non-blocking findings (`F-03` live `PaymentSessionDetails.method` optionality, `F-04` `contract.yaml` `OQ-E02-1` sync, `F-05` standalone `paymentApiKey` trim parity, `F-06` unsigned `mode` JSDoc, and `F-07` 6 unit-test verification gaps) are captured cleanly in `AI-1`–`AI-4`, with `AI-1`–`AI-3` approved for immediate remediation/reconciliation and `AI-4` deferred.

## Open questions

None — all Phase 4 decisions (`accepted-with-open-items` verdict, `AI-1`–`AI-3` remediation/reconciliation, `AI-4` deferral, ADR approval, and skipping Phase 3) were confirmed by the user on 2026-11-29.
