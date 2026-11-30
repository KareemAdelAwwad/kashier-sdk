---
title: 'Standalone kashier-sdk/webhooks verifiers, payout finality helpers, and subpath packaging'
type: feature
ticket: '1'
created: '2026-11-30'
status: built
baseline_revision: 'b72f1f380d92b40472fbf2a8a5c3a8f18ed6da98'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - 'quick'
review_loop_iteration: 0
followup_review_recommended: true
context:
  - 'AGENTS.md'
  - '_bmad-output/initiative-kashier-sdk-v1/tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml'
warnings:
  - 'oversized'
deferred: []
---

<intent-contract>

## Intent

**Problem:** Multi-tenant SaaS backends and edge runtimes lack constant-time Kashier payment/payout webhook verifiers, fail-closed `openForReturn` payout finality helpers, and a tree-shakeable `kashier-sdk/webhooks` subpath free of `HttpClient`, while Epic 1's deferred `AI-6` `audit:dist`, `@types/bun` pin, Vitest, and CI hardening remain open.

**Approach:** Implement modular, acyclic `src/webhooks/` (`types.ts`, `payment.ts`, `payout.ts`, `dispatch.ts`, `index.ts`) re-exported from root `src/index.ts`, publish dual ESM/CJS `./webhooks` via `tsdown.config.mjs` and `package.json`, harden `scripts/audit-dist.mjs`, `vitest.config.ts`, `.github/workflows/ci.yml`, and verify across Node 20+, Bun, `attw`/`publint`, and Miniflare `workerd`.

## Boundaries & Constraints

**Always:**
- Zero runtime dependencies, zero `node:*` or bare Node built-in imports, and zero `process.env` reads in `src/` and `dist/` (`tsconfig.build.json` `"types": []`, `exactOptionalPropertyTypes: true`).
- Reuse `HEX_64_REGEX` and `verifyHmacSha256Hex` from `src/core/crypto.ts`, and `isPlainRecord`, `KashierError`, `KashierConfigError`, `KashierSignatureError` from `src/core/errors.ts`.
- Enforce acyclic layering (`src/index.ts` -> `src/webhooks/*` -> `src/core/{crypto,errors,types}` + `src/types/common.ts`) with zero `HttpClient`, `Kashier`, or `src/resources/*` code inside `src/webhooks/*` or `dist/webhooks.*` transitive chunks.
- Trim `paymentApiKey` and `transferApiKey` consistently with `validateConfig()`, ignore `data.hash`, never echo raw keys or signatures in errors/`cause`/`toJSON()`, and declare every optional public field with explicit `| undefined` (`0` exported `any`).

