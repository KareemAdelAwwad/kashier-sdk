---
title: 'Constant-time redirect callback verification and cross-runtime package gates'
type: feature
ticket: 2
created: '2026-11-29'
status: built
baseline_revision: '1306a5baa9a4ffb20a7b848cbdabf6504de7f16c'
route: full
route_source: auto
risk: high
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

**Problem:** Story `2.1` delivered Payment Sessions v3 CRUD/status and iframe contracts, but consumers still lack constant-time redirect callback signature verification (`verifyRedirectSignature`/`parseRedirectParams`) and full dual ESM/CJS packaging + Cloudflare Workers (`workerd`) verification for the completed Epic 02 surface.

**Approach:** Extend `src/resources/sessions.ts` and `src/index.ts` with `REDIRECT_SIGNATURE_FIELDS`, redirect types, and standalone + `client.sessions`-bound `verifyRedirectSignature`/`parseRedirectParams` built on `verifyHmacSha256Hex`, then verify the full Epic 02 package offline across Node 20+, Bun, `tsdown`/`audit:dist`/`attw`/`publint`, and Miniflare (`workerd`).

## Boundaries & Constraints

**Always:**
- Enforce fail-closed constant-time async Web Crypto verification (`INV-3`, `AD-6`, `AD-18`): delegate HMAC comparison to `verifyHmacSha256Hex` in `src/core/crypto.ts`, build the fixed non-alphabetical 10-field canonical body (`REDIRECT_SIGNATURE_FIELDS`) using raw decoded values with absent (`undefined`/`null`) coerced to literal `'null'` and explicit `""` preserved verbatim, exclude `mode`/`signature`/custom params, and reject duplicate occurrences of any signed field or `signature`.
- Reject blank/whitespace-only `paymentApiKey` explicitly (since `verifyHmacSha256Hex` checks only `length === 0`) and never echo `paymentApiKey` in `KashierConfigError` or `KashierSignatureError` messages, `cause`, or `toJSON()`.
- Document the mobile wallet redirect `orderId` UUID mismatch (`windegp/wind-cloudflare#64`) in JSDoc on `verifyRedirectSignature`, `parseRedirectParams`, `VerifiedRedirectParams`, and `VerifiedRedirectParams.orderId`, advising matching on `merchantOrderId` and reconciling via `client.sessions.getStatus(sessionId)` or `epic-03-orders-reconciliation`.
- Preserve `exactOptionalPropertyTypes: true` (`| undefined` on optional fields), zero `any` in exported `.d.mts`/`.d.cts`, zero `HttpClient`/`MerchantCredentials` type leakage, zero `node:*` imports, and zero `process.env` reads in `src/` and `dist/`.

**Never:**
- Do not change Story `2.1`'s `client.sessions.create`, `list`, `getStatus`, or iframe `postMessage` behavior, Epic 01's `src/core/crypto.ts` or `src/core/errors.ts`, or the root-only package export layout (`package.json` `exports`).
- Do not implement Story `2.3` scope (opt-in live sandbox integration tests / `OQ-E02-1`) or `epic-04-webhooks` (`kashier-sdk/webhooks` subpath and webhook verifiers).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Valid redirect across all 6 input formats | Full `https://` URL, relative `/path?query` (with/without `#fragment`), raw query string (with/without leading `?` or `#fragment`), `URL`, `URLSearchParams`, `Record`; vectors with absent fields, explicit `""`, URL-encoded values, extra `mode` & custom merchant params (including duplicate custom params) | Canonical body joins `REDIRECT_SIGNATURE_FIELDS` as `k=v` (`undefined`/`null` → `'null'`, `""` preserved); `verifyRedirectSignature` resolves `true`; `parseRedirectParams` resolves `VerifiedRedirectParams` (absent fields `undefined`, `signature` string) for both root and `client.sessions` bound calls | No error expected |
| Blank / non-string `paymentApiKey` | `''`, `'   '`, or non-string key on standalone calls | `verifyRedirectSignature` resolves `false` | `parseRedirectParams` throws `KashierConfigError` without echoing key |
| Malformed URL / non-object / duplicate signed key | Unparseable URL containing `://`; non-string/non-object input (`null`, array, primitive); duplicate occurrence of any of the 10 signed fields or `signature` in query string, `URLSearchParams`, or array-valued `Record`; non-string value on a signed field in `Record` | `verifyRedirectSignature` resolves `false` | `parseRedirectParams` throws `KashierSignatureError` with `code: 'MALFORMED_PAYLOAD'` |
| Missing or blank `signature` | `signature` absent, `null`, `''`, or whitespace-only | `verifyRedirectSignature` resolves `false` | `parseRedirectParams` throws `KashierSignatureError` with `code: 'MISSING_SIGNATURE'` |
| Malformed hex `signature` | Non-64-char or non-hex `signature` (length 63/65, `'z'.repeat(64)`) | `verifyRedirectSignature` resolves `false` | `parseRedirectParams` throws `KashierSignatureError` with `code: 'INVALID_HEX'` |
| Tampered field / wrong key / 1-nibble flip | Valid 64-char hex (lower or upper) that fails `verifyHmacSha256Hex` | `verifyRedirectSignature` resolves `false` | `parseRedirectParams` throws `KashierSignatureError` with `code: 'SIGNATURE_MISMATCH'` (no key leak in message/`toJSON()`) |
| `workerd` runtime smoke | Built `dist/index.mjs` loaded in Miniflare (`workerd`) | `client.sessions` (`create`, `list`, `getStatus` via injected `fetch`) and bound + standalone `verifyRedirectSignature`/`parseRedirectParams` execute cleanly on Web Crypto | Tampered/missing signatures fail closed without leaking `paymentApiKey` |

