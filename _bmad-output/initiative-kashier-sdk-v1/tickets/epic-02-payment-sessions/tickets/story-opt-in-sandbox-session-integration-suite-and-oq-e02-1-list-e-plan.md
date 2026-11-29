---
title: 'Opt-in sandbox session integration suite and OQ-E02-1 list envelope verification'
type: feature
ticket: 3
created: '2026-11-29'
status: built
baseline_revision: '43206a20146231e375cce70eec4a57a14aa62bd2'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories `2.1` and `2.2` verified Payment Sessions v3 and redirect verification offline, leaving live test-mode sandbox verification (`R5`) and external wire question `OQ-E02-1` (live `GET /v3/payment/sessions` pagination envelope and `page`/`limit` query acceptance) unconfirmed.

**Approach:** Add an opt-in sandbox integration suite in `test/integration/sessions.sandbox.test.ts` (skipping cleanly when `KASHIER_TEST_*` credentials are absent), execute it against `test-api.kashier.io` to verify `create`/`getStatus`/`list` and settle `OQ-E02-1`, record a fully scrubbed fixture under `test/contract/fixtures/`, tighten `PaymentSessionListResponse`/`list()` if narrowed by live evidence, cover it with offline contract tests, and pass all cross-runtime and tarball packaging gates.

## Boundaries & Constraints

**Always:**
- Gate live tests strictly on `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY` (reading `process.env` with fallback to gitignored `.env`, matching `test/integration/sandbox.test.ts`); skip with exit code `0` and zero network calls when absent; never read `process.env` in `src/`.
- Force `mode: 'test'` for all live calls (`test-api.kashier.io`) and assert zero credential leakage in any thrown error or test output (`INV-5`).
- Scrub the recorded `OQ-E02-1` JSON fixture thoroughly so `test/contract/sandbox-fixtures.test.ts` passes: zero `ksk_*` keys, zero UUIDs anywhere in the file, all MIDs masked to `MID-TEST-REDACTED`, all `PROBE_REDACTED_KEYS` set to `'[REDACTED]'`, and any real customer emails/personal data anonymized.
- Preserve raw wire fidelity (`AD-5`, `AD-19`) and `exactOptionalPropertyTypes: true` (`| undefined` on optional fields, zero `any`) if `PaymentSessionListResponse`/`SessionPagination`/`list()` are tightened from live `OQ-E02-1` evidence.

**Never:**
- Do not modify `test/integration/sandbox.test.ts` (Epic 01 smoke tests), Story `2.1`'s `create`/`getStatus`/iframe contracts, Story `2.2`'s redirect callback verifier or root public exports (beyond non-breaking `PaymentSessionListResponse`/`list()` tightening confirmed by `OQ-E02-1`), or `test/contract/fixtures/probe-summary.json` / `oq-1`..`oq-5` fixtures.
- Do not commit `.env`, perform live browser Hosted Checkout UI automation, submit live card/wallet payments, or implement webhook delivery testing (`epic-04-webhooks`).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Credential-absent offline run | No `KASHIER_TEST_*` env vars and no `.env` in working directory | `vitest run test/integration` skips Payment Sessions suite cleanly with exit code `0` and zero HTTP requests | No error expected |
| Live `sessions.create` + `getStatus` | Valid test-mode `KASHIER_TEST_*` credentials against `test-api.kashier.io` | `create()` returns valid `_id`, `sessionUrl`, `status: 'CREATED'`; `getStatus(session._id)` returns `PaymentSessionDetails` with matching `sessionId`, valid `SessionStatus` in `SESSION_STATUSES`, and `"NA"` sentinels preserved | Zero secret leakage on any failure |
| Live `sessions.list` (`OQ-E02-1`) | Same test-mode credentials calling `list()` (no query) and `list({ page: 1, limit: 1 })` | Empirically confirms exact live pagination envelope keys and `page`/`limit` acceptance (or rejection behavior); sanitized fixture saved to `test/contract/fixtures/oq-e02-1-sessions-list.json` | Document and handle non-2xx / rejected query behavior accurately if observed |
| Offline `OQ-E02-1` contract test | Recorded `test/contract/fixtures/oq-e02-1-sessions-list.json` replayed via mock `fetch` | `client.sessions.list(...)` sends `GET /v3/payment/sessions` with `secretKey` auth (no `api-key`) and returns raw-faithful `PaymentSessionListResponse` without double-nesting `.data.data` | `sandbox-fixtures.test.ts` enforces 0 leaked secrets/UUIDs/MIDs |
| Packaging & tarball integrity | Built package after all Story `2.3` edits | `npm pack --dry-run` ships only `dist/` (plus standard npm package metadata) — zero `test/`, `scripts/`, or `.env` files; all Node, Bun, build, `audit:dist`, `attw`/`publint`, and `workerd` gates green | Any gate failure blocks completion |