**Never:**
- Use `URLSearchParams` or `localeCompare` in payment canonicalization, or sort/URL-encode payout `signatureKeys`.
- Implement client-bound `client.webhooks` attachment or `/v2/webhooks` management routes (deferred to Story `4.2`), live sandbox tests for `OQ-E04-1`–`OQ-E04-4` (Story `4.3`), redirect verification in `kashier-sdk/webhooks` (stays on root `kashier-sdk` + `client.sessions`), or prior optional cross-module guards (`F-11`/`F-08`/`F-06`).
- Re-export internal helpers (`isPlainRecord`, `HEX_64_REGEX`, `HttpClient`, `MerchantCredentials`, `create*Resource`) or add a `default` export.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Official payment vector | `rawBody` with `channel: "online \| e-commerce"`, key `"11111"`, sig `9610477b...` (`string` & `Uint8Array`, padded key, extra `data.hash`) | `verifyPaymentWebhook` -> `true`; `parsePaymentWebhook` -> typed `PaymentWebhookEvent` (exposing `cardToken`/`agreementId`/`card`/`agreement`) | No error expected |
| RFC 3986 special chars | Payment value containing spaces, `\|`, `!'()*`, non-ASCII UTF-8 | Strict RFC 3986 value-only `%20`/`%7C`/`%21`/`%27`/`%28`/`%29`/`%2A` matches `node:crypto` oracle; `+`-encoding fails | `SIGNATURE_MISMATCH` on mismatch |
| Payment guard & malformed inputs | Missing/blank/non-64-hex sig; invalid UTF-8/JSON; non-object; empty/prototype/non-primitive `signatureKeys`; missing default/custom `requiredSignedFields`; blank key or invalid options | `verifyPaymentWebhook` -> `false` (never throws); explicit `requiredSignedFields: []` disables guard | `parsePaymentWebhook` throws `KashierConfigError` (key/options) or `KashierSignatureError` (`MISSING_SIGNATURE`, `INVALID_HEX`, `MALFORMED_PAYLOAD`, `MISSING_SIGNED_FIELDS`, `SIGNATURE_MISMATCH`) with zero secret/sig echo |
| Unsorted raw payout webhook | Single (`merchantTransferId`) & batch (`merchantBatchId`/`batchId`) flat payloads with spaces/special chars in exact `signatureKeys` order | `verifyPayoutWebhook` -> `true`; `parsePayoutWebhook` -> `PayoutWebhookEvent`; sorting or URL-encoding fails HMAC | `verifyPayoutWebhook` -> `false`; `parsePayoutWebhook` throws `KashierConfigError` (blank `transferApiKey`/options) or `KashierSignatureError` (rejects `{ event, data }` with `MALFORMED_PAYLOAD`) |
| Payout finality matrix | `TRANSFERRED` (`openForReturn`: `false`, `true`, omitted, non-boolean), `FAILED`, `PENDING`/`INITIATED`/`IN_TRANSIT`/`PARTIALLY_TRANSFERRED`, unknown/malformed inputs | `isPayoutFinal(x) === getPayoutFinalityStatus(x).isFinal`; `isFinal: true` only for `TRANSFERRED` + `openForReturn === false` (`final_transferred`) or `FAILED` (`final_failed`); fail-closed `returnable_transferred` (`isFinal: false`, `isReturnable: true`) whenever `TRANSFERRED` & `openForReturn !== false` | Never throws (pure synchronous) |
| Unified mixed-endpoint dispatch | Payment envelope, flat payout, ambiguous (both shapes), unrecognized JSON, missing matched key, option overrides | Returns `{ kind: 'payment', event }` or `{ kind: 'payout', event }`; forwards `paymentRequiredSignedFields`/`payoutRequiredSignedFields` strictly | `verifyWebhook` -> `false`; `parseWebhook` throws `KashierConfigError` (missing/blank matched key/options) or `KashierSignatureError` (`UNKNOWN_PAYLOAD_SHAPE` / `MALFORMED_PAYLOAD` / verification codes) |

</intent-contract>

## Code Map

- `src/core/crypto.ts` -- Reuse `HEX_64_REGEX` (L5) and `verifyHmacSha256Hex` (L61); read-only.
- `src/core/errors.ts` -- Reuse `isPlainRecord` (L29), `KashierError` (L181), `KashierConfigError` (L228), `KashierSignatureError` (L290); read-only.
- `src/core/types.ts` -- Type-only re-export `KashierErrorJson` from `src/webhooks/index.ts`; read-only.
- `src/webhooks/types.ts` -- Create frozen constants (`DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`, `PAYMENT_WEBHOOK_EVENTS`, `PAYOUT_WEBHOOK_STATUSES`, `WEBHOOK_SUBSCRIBABLE_EVENTS`), webhook input/option/payload/finality/union types, and operational JSDoc warnings.
- `src/webhooks/payment.ts` -- Create `verifyPaymentWebhook` and `parsePaymentWebhook` with fatal UTF-8 decode, ASCII sort, strict RFC 3986 value-only encoding, and signed-field guard.
- `src/webhooks/payout.ts` -- Create `verifyPayoutWebhook`, `parsePayoutWebhook` (unsorted raw), `getPayoutFinalityStatus`, and `isPayoutFinal`.
- `src/webhooks/dispatch.ts` -- Create unified `verifyWebhook` and `parseWebhook`.
- `src/webhooks/index.ts` -- Create `./webhooks` subpath barrel (`15` runtime values, `20` types; zero `HttpClient`/`src/resources/*`).
- `src/index.ts` -- Re-export `12` new standalone runtime values (`44` total root values) and `19` standalone webhook types.
- `tsdown.config.mjs` -- Expand `entry` to `{ index: 'src/index.ts', webhooks: 'src/webhooks/index.ts' }`.
- `package.json` & `bun.lock` -- Add `exports["./webhooks"]` (`types`-first ESM/CJS), pin `@types/bun` to `"1.4.5"`, sync `bun.lock`.
- `scripts/audit-dist.mjs` -- Extend for `8` `dist/{index,webhooks}.*` files, bare `module.builtinModules`, `process.env`, and transitive `dist/webhooks.*` isolation check.
- `vitest.config.ts` -- Replace exclusive ternary (L7–11) with additive path matching over normalized `process.argv`.
- `.github/workflows/ci.yml` -- Split `bunx --bun vitest run` (L40–41) out of the Node `20`/`22` matrix into a single dedicated Bun job.
- `test/unit/client.test.ts` -- Update root `sdk` export manifest (L489–529) from `32` to `44` values (keep `Object.keys(client)` unchanged at `5` keys).
- `test/unit/webhooks.test.ts` -- Create comprehensive unit + `node:crypto` oracle + subpath export tests.
- `test/runtime/workerd.test.ts` -- Mount all emitted `dist/*.mjs` files (including `dist/webhooks.mjs` and shared chunks) under non-colliding worker entry and add `/smoke-webhooks` route.