</frozen-after-approval>

## Code Map

- `src/resources/sessions.ts` (L430–457, L826–903) -- Add `REDIRECT_SIGNATURE_FIELDS`, `RedirectSignatureField`, `RedirectCallbackInput`, `VerifiedRedirectParams`, standalone `verifyRedirectSignature`, `parseRedirectParams`, and attach bound versions to `SessionsResource` / `Object.freeze<SessionsResource>(...)` using `credentials.paymentApiKey`. Do not modify existing `create`/`list`/`getStatus`/iframe logic.
- `src/core/crypto.ts` (L5, L61–83) -- Reuse `verifyHmacSha256Hex`; note it checks `secret.length === 0` (not trimmed), so guard blank `paymentApiKey` in `sessions.ts`. Do not modify.
- `src/core/errors.ts` (L221–233, L290–306) -- Reuse `KashierConfigError` and `KashierSignatureError(message, { code })`; note `KashierSignatureError` does not scrub `paymentApiKey`, so never embed key values in error strings or `cause`. Do not modify.
- `src/index.ts` (L37–78) -- Add the 3 remaining values (`REDIRECT_SIGNATURE_FIELDS`, `verifyRedirectSignature`, `parseRedirectParams` → 26 total) and 3 types (`RedirectSignatureField`, `RedirectCallbackInput`, `VerifiedRedirectParams`).
- `test/unit/client.test.ts` (L123–124, L380–408) -- Update `Object.keys(client.sessions)` (5 methods) and root `Object.keys(sdk)` (26 exports).
- `test/runtime/workerd.test.ts` (L45–298) -- Extend Miniflare worker with a `/smoke-sessions` route importing exclusively from compiled `./kashier-sdk.mjs`.
- `tsdown.config.mjs` & `package.json` -- Existing dual ESM/CJS build, `audit:dist`, `verify:pack`, and `test:runtime` scripts. Do not modify unless a real packaging issue surfaces.

## Tasks & Acceptance

**Execution:**
- [x] `src/resources/sessions.ts` -- Implement `REDIRECT_SIGNATURE_FIELDS`, `RedirectSignatureField`, `RedirectCallbackInput`, `VerifiedRedirectParams`, standalone `verifyRedirectSignature`/`parseRedirectParams` (canonical 10-field extraction, HPP duplicate-key defense, blank-key guard, `verifyHmacSha256Hex` delegation, structured `KashierSignatureError` codes, wallet `orderId` JSDoc), and bind both methods on `SessionsResource` -- Delivers R4 without altering Story 2.1 methods.
- [x] `src/index.ts` & `test/unit/client.test.ts` -- Export the 3 new values and 3 types from root `src/index.ts` and update `client.test.ts` manifests (`client.sessions` 5 keys, root `sdk` 26 keys) -- Completes `contract.yaml` `public_exports_delta`.
- [x] `test/unit/redirect-signature.test.ts` -- Unit-test all I/O Matrix rows (6 input formats, absent → `'null'` vs `""`, URL-encoded values, excluded `mode`/custom params, bound vs standalone parity, independent Node `node:crypto` HMAC cross-check vector, uppercase hex, and all fail-closed error codes + secret non-leakage) -- Verifies R4 across Node 20+ and Bun.
- [x] `test/runtime/workerd.test.ts` -- Add `/smoke-sessions` Miniflare `workerd` test exercising `client.sessions` (`create`, `list`, `getStatus` with injected `fetch`) and bound + standalone `verifyRedirectSignature`/`parseRedirectParams` from built `dist/index.mjs` -- Verifies R5 Cloudflare Workers gate.

