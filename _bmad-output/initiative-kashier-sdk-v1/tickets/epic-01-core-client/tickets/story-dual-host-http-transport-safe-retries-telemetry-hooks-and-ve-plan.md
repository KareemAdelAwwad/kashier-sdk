---
title: 'Dual-host HTTP transport, safe retries, telemetry hooks, and verified package CI'
type: feature
ticket: 2
created: '2026-11-29'
status: built
baseline_revision: 'e1fe9a223f8934e9d8c66e65578bcf2a62689c97'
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
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story `1.1` delivered the isolated `Kashier` client core, crypto engine, and error normalizer, but the SDK still lacks internal dual-host HTTP transport (`api`/`fep`), safe retries, telemetry hooks, dual ESM/CJS packaging (`tsdown`), package/runtime verification (`attw`, `publint`, Miniflare `workerd`), CI gates, and the opt-in sandbox harness.

**Approach:** Implement `HttpClient` and `buildRequestHeaders` on Story `1.1`'s private client seam, configure dual ESM/CJS root packaging with static `dist/` audits, add Miniflare `workerd` smoke tests, an opt-in sandbox integration harness, and `.github/workflows/ci.yml` — verifying all 5 CI gates locally on Node 20+ and Bun.

## Boundaries & Constraints

**Always:**
- Preserve Story `1.1`'s tenant isolation, mode-vs-prefix validation, official `Kashier-Hash` vector `606a8a13...`, eager secret redaction, and strict Web-Standard `tsconfig.build.json` (`ES2022` + `DOM`, `types: []`, `exactOptionalPropertyTypes: true`).
- Enforce zero runtime deps, zero `node:*` imports in `src/` and `dist/`, zero `any` in exported `.d.mts`/`.d.cts`, and zero `process.env` reads outside `test/integration/`.
- Send raw `Authorization` (never `Bearer`), strip caller-supplied `Authorization`/`api-key`/`Kashier-Hash` case-insensitively before writing SDK auth headers, and never emit a fabricated `Idempotency-Key` header.
- Keep default retries strictly on `GET` (`config.maxRetries`, default `2`); mutations default to `0` retries unless per-call `options.maxRetries > 0` is explicitly passed.
- Pass HTTP `2xx` responses (including business-level declines) through without throwing; swallow sync throws and async rejections inside telemetry hooks.

**Never:**
- Ship a stub `./webhooks` package export (`AD-14` defers `./webhooks` to `E04`).
- Implement `scripts/probe-sandbox.ts` or live `OQ-1`–`OQ-5` fixtures (owned by ticket `1.3`).
- Push to a remote git repository or wait on a live GitHub Actions cloud run (verify all 5 CI gates locally per 2026-11-29 decision).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Dual-host routing & 5 auth modes | `mode` (`test`/`live`) × `host` (`api`/`fep`), all 5 `auth` modes, `query` with `undefined` values, caller `headers` overriding auth headers | Hits exact host URL; strips `undefined` query keys; sets default `Accept`/`Content-Type`; strips protected caller headers case-insensitively; writes raw `Authorization`, `api-key`, or declarative `Kashier-Hash` last | Throws `KashierConfigError` if `hash` omitted for `kashierHash`/`secretAndHash` |
| Timeouts, caller aborts & retries | Network reject, per-attempt `timeoutMs`, caller `AbortSignal` (with and without `AbortSignal.any`), `429`/`503` w/ `Retry-After` (delta, HTTP-date, `>30_000`ms), `5xx`, `400`/`401`/`403`/`404`/`409`/`422` | `GET` retries retryable failures up to `config.maxRetries` (full-jitter `250..5_000`ms, `Retry-After` sleep capped at `30_000`ms while `retryAfterMs` stays raw); mutations execute once by default (`0` retries) unless per-call `options.maxRetries > 0`; never sends `Idempotency-Key` | Caller abort → immediate `KashierTimeoutError(isCallerAbort: true)` (cancels sleep); timeout → `KashierTimeoutError(isCallerAbort: false)`; network → `KashierNetworkError`; bad `timeoutMs`/`maxRetries` → `KashierConfigError` pre-flight |
| HTTP `2xx` bodies & malformed JSON | `200` decline (`status: "FAILURE"`), `204` or empty `2xx`, `responseType: 'text'`, non-empty `200` invalid JSON | `200` decline returned intact; `204`/empty returns `undefined` without `JSON.parse`; `'text'` returns string | Invalid `2xx` JSON throws `KashierApiError` with `httpStatus`, query-free `endpoint`, scrubbed `rawBody`, and `SyntaxError` `cause` |
| Telemetry hooks & failure isolation | `onRequest`, `onResponse`, `onError` callbacks, including sync throws and rejected Promises | Fires with 0-based `attempt`, `method`, `hostRole`, query-free `path`, per-attempt `durationMs`, and redacted `error`/`errorClass`/`httpStatus`; never passes headers/bodies/secrets | Sync throws and async rejections swallowed; request outcome unaffected |
| Packaging, `workerd` & CI gates | Built `dist/` root package, Miniflare `workerd`, `test/integration/` without `KASHIER_TEST_*` | Dual `.mjs`/`.cjs` + `.d.mts`/`.d.cts`, `"types"`-first `"."` export, `0` `node:*`, `0` exported `any`, `0` `attw`/`publint` errors, green `workerd` smoke test, `test/integration/` skips cleanly | Fails build/CI if any gate errors or tarball leaks non-`dist/` files |