## Tasks & Acceptance

**Execution:**
- [x] `src/webhooks/types.ts` -- Define frozen constants, all `19` webhook types (explicit `| undefined`, `0` `any`, `E05` `cardToken`/`agreementId`/`card`/`agreement` fields), and operational JSDoc warnings -- Establishes shared standalone contracts per `contract.yaml`.
- [x] `src/webhooks/payment.ts` -- Implement `parsePaymentWebhook` and `verifyPaymentWebhook` with fatal UTF-8 decode, key trimming, `HEX_64_REGEX`, signed-field presence guard, prototype/primitive checks, ASCII sort, strict RFC 3986 value-only encoding, and constant-time verification -- Delivers `R1`.
- [x] `src/webhooks/payout.ts` -- Implement `parsePayoutWebhook`, `verifyPayoutWebhook` (unsorted raw, default `['status', 'amount', 'merchantId']`, rejects `{ event, data }`), `getPayoutFinalityStatus`, and `isPayoutFinal` -- Delivers `R2` payout verification and finality.
- [x] `src/webhooks/dispatch.ts` & `src/webhooks/index.ts` -- Implement `parseWebhook` and `verifyWebhook` discriminator and create `./webhooks` subpath barrel exporting exact `15` values and `20` types -- Delivers unified dispatch and isolated subpath entry.
- [x] `src/index.ts` & `test/unit/client.test.ts` -- Re-export `12` standalone webhook values (`44` total) and `19` types on root `kashier-sdk`, and update `client.test.ts` root export manifest -- Aligns root entry with `contract.yaml`.
- [x] `tsdown.config.mjs`, `package.json`, `bun.lock` -- Configure dual entry build (`index` + `webhooks`), add `exports["./webhooks"]`, pin `@types/bun` to `"1.4.5"`, and refresh `bun.lock` (`bun install --frozen-lockfile` green) -- Delivers `R4` packaging and `AI-6` pin.
- [x] `scripts/audit-dist.mjs`, `vitest.config.ts`, `.github/workflows/ci.yml` -- Harden dist audit (8 files, `module.builtinModules`, `process.env`, transitive `dist/webhooks.*` isolation, `0` `any`), make Vitest suite selection additive, and move Bun Vitest to a dedicated CI job -- Completes `AI-6` hardening.
- [x] `test/unit/webhooks.test.ts` & `test/runtime/workerd.test.ts` -- Add unit/edge-case/oracle tests covering the full I/O Matrix and subpath export manifest (`15` values), plus Miniflare `workerd` smoke test mounting `dist/webhooks.mjs` + emitted `dist/*.mjs` chunks -- Proves cross-runtime `R1`, `R2`, `R4`.

**Acceptance Criteria:**
- Given raw payment and payout webhooks (including official vector `9610477b...` with `"online | e-commerce"` and `!'()*`, tampered/missing signed fields, unsorted raw payout payloads, mixed-endpoint payloads, and `openForReturn` finality inputs), when offline Vitest runs on both Node 20+ and Bun, then `100%` of tests pass identically, cross-verified against an independent `node:crypto` HMAC-SHA256 oracle with zero raw secret/signature echoing in `KashierConfigError`/`KashierSignatureError` (`message`, `cause`, `toJSON()`).
- Given the dual-entry build and hardened packaging gates, when `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm pack --dry-run`, and `bun install --frozen-lockfile` run, then all exit `0`, `dist/webhooks.{mjs,cjs}` and transitive chunks contain zero `HttpClient`/REST transport code, `0` `node:*`/bare built-in imports, `0` `process.env`, `0` exported `any`, and the packed tarball contains only `dist/`, `package.json`, and `README.md`.
- Given compiled `dist/webhooks.mjs` and emitted shared `dist/*.mjs` chunks mounted in Miniflare (`workerd`), when `npm run test:runtime` executes, then standalone payment (`9610477b...`), payout, unified dispatch, `isPayoutFinal`, and secret non-leakage checks pass alongside existing `index.mjs` runtime smoke tests.
- Given `vitest.config.ts` and `.github/workflows/ci.yml`, when Vitest runs with both `test/runtime` and `test/integration` paths and CI executes, then Vitest includes both directories additively without dropping `test/integration`, and CI runs `bunx --bun vitest run` once in a dedicated job separate from the Node `20`/`22` matrix.