**Acceptance Criteria:**
- Given valid and invalid redirect callbacks across all 6 input formats, when standalone and `client.sessions`-bound `verifyRedirectSignature`/`parseRedirectParams` run on Node 20+ and Bun, then valid vectors (including absent fields coerced to `'null'`, explicit `""`, and excluded `mode`/custom params) match independent HMAC-SHA256 digests and invalid inputs fail closed with exact `KashierSignatureError` codes and zero `paymentApiKey` leakage.
- Given the built dual ESM/CJS package, when `npm test`, `bunx --bun vitest run`, `typecheck:build`, `typecheck`, `lint`, `build`, `audit:dist`, `verify:pack`, and `test:runtime` execute, then all suites and packaging audits pass with 0 errors, 0 `node:*` imports, 0 exported `any`, 0 internal type leaks in `.d.mts`/`.d.cts`, and green `workerd` session + redirect smoke checks.

## Implementation Notes

- Delivered standalone and `client.sessions`-bound `verifyRedirectSignature` / `parseRedirectParams`, `REDIRECT_SIGNATURE_FIELDS`, and redirect types in `src/resources/sessions.ts` and `src/index.ts`, with unit tests (`test/unit/redirect-signature.test.ts`, `test/unit/client.test.ts`) and `/smoke-sessions` Miniflare `workerd` coverage (`test/runtime/workerd.test.ts`).
- Fixed Windows `cmd.exe` quote escaping (`\x22`) in `package.json` `scripts["audit:dist"]` so `npm run audit:dist` runs identically across Windows and POSIX shells.
- Verified 102/102 offline tests on Node 20+ and Bun, `typecheck:build`, `typecheck`, `lint`, `build`, `audit:dist`, `verify:pack` (`attw` + `publint`), 3/3 `workerd` smoke tests, and manual inspection of `dist/index.d.mts` & `dist/index.d.cts` (0 `any`, 0 internal type leaks, `d.mts == d.cts`).

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — Verdicts: 0 high, 0 medium, 0 low, 0 false, 0 maybe-false

No unmet acceptance criteria, broken rules, or bugs reported.

## Design Notes

- **String input classification (`contract.yaml:364-367`):** Treat string input as a full URL (`new URL(input)`) when `'://'` appears before any `'?'`, `'#'`, or `'='` (catching unparseable URLs like `'http://[bad'` while allowing relative `/path?next=https://x` or raw query strings whose values contain `'://'`); strip `#fragment` before parsing relative paths (`startsWith('/')`) or raw query strings (strip single leading `'?'`).
- **Strict key lookup & HPP defense:** Read `REDIRECT_SIGNATURE_FIELDS` and `'signature'` via `searchParams.getAll(key)` (or `Object.prototype.hasOwnProperty.call` on plain `Record` inputs to avoid prototype keys like `toString`/`constructor`), failing closed (`MALFORMED_PAYLOAD`) if any signed key or `'signature'` has `length > 1` or a non-string value.
- **Exact `VerifiedRedirectParams` typing:** Declare the 11 optional fields (`paymentStatus`..`currency`, `mode`) as `readonly <field>?: string | undefined` (compatible with `exactOptionalPropertyTypes: true`) and set each key only when present in the callback, while keeping `readonly signature: string` required.

## Verification

**Commands:**
- `npm test` -- expected: 100% offline unit + contract suite passes on Node 20+
- `bunx --bun vitest run` -- expected: 100% offline unit + contract suite passes identically on Bun
- `npm run typecheck:build` -- expected: 0 errors under `tsconfig.build.json`
- `npm run typecheck` -- expected: 0 errors across workspace
- `npm run lint` -- expected: 0 Biome errors
- `npm run build && npm run audit:dist && npm run verify:pack` -- expected: dual ESM/CJS build succeeds, 0 `node:*` imports, 0 exported `any`, 0 runtime deps, 0 `attw`/`publint` errors
- `npm run test:runtime` -- expected: Miniflare `workerd` smoke suite passes including `/smoke-sessions`

**Manual checks (high-risk check):**
- Inspect generated `dist/index.d.mts` and `dist/index.d.cts` to confirm zero `any`, zero `HttpClient`/`MerchantCredentials` leakage, and `| undefined` on optional properties.
- Cross-check one canonical 10-field redirect vector (with absent fields coerced to `'null'` and `mode`/`signature` excluded) against an independent `node:crypto` `createHmac('sha256', ...)` digest.