</frozen-after-approval>

## Code Map

- `test/integration/sandbox.test.ts` (L1–76) -- Reference pattern (`loadDotEnvFile`, `readEnv`, `describe.skipIf(!hasSandboxCredentials)`). Do not modify.
- `scripts/probe-sandbox.ts` (L19–20, L42–45, L106–130, L182–218) -- Reuse `loadDotEnvFile`, `sanitizeProbeData`, `REDACTED_VALUE`, `REDACTED_MERCHANT_ID`, `PROBE_REDACTED_KEYS`. Note: `sanitizeProbeData` does NOT regex-scrub arbitrary UUIDs or emails; scrub UUIDs and personal data explicitly before saving fixture.
- `test/contract/sandbox-fixtures.test.ts` (L332–429) -- Automatically scans EVERY `.json` in `test/contract/fixtures/` for `ksk_*`, any UUID, unmasked `MID-*`, and unredacted `PROBE_REDACTED_KEYS`. Extra fixture files do NOT need to be added to `probe-summary.json`.
- `src/resources/sessions.ts` (L309–338, L525–528, L909–928, L1220–1233) -- `ListPaymentSessionsParams`, `SessionPagination`, `PaymentSessionListResponse`, `serializeListQuery`, `list`. Tighten only if live `OQ-E02-1` narrows the contract non-breakingly.
- `test/contract/sessions.contract.test.ts` (L17–239) -- Extend `FixtureCase` (`requestBody?`, `requestQuery?`) and add offline `OQ-E02-1` contract test for `client.sessions.list()`.

## Tasks & Acceptance

**Execution:**
- [x] `test/integration/sessions.sandbox.test.ts` -- Create opt-in live test-mode integration suite (matching `sandbox.test.ts` `.env`/skip gate) covering `client.sessions.create()`, `client.sessions.getStatus(session._id)`, and `client.sessions.list()` (omitted params + `{ page: 1, limit: 1 }`) with zero credential leakage -- Delivers Requirements 1–3.
- [x] `test/contract/fixtures/oq-e02-1-sessions-list.json` & `src/resources/sessions.ts` -- Execute live `test/integration` against `test-api.kashier.io` to observe `OQ-E02-1`, record a fully scrubbed JSON fixture (0 secrets, 0 UUIDs, `MID-TEST-REDACTED`, anonymized emails/metadata, capped sample items), and tighten `PaymentSessionListResponse`/`SessionPagination`/`list()` (plus `test/unit/sessions.test.ts` if needed) strictly if live evidence narrows them -- Settles `OQ-E02-1` (Requirement 3).
- [x] `test/contract/sessions.contract.test.ts` -- Extend `FixtureCase` for `GET` fixtures and add offline contract tests replaying `oq-e02-1-sessions-list.json` through `client.sessions.list()` verifying raw wire fidelity and no `.data.data` double-nesting -- Locks `OQ-E02-1` offline (Requirement 3).
- [x] Regression, credential-absent skip, & tarball verification -- Verify credential-absent skip (exit `0`, 0 network calls), live sandbox suite green, all offline/runtime/packaging gates green, and `npm pack --dry-run` excludes `test/`, `scripts/`, and `.env` -- Verifies Requirements 1 & 4.

**Acceptance Criteria:**
- Given no `KASHIER_TEST_*` env vars or `.env`, when `vitest run test/integration` runs, then the Payment Sessions integration suite skips cleanly with exit code `0` and zero network requests; given valid local test-mode `.env` credentials, it passes against `test-api.kashier.io`, confirms `OQ-E02-1`, and produces a sanitized `test/contract/fixtures/oq-e02-1-sessions-list.json` passing `sandbox-fixtures.test.ts`.
- Given the recorded `OQ-E02-1` fixture and any non-breaking `PaymentSessionListResponse` tightening, when all Node 20+, Bun, `typecheck:build`, `typecheck`, `lint`, `build`, `audit:dist`, `verify:pack`, `test:runtime`, and `npm pack --dry-run` checks run, then 100% pass with only `dist/` (and package metadata) in the npm tarball.

