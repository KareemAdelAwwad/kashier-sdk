---
title: 'Kashier sandbox probe and recorded contract fixtures for OQ-1 through OQ-5'
type: feature
ticket: 3
created: '2026-11-29'
status: built
baseline_revision: '2cbd1975c3188a92296302ddce2f7f6dddb818ad'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Five verified contradictions between Kashier's `openapi.yaml` and official Markdown guides (`OQ-1`–`OQ-5`) remain unresolved against live sandbox hosts, blocking wire-type freeze for sibling epics `E02`, `E03`, and `E05`.

**Approach:** Build a dev-only, tarball-excluded sandbox probe runner (`scripts/probe-sandbox.ts`) on top of Stories `1.1`–`1.2`'s core transport and redaction utilities, execute it in forced `mode: 'test'` with local gitignored `KASHIER_TEST_*` credentials to capture secret-scrubbed fixtures (`oq-1`..`oq-5` + `probe-summary.json`) under `test/contract/fixtures/`, confirm any `account_gated` routes with the user, and verify fixtures + tarball exclusion offline on Node 20+ and Bun.

## Boundaries & Constraints

**Always:**
- Force `mode: 'test'` (`test-api.kashier.io` and `test-fep.kashier.io`) unconditionally in `scripts/probe-sandbox.ts`; reject `ksk_live_` keys or missing required `KASHIER_TEST_*` env vars fast with non-secret errors.
- Load credentials strictly from local gitignored `.env` / shell env (`KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, `KASHIER_TEST_PAYMENT_API_KEY`, optional `KASHIER_TEST_TRANSFER_API_KEY`); never commit `.env*` or raw credentials/MIDs anywhere in the repo.
- Sanitize every probe response via `redactObject` / `redactHeaders`, literal credential scrubbing, `ksk_*` pattern scrubbing, and Merchant ID masking (`MID-TEST-REDACTED`) before writing `test/contract/fixtures/*.json`.
- Keep `scripts/probe-sandbox.ts` and `test/contract/fixtures/` excluded from `dist/` and the packed npm tarball (`npm pack --dry-run`), and preserve Story `1.1`–`1.2` offline unit/contract/Miniflare CI pass rates and zero `process.env` reads inside `src/`.

**Never:**
- Execute probes against live production hosts (`mode: 'live'` is forbidden).
- Store real credentials, API keys, auth headers, or live/real MIDs in fixtures, tickets, plans, or `.env.example`.
- Implement `E02`, `E03`, or `E05` resource methods or freeze their `arch-epic` contracts (those epics consume the fixtures written here).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Missing/invalid probe env vars | Unset `KASHIER_TEST_MERCHANT_ID`/`SECRET_KEY`/`PAYMENT_API_KEY`, blank values, or `ksk_live_*` secret | Fails fast before any network call | Exits non-zero with clear non-secret error message (never echoes secrets) |
| Live sandbox probes (`OQ-1`–`OQ-5`) | Valid `KASHIER_TEST_*` credentials in local `.env`/env against `test-api.kashier.io` & `test-fep.kashier.io` | Sequentially probes `OQ-1` (`connectedAccount` string vs `{ merchantId }`), `OQ-2` (`/v3/cards/*` auth headers + `DELETE` `merchantId`), `OQ-3` (`customer`, `type`, `merchantRedirect`, `order` vs `merchantOrderId` + `agreement`), `OQ-4` (`CONTAUTH` vs `RECURRING`, `planId` vs `plandId`), `OQ-5` (dedicated `api/v3/payment/*` vs unified `fep/v3/orders/{id}`, `REVERSAL`, `autoVoid`/`targetTransactionId`); writes `oq-1..oq-5` + `probe-summary.json` | Non-2xx / `401`/`403` / `400` responses are captured cleanly as structured probe observations (classified `verified`, `account_gated`, or `unsupported`) without crashing remaining probes |
| Fixture sanitization & secret scan | Responses echoing secrets, auth headers, `ksk_*` tokens, UUID keys, or real `MID-*` values | All secrets/auth headers replaced with `[REDACTED]`; all real MIDs masked to `MID-TEST-REDACTED` | Contract test fails if any raw secret, `ksk_`, UUID key, or non-masked `MID-` appears on disk |
| Offline contract & packaging verification | Zero network access, zero `KASHIER_TEST_*` env vars | `probe-summary.json` validates all 5 `OQ-1`–`OQ-5` entries and matching fixture files; unit/contract suites pass identically on Node 20+ & Bun; `npm pack --dry-run`, `attw --pack .`, `publint` exclude `scripts/` and `test/` | Fails if schema incomplete, fixture missing/invalid, or tarball leaks non-`dist/` files |

</frozen-after-approval>

## Code Map

- `scripts/probe-sandbox.ts` -- New dev-only sandbox probe CLI + exported pure helpers (`loadProbeEnv`, `sanitizeProbeData`, `classifyProbeResult`, `runSandboxProbes`) importing `src/core/{auth,http,errors}` directly, forced to `mode: 'test'`.
- `.env.example` -- New tracked template documenting `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, `KASHIER_TEST_PAYMENT_API_KEY`, and optional `KASHIER_TEST_TRANSFER_API_KEY` (placeholders only).
- `test/contract/fixtures/` -- New directory holding `oq-1-connected-account.json`, `oq-2-cards-auth.json`, `oq-3-session-fields.json`, `oq-4-pay-with-token.json`, `oq-5-order-mutations.json`, and `probe-summary.json` (generated by running the live probe).
- `test/contract/sandbox-fixtures.test.ts` -- New offline Vitest suite validating `probe-summary.json` schema (`OQ-1`–`OQ-5`), fixture JSON parsing, zero-secret/zero-raw-MID pattern scan across all fixtures, and unit-testing `loadProbeEnv` + `sanitizeProbeData`.
- `package.json`, `tsconfig.json`, `biome.json` -- Add `"probe:sandbox": "bun run scripts/probe-sandbox.ts"` script; add `scripts` to workspace `tsconfig.json` and `biome.json` (never `tsconfig.build.json` or `package.json` `"files"`).

## Tasks & Acceptance

**Execution:**
- [x] `.env.example`, `package.json`, `tsconfig.json`, `biome.json` -- Add `.env.example` placeholder template, `"probe:sandbox"` script, and include `scripts/**` in workspace typecheck/lint (excluding `tsconfig.build.json` and `dist/`) -- Prepares dev-only probe workspace hygiene (R9).
- [x] `scripts/probe-sandbox.ts` -- Implement forced-`test` sandbox probe runner (`OQ-1`–`OQ-5`) using `src/core/*`, with fail-fast env/live-key guard, `redactObject`/`redactHeaders` + literal/pattern/MID sanitization, and deterministic fixture + `probe-summary.json` writer -- Delivers R9 / AD-10 / AD-15.
- [x] *(HITL gate)* Execute `bun run probe:sandbox` with user-supplied local gitignored `KASHIER_TEST_*` credentials against Kashier sandbox, inspect generated `test/contract/fixtures/oq-1..oq-5.json` and `probe-summary.json`, and confirm with the user any `account_gated` or `unsupported` routes -- Settles `OQ-1`–`OQ-5` empirically (R9, OKR-3).
- [x] `test/contract/sandbox-fixtures.test.ts` -- Add offline contract tests verifying `probe-summary.json` schema completeness (`OQ-1`–`OQ-5`), fixture JSON integrity, strict secret/MID leak regex scan, and offline sanitizer/env-guard tests -- Guarantees recorded fixtures remain valid and secret-free on Node 20+ & Bun (R9).

**Acceptance Criteria:**
- Given `test/contract/fixtures/probe-summary.json` and `oq-1..oq-5` JSON fixtures generated against Kashier sandbox, when offline Vitest runs on Node 20+ (`npx vitest run`) and Bun (`bunx --bun vitest run`) with zero `KASHIER_TEST_*` env vars, then 100% of unit and contract tests pass identically and zero raw secrets, `ksk_` keys, UUID API keys, or unmasked `MID-` values exist in fixtures.
- Given any `account_gated` or `unsupported` probe entry in `probe-summary.json`, when presented to the user, then its resolution strategy (Kashier support confirmation or safe union typing per `OKR-3`) is explicitly recorded in `probe-summary.json`.
- Given the built package, when `bun run build`, `bun run audit:dist`, `bun run verify:pack`, `bun run test:runtime`, and `npm pack --dry-run` run, then all pass with `scripts/probe-sandbox.ts`, `.env.example`, and `test/contract/fixtures/` excluded from the tarball and `git status` showing zero `.env` files tracked.

## Implementation Notes

- Built `scripts/probe-sandbox.ts`, `.env.example`, and `test/contract/sandbox-fixtures.test.ts`; executed live sandbox probes (`OQ-1`–`OQ-5`) against `test-api.kashier.io` and `test-fep.kashier.io` in forced `mode: 'test'`.
- Patched all 5 `quick` review findings (UUID regex scan, `OQ-4` `account_gated` classification + user-approved `resolutionStrategy`, isolated `OQ-2` `DELETE` hash-only + `merchantId`, isolated `OQ-3` `type: "external"` + raw redirect, and `Date` preservation in `sanitizeRecursive`), re-ran `bun run probe:sandbox`, and verified all gates green (69/69 tests on Node 20+ & Bun, `attw`/`publint`, `workerd`, `npm pack --dry-run`).

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — high: 3, medium: 1, low: 1, false: 0, maybe-false: 0

- `test/contract/sandbox-fixtures.test.ts` (lines 341–358, missing UUID API key pattern scan) | verdict: `medium` | route: `patch` | evidence: Fixture leak test checks `ksk_`, `MID-`, and sensitive keys, but omits UUID API key regex required by AC 1 / I/O Matrix; verified zero legitimate UUIDs exist in recorded fixtures. Action: add `/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i` check in `test/contract/sandbox-fixtures.test.ts`.
- `scripts/probe-sandbox.ts` (`classifyProbeResult`, `OQ-4` false `verified`) | verdict: `high` | route: `patch` | evidence: All 4 `OQ-4` requests failed identically with `HTTP 404 (Unsupported Card Brand)` on the synthetic token before validating `CONTAUTH`/`RECURRING` or `planId`/`plandId`, yet `classifyProbeResult` marked `OQ-4` as `verified` with no `resolutionStrategy`. Action: detect when all `OQ-4` cases fail at card-brand lookup (or cannot reach field validation without a vaulted card token), classify as `account_gated` with an explicit `resolutionStrategy`, and confirm with the user.
- `scripts/probe-sandbox.ts` (`OQ-3` confounded `type: "external"` + encoded `merchantRedirect`) | verdict: `high` | route: `patch` | evidence: `oq3-session-external-encoded-redirect` sent both `type: "external"` and `encodeURIComponent(merchantRedirect)` in one request, so Kashier rejected `merchantRedirect` first and never validated `type: "external"`. Action: split into `oq3-session-external-raw-redirect` (`type: "external"` + raw URL) and `oq3-session-one-time-encoded-redirect` (`type: "one-time"` + encoded URL).
- `scripts/probe-sandbox.ts` (`OQ-2` confounded `auth` and `merchantId` on `DELETE /v3/cards/tokens/{token}`) | verdict: `high` | route: `patch` | evidence: No probe case sent `DELETE /v3/cards/tokens/{token}` with `auth: 'kashierHash'` AND `merchantId`, leaving `DELETE` auth requirement unverified. Action: add `oq2-cards-delete-hash-only-with-merchant-id` (`auth: 'kashierHash'` + `merchantId`).
- `scripts/probe-sandbox.ts` (`sanitizeRecursive` `Date` handling) | verdict: `low` | route: `patch` | evidence: `sanitizeRecursive` lacks an `instanceof Date` branch, converting `Date` objects into `{}`. Action: add `if (value instanceof Date) return new Date(value.getTime());` + unit assertion.

## Design Notes

- **Test-only CLI entry guard:** Guard main execution in `scripts/probe-sandbox.ts` (`if (import.meta.main)`) so `test/contract/sandbox-fixtures.test.ts` can import `loadProbeEnv` and `sanitizeProbeData` cleanly on both Node 20+ and Bun without executing live network calls.
- **Deterministic fixture scrubbing:** `sanitizeProbeData` runs `redactObject(value, secrets)`, then recursively replaces exact `merchantId`, `/\bMID-[A-Za-z0-9_-]+\b/gi` (except `MID-TEST-REDACTED`), `/\bksk_(?:test|live)_[A-Za-z0-9_-]+\b/gi`, and any 32+-char hex/UUID token matching supplied secrets or sensitive header values, plus `redactHeaders` on captured response headers.
- **Non-destructive probe payloads:** All probe calls use synthetic order IDs (`PROBE-SDK-...`), synthetic `customerReference` (`probe-cust-...`), `amount: "10"`, `currency: "EGP"`, `maxRetries: 0`, and non-existent card token / order IDs for `OQ-2`, `OQ-4`, and `OQ-5` so no live funds or real customer records are touched.
- **HITL pause point:** Because `KASHIER_TEST_*` credentials are not currently present in `.env` or shell environment, implementation will build `scripts/probe-sandbox.ts`, `.env.example`, and the offline sanitizer/schema tests first, then pause for the user to add local `.env` credentials (or authorize running the probe) and review any `account_gated` findings in `probe-summary.json` before completing final verification and commit.

## Verification

**Commands:**
- `bun run probe:sandbox` -- expected: exit 0 with local `KASHIER_TEST_*` creds; writes `oq-1..oq-5` + `probe-summary.json`
- `bun run lint` (`biome check .`) -- expected: exit 0
- `bun run typecheck:build` (`tsc -p tsconfig.build.json --noEmit`) -- expected: exit 0
- `bun run typecheck` (`tsc --noEmit`) -- expected: exit 0
- `npx vitest run` -- expected: exit 0 on Node 20+ (offline, zero `KASHIER_TEST_*` env vars)
- `bunx --bun vitest run` -- expected: exit 0 on Bun (identical test count)
- `bun run build && bun run audit:dist && bun run verify:pack && bun run test:runtime` -- expected: exit 0
- `npm pack --dry-run` -- expected: only `dist/`, `package.json`, `README.md` packed (no `scripts/`, `test/`, `.env*`)

**Manual checks (high-risk audit):**
- Run a case-insensitive regex scan across `test/contract/fixtures/` confirming zero matches for `ksk_`, UUID API keys, raw `MID-` values (other than `MID-TEST-REDACTED`), or raw `Authorization` values.
- Confirm `git status` shows no `.env*` files staged (except tracked `.env.example` with placeholders only).