## Implementation Notes

- Extracted private `src/webhooks/shared.ts` (never re-exported from `src/webhooks/index.ts` or `src/index.ts`) so `payment.ts`, `payout.ts`, and `dispatch.ts` share fatal UTF-8 decode, JSON parsing, key trimming, `HEX_64_REGEX` validation, prototype-key/own-primitive checks, and `requiredSignedFields` guards without cycles or double JSON parsing.
- Added `"typesVersions": { "*": { "webhooks": ["./dist/webhooks.d.cts"] } }` in `package.json` alongside `exports["./webhooks"]` so `@arethetypeswrong/cli` (`attw --pack .`) passes `node10` resolution in addition to `node16` (CJS/ESM) and `bundler`, while keeping the tarball restricted to `dist/`, `package.json`, and `README.md`.
- Mounted the Miniflare worker entry in `test/runtime/workerd.test.ts` as `worker.mjs` with all emitted `dist/*.mjs` chunks registered at root and internal test bundles under `internal/` so relative shared-chunk imports from `dist/index.mjs` and `dist/webhooks.mjs` resolve cleanly.

## Plan Change Log

## Review Triage Log

### 2026-11-30 — Review pass
- verdicts: 4 findings — high 0, medium 3, low 1, false 0, maybe-false 0
- findings:
  - `[medium]` `[patch]` `src/webhooks/payment.ts:23-28,73-75` uncaught `URIError` on escaped lone UTF-16 surrogate in signed field — Wrapped `encodeURIComponent(String(value))` in `encodeRfc3986Value` with `try`/`catch` throwing `KashierSignatureError` (`code: 'MALFORMED_PAYLOAD'`) and added lone-surrogate unit tests in `test/unit/webhooks.test.ts` for both payment and unified verifiers.
  - `[medium]` `[patch]` `scripts/audit-dist.mjs:136-164,258,272-278` `sanitizeJs` strips template `${...}` expressions and desyncs on nested braces/strings — Replaced flat template scanning with recursive `sanitizeJsSlice` that strips static template text when `stripStrings` is `true` while recursively sanitizing `${...}` expression bodies with proper nested `{...}`, string, regex, comment, and nested template handling.
  - `[medium]` `[patch]` `scripts/audit-dist.mjs:207-212,265-270,343-357` `SPECIFIER_PATTERNS` misses indented or comment-preceded `import`/`export` statements — Updated static `import`/`export` regexes to anchor with `(?:^|[;{}])\s*` and allow flexible whitespace around `{...}`, `*`, and `from`.
  - `[low]` `[patch]` `scripts/audit-dist.mjs:295` `/\bclass\s+Kashier\b/` misses Rolldown's `var Kashier = class {` output — Updated `Kashier client class` marker regex to `/\b(?:class\s+Kashier|(?:var|let|const)\s+Kashier\s*=\s*class)\b/`.

## Design Notes

- **Strict RFC 3986 payment encoder:** `encodeURIComponent(String(value)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())` applied to values only after ASCII sort `(a, b) => (a < b ? -1 : a > b ? 1 : 0)`. Reject prototype keys (`__proto__`, `constructor`, `prototype`) and non-primitive or inherited values (`!Object.hasOwn(obj, k)`).
- **Shared UTF-8/JSON/signature helpers:** Keep internal shared decode/validate utilities in a small private helper (or within `payment.ts` / `payout.ts` without cycles) so `dispatch.ts` parses raw JSON once to discriminate `{ event, data }` vs. flat top-level `signatureKeys` while preserving exact `KashierConfigError` vs. `KashierSignatureError` precedence.
- **Miniflare `workerd` multi-chunk mounting:** Dual-entry `tsdown` emits shared `dist/*.mjs` chunks imported via relative paths (`./chunk-*.mjs`). In `test/runtime/workerd.test.ts`, mount the worker entry as `worker.mjs` (not `index.mjs`) and register all `dist/*.mjs` files by basename so `./index.mjs`, `./webhooks.mjs`, and their relative shared chunks resolve cleanly without filename collision.
- **Transitive `dist/webhooks.*` isolation check in `scripts/audit-dist.mjs`:** Parse static `import`/`export ... from` and `require(...)` relative specifiers starting from `dist/webhooks.mjs` and `dist/webhooks.cjs`, BFS all reachable chunks, and fail if any reachable file references `HttpClient`, `Kashier` client class, `/v3/payment/`, `/v3/orders/`, `/v2/aggregator/`, `test-api.kashier.io`, or `test-fep.kashier.io`.