</frozen-after-approval>

## Code Map

- `src/core/types.ts` -- Add internal transport types (`AuthMode`, `KashierHashSpec`, `ResponseType`, `RequestSpec`) with `exactOptionalPropertyTypes`-safe optionals.
- `src/core/auth.ts` -- Existing `validateConfig`; add `HOST_MATRIX`, `resolveBaseUrl`, and `buildRequestHeaders` (5 auth modes, declarative `Kashier-Hash`, case-insensitive protected header stripping, default JSON headers).
- `src/core/http.ts` -- New internal `HttpClient` (`request<T>`, query stripping, Node 20.0+-compatible signal composition helper, full-jitter `GET`-only retry loop with abort-aware sleep and capped `Retry-After`, HTTP `2xx` handling, swallowed-error telemetry).
- `src/client.ts` -- Existing `Kashier` class (`#credentials`, `#config`); instantiate private `readonly #http = new HttpClient(this.#credentials, this.#config)` without exposing transport/credentials publicly.
- `package.json`, `tsdown.config.ts`, `tsconfig.json`, `biome.json`, `vitest.config.ts` -- Add pinned `tsdown@0.23.7`, `@arethetypeswrong/cli@0.18.5`, `publint@0.3.25`, `miniflare@4.20260730.0`; configure root `"."` conditional exports, `tsdown` dual ESM/CJS build, `dist/` audit script, and test scripts.
- `test/unit/http.test.ts` -- Offline Vitest suite covering all transport, auth, timeout/abort, retry, `2xx`, and telemetry matrix rows.
- `test/runtime/workerd.test.ts` -- Miniflare (`workerd`) smoke suite exercising built `dist/index.mjs` (`new Kashier`, `createOrderHash`, `verifyHmacSha256Hex`, mocked `fetch` request & error normalization).
- `test/integration/sandbox.test.ts` -- Opt-in live sandbox harness gated strictly on `KASHIER_TEST_*` env vars (skips cleanly when unset).
- `.github/workflows/ci.yml` -- GitHub Actions workflow running all 5 CI gates on push and pull request.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/types.ts`, `src/core/auth.ts` -- Add `RequestSpec`/`KashierHashSpec`/`AuthMode` types, `HOST_MATRIX`, and `buildRequestHeaders` covering all 5 auth modes and protected header stripping -- Establishes transport auth contract (R2, AD-2, AD-11).
- [x] `src/core/http.ts`, `src/client.ts` -- Implement `HttpClient` (dual-host URL resolution, query stripping, Node 20.0+ signal composition, `GET`-only retries with capped `Retry-After`, `2xx` pass-through/empty/invalid-JSON handling, swallowed-error telemetry) and wire private `#http` on `Kashier` -- Delivers R2, R4, R5, AD-7, AD-8, AD-13.
- [x] `test/unit/http.test.ts` -- Unit-test all transport, auth, timeout/abort (including fallback without `AbortSignal.any`), retry, `2xx`, and telemetry scenarios -- Proves R2, R4, R5 on Node 20+ and Bun.
- [x] `package.json`, `tsdown.config.ts`, `tsconfig.json`, `biome.json`, `vitest.config.ts` -- Install pinned packaging/runtime devDeps, configure root `"."` dual ESM/CJS exports, `tsdown.config.ts`, static `dist/` zero-`node:*`/zero-`any` audit script, and build/test/pack scripts -- Delivers R7, AD-9, AD-14.
- [x] `test/runtime/workerd.test.ts`, `test/integration/sandbox.test.ts`, `.github/workflows/ci.yml` -- Add Miniflare `workerd` smoke test, opt-in `KASHIER_TEST_*` sandbox harness, and 5-gate CI workflow -- Delivers R7, R8.

**Acceptance Criteria:**
- Given the built root package (`dist/`), when `bun run build`, `bun run audit:dist`, `attw --pack .`, `publint`, and `npm pack --dry-run` run, then all exit 0 with paired `.mjs`/`.cjs`/`.d.mts`/`.d.cts`, `0` `node:*` imports, `0` exported `any`, `0` runtime deps, and only `dist/` + package metadata packed.
- Given `test/runtime/workerd.test.ts` and `test/integration/sandbox.test.ts`, when run locally with `KASHIER_TEST_*` unset, then the Miniflare `workerd` smoke suite passes and the integration suite skips cleanly with 0 failures.
- Given `.github/workflows/ci.yml`, when all 5 CI gates execute locally (lint + build/workspace typecheck, Node 20+ & Bun Vitest matrix, `tsdown` + `dist/` audit, `attw` + `publint`, and Miniflare `workerd` smoke suite), then all 5 gates pass identically.