## Implementation Notes

- Delivered opt-in live sandbox integration suite (`test/integration/sessions.sandbox.test.ts`), recorded scrubbed `OQ-E02-1` fixture (`test/contract/fixtures/oq-e02-1-sessions-list.json`), tightened `PaymentSessionListResponse` non-breakingly in `src/resources/sessions.ts` for the live `{ message, data, pagination, stats }` envelope and summarized session items, and added offline `OQ-E02-1` contract tests in `test/contract/sessions.contract.test.ts`.
- Patched both `quick` review findings in `test/integration/sessions.sandbox.test.ts` (deduplicated method+URL assertions tolerating safe `GET` retries, and conditional session seeding for isolated `list()` runs on empty accounts).
- Re-verified all gates: 5/5 live integration tests, 5/5 clean credential-absent skips (`exit 0`), 104/104 offline tests on Node 20+ and Bun, `typecheck:build`, `typecheck`, `lint`, `build`, `audit:dist`, `verify:pack`, 3/3 `workerd` tests, and 8-file `npm pack --dry-run` tarball.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — Verdicts: 0 high, 0 medium, 2 low, 0 false, 0 maybe-false

| Finding | Verdict | Route | Evidence / Action |
|---------|---------|-------|-------------------|
| `test/integration/sessions.sandbox.test.ts:55-80,131-134,176-179` (`requestedUrls` exact-array assertion fails if `GET` retries) | `low` | `patch` | Verified: `guardedFetch` records every attempt while `maxRetries` defaults to `2` for `GET`, so a legitimate retry duplicates the URL and breaks exact `toEqual`. Patched by asserting deduplicated unique URLs `[...new Set(requestedUrls)]`. |
| `test/integration/sessions.sandbox.test.ts:141-184` (`sessions.list` test assumes at least 1 pre-existing session) | `low` | `patch` | Verified: test asserts `data.length === 1` and `total >= 1` without ensuring a session exists, which fails on a fresh sandbox account if run in isolation (`-t`). Patched by seeding a test session when `noQueryResponse.data` is empty before querying `{ page: 1, limit: 1 }`. |

## Design Notes

- **Dedicated integration file:** Placing Payment Sessions live tests in `test/integration/sessions.sandbox.test.ts` keeps Epic 01's `test/integration/sandbox.test.ts` completely untouched while running automatically under `npm run test:integration`.
- **Fixture sanitization (`AD-15`):** Cap recorded `list` items to at most 1–2 sanitized sample sessions, run `sanitizeProbeData`, replace every UUID match with a deterministic non-UUID placeholder (e.g. `REDACTED-UUID-1`), and anonymize any historical customer emails/merchant metadata before writing `test/contract/fixtures/oq-e02-1-sessions-list.json`.

## Verification

**Commands:**
- `npm run test:integration` -- expected: live sandbox suite passes against `test-api.kashier.io` (`create`, `getStatus`, `list` + Epic 01 smoke tests)
- Credential-absent skip check (run `vitest run test/integration` from a temp directory with no `.env` and no `KASHIER_TEST_*` env vars, pointing at project config) -- expected: exit `0`, all integration suites skipped cleanly
- `npm test` -- expected: 100% offline unit + contract suite (including `oq-e02-1` contract test & `sandbox-fixtures.test.ts`) passes on Node 20+
- `bunx --bun vitest run` -- expected: 100% offline unit + contract suite passes on Bun
- `npm run typecheck:build && npm run typecheck && npm run lint` -- expected: 0 errors
- `npm run build && npm run audit:dist && npm run verify:pack && npm run test:runtime` -- expected: dual ESM/CJS, `attw`, `publint`, and Miniflare `workerd` gates all pass
- `npm pack --dry-run` -- expected: tarball contains only `dist/` + `package.json`/README (zero `test/`, `scripts/`, or `.env`)

**Manual checks (HITL step 3):**
- Visually inspect `test/contract/fixtures/oq-e02-1-sessions-list.json` to confirm zero unredacted secrets, live merchant IDs, UUIDs, or personal data before committing.