## Verification

**Commands:**
- `npm run lint` -- expected: 0 Biome errors/warnings
- `npm run typecheck:build && npm run typecheck` -- expected: 0 TypeScript errors under both configs
- `npm test` -- expected: 100% unit + contract pass on Node 20+
- `bunx --bun vitest run` -- expected: 100% unit + contract pass on Bun
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: all 8 `dist/{index,webhooks}.*` files built, hardened audit passes, 0 `attw`/`publint` errors
- `npm run test:runtime` -- expected: all Miniflare `workerd` smoke tests pass (including `dist/webhooks.mjs`)
- `npm pack --dry-run` -- expected: tarball ships only `dist/`, `package.json`, `README.md`
- `bun install --frozen-lockfile` -- expected: exits 0 with pinned `@types/bun@1.4.5`

**Manual checks (if no CLI):**
- Inspect compiled `dist/webhooks.{mjs,cjs}` and any imported shared `dist/*.{mjs,cjs}` chunks to confirm zero `HttpClient`/REST transport code and zero raw secret/signature strings in serialized `KashierSignatureError` objects.

## Auto Run Result

Status: built

### Summary of Implemented Change
Implemented standalone Kashier webhook verification, payout finality helpers, unified mixed-endpoint dispatch, dual-entry `kashier-sdk/webhooks` ESM/CJS subpath packaging, and Epic 1 deferred `AI-6` audit/Vitest/CI hardening under `src/webhooks/`, root `src/index.ts`, `tsdown.config.mjs`, `package.json`, `bun.lock`, `scripts/audit-dist.mjs`, `vitest.config.ts`, `.github/workflows/ci.yml`, `test/unit/webhooks.test.ts`, `test/unit/client.test.ts`, and `test/runtime/workerd.test.ts`.

### Files Changed
- `src/webhooks/types.ts` — Frozen webhook constants, 19 public webhook/finality/union types (explicit `| undefined`, `E05` `cardToken`/`agreementId`/`card`/`agreement` fields), and operational JSDoc warnings.
- `src/webhooks/shared.ts` — Private UTF-8/JSON decode, API-key trim, `HEX_64_REGEX` validation, prototype/primitive checks, and `requiredSignedFields` guards.
- `src/webhooks/payment.ts` — Constant-time `verifyPaymentWebhook` and `parsePaymentWebhook` with ASCII sort, strict RFC 3986 value-only encoding, lone-surrogate guard, and ignored `data.hash`.
- `src/webhooks/payout.ts` — Constant-time `verifyPayoutWebhook` and `parsePayoutWebhook` (unsorted raw `signatureKeys`, rejects `{ event, data }`), plus pure fail-closed `getPayoutFinalityStatus` and `isPayoutFinal`.
- `src/webhooks/dispatch.ts` — Unified mixed-endpoint `verifyWebhook` and `parseWebhook` discriminating payment vs. payout shapes with strict option forwarding.
- `src/webhooks/index.ts` — Isolated `./webhooks` subpath barrel exporting 15 runtime values and 20 types with zero `HttpClient`/`Kashier`/`src/resources/*` imports.
- `src/index.ts` — Re-exports 12 new standalone webhook runtime values (44 total root values) and 19 standalone webhook types.
- `tsdown.config.mjs` — Dual-entry build emitting paired ESM/CJS `.mjs`/`.cjs`/`.d.mts`/`.d.cts` for `index` and `webhooks`.
- `package.json` & `bun.lock` — Added `exports["./webhooks"]` and `typesVersions` (`node10` support), pinned `@types/bun` to `"1.4.5"`, and synced lockfile.
- `scripts/audit-dist.mjs` — Hardened static dist audit for 8 entry artifacts, `module.builtinModules`, `process.env`, recursive template-literal JS sanitization, transitive `dist/webhooks.*` isolation, and 0 exported `any`.
- `vitest.config.ts` — Additive suite path matching across `test/{unit,contract,runtime,integration}`.
- `.github/workflows/ci.yml` — Split Bun Vitest into a dedicated `unit-and-contract-bun` job separate from the Node `20`/`22` matrix (`unit-and-contract-node`).
- `test/unit/client.test.ts` — Updated root `sdk` export manifest from 32 to 44 values (leaving `Object.keys(client)` at 5 keys).
- `test/unit/webhooks.test.ts` — Full unit, edge-case, `node:crypto` oracle, lone-surrogate, finality matrix, unified dispatch, and 15-value subpath manifest suite.
- `test/runtime/workerd.test.ts` — Mounted `worker.mjs` with all emitted `dist/*.mjs` chunks and added `/smoke-webhooks` verifying `dist/webhooks.mjs` inside Miniflare `workerd`.