## Implementation Notes

- Implemented `HttpClient`, `buildRequestHeaders`, `HOST_MATRIX`, dual ESM/CJS `tsdown` root packaging, `audit:dist`, `attw`/`publint` verification, Miniflare `workerd` smoke suite, opt-in `KASHIER_TEST_*` sandbox integration harness, and `.github/workflows/ci.yml`.
- Patched both `quick` review findings (`scrubCause` on all 6 `cause:` sites in `src/core/http.ts` so `toJSON()`/`util.inspect()` never leak raw secrets, and recursive `isFile()` + comment-stripped `/\bany\b/` audit in `package.json`) and re-verified all 5 CI gates green locally.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — high: 1, medium: 1, low: 0, false: 0, maybe-false: 0

- `src/core/http.ts` (unscrubbed `cause` passed to `KashierNetworkError`, `KashierTimeoutError`, and malformed-JSON `KashierApiError`) | verdict: `high` | route: `patch` | evidence: `HttpClient.request()` passes raw `err`/`parseErr`/`callerSignal.reason`/`abortErr` as `cause`, and `KashierError.prototype.toJSON()` serializes `cause.message` verbatim, leaking literal secrets (e.g. `ksk_test_secret_abc123` in `test/unit/http.test.ts`) through `toJSON()` and `util.inspect()` (`INV-5`). Action: scrub `cause` with `this.#secrets` via a local helper (preserving `SyntaxError` instance for JSON parse failures) and assert redacted `toJSON()`/`JSON.stringify()` in `test/unit/http.test.ts`.
- `package.json` (`scripts["audit:dist"]`) | verdict: `medium` | route: `patch` | evidence: `audit:dist` reads `fs.readdirSync('dist')` non-recursively without `isFile()` (will throw `EISDIR` on `E04`'s `dist/webhooks/` subdir) and its `any` regex misses `Record<string, any>`, `string | any`, and `[any]`. Action: walk `dist/` recursively checking `isFile()`, and strip comments before matching `\bany\b` in `.d.mts`/`.d.cts`.

## Design Notes

- **Node 20.0+ signal composition:** Export an internal `composeAbortSignals(timeoutMs, callerSignal)` helper in `src/core/http.ts` that uses `AbortSignal.any` when available and falls back to an `AbortController` listener + `setTimeout` when absent, returning `{ signal, isTimeout: () => boolean, cleanup: () => void }`. Unit tests exercise both paths explicitly.
- **Abort-aware backoff sleep:** `sleepWithAbort(delayMs, callerSignal)` resolves after `delayMs` or rejects immediately if `callerSignal` aborts, clearing the timer and removing the abort listener in `finally`.
- **Static `dist/` audit:** A small inline or dev-only check (`bun run audit:dist` via `node -e` or a non-published check) scans `dist/*.{mjs,cjs}` for `node:` specifiers and `dist/*.{d.mts,d.cts}` for `: any` / `<any>` / `any[]` / `as any` patterns, failing non-zero on any match.
- **Miniflare `workerd` smoke test:** Runs against the compiled `dist/index.mjs` bundle inside `miniflare` (`compatibilityDate: '2025-01-01'`) using a Worker fetch handler that exercises `new Kashier({ ..., fetch })`, Web Crypto `createOrderHash` (official vector `606a8a13...`) & `verifyHmacSha256Hex`, and `KashierConfigError`/`KashierApiError` redaction, plus a `workerd` check of `HttpClient` + `normalizeApiError` over a mocked `fetch` (using esbuild/tsdown in-memory or bundled test worker) so Web Standard `fetch`/`Headers`/`AbortSignal` work end-to-end inside `workerd`.

## Verification

**Commands:**
- `bun run lint` (`biome check .`) -- expected: exit 0
- `bun run typecheck:build` (`tsc -p tsconfig.build.json --noEmit`) -- expected: exit 0
- `bun run typecheck` (`tsc --noEmit`) -- expected: exit 0
- `npx vitest run` -- expected: exit 0 on Node 20+ (unit + contract)
- `bunx --bun vitest run` -- expected: exit 0 on Bun (identical test count)
- `bun run build` (`tsdown`) -- expected: exit 0, emits `dist/index.{mjs,cjs,d.mts,d.cts}`
- `bun run audit:dist` -- expected: exit 0 (`0` `node:*` imports, `0` exported `any`)
- `bun run verify:pack` (`attw --pack . && publint`) -- expected: exit 0
- `bun run test:runtime` -- expected: exit 0 (Miniflare `workerd` smoke suite passes)
- `bun run test:integration` -- expected: exit 0 (skips cleanly when `KASHIER_TEST_*` unset)
- `npm pack --dry-run` -- expected: only `dist/` + `package.json`/`README.md` packed (no `src/`, `test/`, `scripts/`, `.env*`)

**Manual checks:**
- Spot-check `dist/index.d.mts` and `dist/index.d.cts` for zero `any` and zero `bun`/`node` ambient type leaks.
- Confirm `.github/workflows/ci.yml` defines all 5 CI gates on `push` and `pull_request`.