### Review Findings Breakdown
- **Patches applied (4):**
  - `[medium]` `src/webhooks/payment.ts` — Caught `URIError` on lone UTF-16 surrogates in `encodeRfc3986Value` and mapped to `KashierSignatureError` (`code: 'MALFORMED_PAYLOAD'`), with covering unit tests.
  - `[medium]` `scripts/audit-dist.mjs` — Replaced flat template scanning in `sanitizeJs` with recursive `sanitizeJsSlice` preserving `${...}` interpolations and nested braces/strings/templates.
  - `[medium]` `scripts/audit-dist.mjs` — Fixed `SPECIFIER_PATTERNS` static `import`/`export` anchor to `(?:^|[;{}])\s*` with flexible whitespace around `{...}`/`*`/`from`.
  - `[low]` `scripts/audit-dist.mjs` — Updated `Kashier client class` forbidden marker to match both `class Kashier` and Rolldown's `var Kashier = class`.
- **Items deferred:** 0
- **Rejected findings:** 0

### Follow-Up Review Recommendation
- `followup_review_recommended: true` (patched counts by verdict: `high: 0`, `medium: 3`, `low: 1`).
- **Specific unverified risk:** The recursive JS/template-literal lexer (`sanitizeJsSlice`) rewritten during the patch pass in `scripts/audit-dist.mjs` has not yet been inspected by a post-patch review lens for edge cases in minified/compiled JS lexing (e.g., tagged templates or division-vs-regex transitions after `}`).

### Verification Performed
- `npm run lint` (`biome check .`): passed (58 files, 0 issues).
- `npm run typecheck:build && npm run typecheck`: passed (0 errors under both `tsconfig.build.json` and `tsconfig.json`).
- `npm test` (Node 20+): 15/15 test files, 179/179 tests passed.
- `bunx --bun vitest run` (Bun 1.4.5): 15/15 test files, 179/179 tests passed.
- `npm run build && npm run audit:dist && npm run verify:pack`: all 8 `dist/{index,webhooks}.*` entry files emitted; `audit:dist` passed (4 transitive webhook files checked); `attw --pack .` 8/8 green (`node10`, `node16` CJS/ESM, `bundler`); `publint` passed (`All good!`).
- `npm run test:runtime`: 5/5 Miniflare `workerd` tests passed (including `dist/webhooks.mjs` `/smoke-webhooks`).
- `npm pack --dry-run`: verified tarball ships strictly `dist/`, `package.json`, and `README.md` (18 files).
- `bun install --frozen-lockfile`: exited 0 with pinned `@types/bun@1.4.5`.
- `npx vitest list --filesOnly test/runtime test/integration`: confirmed additive discovery of both `test/runtime/workerd.test.ts` and `test/integration/*.test.ts`.
- Manual inspection of `dist/webhooks.{mjs,cjs}` and emitted `dist/webhooks-*.mjs` shared chunk confirmed zero `HttpClient`/REST transport runtime code (only JSDoc comments mention `/v2/webhooks`).

### Residual Risks
- `scripts/audit-dist.mjs` `sanitizeJsSlice` was rewritten during review patching and warrants a quick post-patch review pass if further audit rules are added.
- Client-bound `client.webhooks` attachment and `/v2/webhooks` management routes remain out of scope for Story `4.1` and are delivered in Story `4.2`.
