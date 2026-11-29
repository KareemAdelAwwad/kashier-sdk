---
title: 'Core Kashier client, Web Crypto signing, error hierarchy, and base types'
type: feature
ticket: 1
created: '2026-11-29'
status: built
baseline_revision: '631dfeca29f70aa303af38b53eb4773543392145'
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

**Problem:** The repo is a bare Bun starter (`index.ts`, leaked `typescript` peerDependency, global Bun/JSX `tsconfig.json`, narrow `.env` ignores) with no SDK client, Web Crypto signing, error hierarchy, or shared domain types.

**Approach:** Establish the strict Web-Standard TypeScript/Vitest/Biome workspace baseline and implement Story 1's isolated `Kashier` client core, fail-fast credential validation, async Web Crypto HMAC-SHA256 & `Kashier-Hash` signers, 12-class 8-shape secret-redacted error hierarchy, and shared base types with `"NA"` sentinel helpers—verified on Node 20+ and Bun.

## Boundaries & Constraints

**Always:**
- Preserve `"name": "kashier-sdk"`, `"type": "module"`, existing strict TS flags (`strict`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`), plus `exactOptionalPropertyTypes: true` (`| undefined` on all optionals).
- Enforce zero runtime deps, zero `node:*` imports, zero module-level mutable state, zero default singleton export, and zero `process.env` reads in `src/`.
- Scope `tsconfig.build.json` strictly to `src/` with `lib: ["ES2022", "DOM"]` and `"types": []`.
- Trim credentials before validation/prefix checks; scrub secrets (canonical keys + literal client secrets) before error field extraction; never leak raw secrets in `KashierConfigError`, `toJSON()`, or custom inspect.
- Match `contract.yaml` `public_exports` exactly with zero `any` in exported types.

**Never:**
- Build dual-host `HttpClient` execution, retries/backoff, telemetry firing, HTTP `200` pass-through, `tsdown`, `attw`/`publint`, Miniflare `workerd`, `test/integration/`, or `.github/workflows/ci.yml` (ticket `1.2`).
- Build `scripts/probe-sandbox.ts` or live sandbox fixtures (ticket `1.3`).
- Build `kashier-sdk/webhooks` (`E04`) or resource wrappers (`E02`–`E06`), import `bun:test`, or alter git history.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Concurrent clients | `'test'` (`ksk_test_`/legacy) & `'live'` (`ksk_live_`/legacy) with surrounding whitespace, optional `timeoutMs`/`maxRetries`/`fetch`/telemetry hooks | Trimmed private `#credentials`; isolated `mode`, `merchantId`, frozen bound `crypto`; zero shared state or enumerable secrets | None |
| Invalid config | Missing/blank `merchantId`/`secretKey`/`paymentApiKey`, empty `transferApiKey`, bad `mode`, `ksk_test_` in `'live'` or `ksk_live_` in `'test'`, bad `timeoutMs` (`<=0`/non-finite) or `maxRetries` (`<0`/non-int) | Fails fast in constructor | Throws `KashierConfigError` without echoing secrets |
| `Kashier-Hash` & official vector | `mid-0-1`, `99`, `"20"`, `EGP`, `11111`; optional `customerReference`; `"20"` vs `"20.00"`; 3DS `/?payment={mid}.{orderId}`; tokenization `/?tokenization={mid}.{custRef}` | Exact `606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec`; distinct `"20"` vs `"20.00"`; `.{customerReference}` when set | Throws `KashierConfigError` on non-string/blank `amount` or blank required/`customerReference` |
| Constant-time HMAC verify | `string`/`Uint8Array` payloads; valid 64-hex, wrong length, non-hex, `null`, `undefined`, mismatch | `true` only on constant-time `crypto.subtle.verify` match; `false` otherwise | Never throws |
| 8-shape errors & 12 classes | All 8 Kashier envelopes, non-JSON HTML/text, unmapped status (`405`), `429` w/ `Retry-After` (delta & HTTP-date), plus `Config`/`Network`/`Timeout`/`Signature` | Maps `401`/`403`→`Auth`, `400`/`422`→`Validation`, `404`→`NotFound`, `409`→`Conflict`, `429`→`RateLimit` (`retryAfterMs`), `5xx`→`Server`, else `Api`; precedence `messages.en`→`message`→`error`→`more_info[0].message`→statusText; query-free `endpoint` | All extend `KashierError` w/ exact `name` & redacted `toJSON()` |
| Eager redaction | Headers/bodies w/ `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, `api-key`, `Kashier-Hash` (any case/sep) + literal secret text | Replaced with `[REDACTED]` before extracting fields; applied in `toJSON()`, `JSON.stringify()`, and `Symbol.for('nodejs.util.inspect.custom')` | Zero `node:*`; circular-safe |
| Sentinels & base types | `'NA'`, `null`, `undefined`, concrete values; `ChargeCurrency` | `isNotApplicableSentinel('NA')` narrows to `'NA'`; `normalizeSentinel` maps `'NA'`/`null`/`undefined`→`undefined`, preserves values; `ChargeCurrency` = `'EGP' \| 'USD' \| 'GBP' \| 'EUR'` | TS rejects invalid currencies |

</frozen-after-approval>

## Code Map

- `package.json`, `.gitignore`, `index.ts` -- Starter manifest/ignores/placeholder; clean `module`/`peerDependencies`, add `engines.node >=20`, `sideEffects: false`, `files: ["dist"]`, pinned devDeps (`typescript@7.0.2`, `vitest@5.1.2`, `@biomejs/biome@2.6.9`, `@types/node@26.6.11`, `@types/bun`), scripts, `.env*` + `!.env.example`; delete `index.ts`.
- `tsconfig.json`, `tsconfig.build.json`, `biome.json`, `vitest.config.ts` -- Clean workspace TS config (`exactOptionalPropertyTypes: true`, no `jsx`/`allowJs`); add strict Web-Standard `tsconfig.build.json` (`src/` only, `lib: ["ES2022", "DOM"]`, `types: []`), Biome, and Vitest configs.
- `src/types/common.ts`, `src/core/types.ts` -- Base domain unions, `"NA"` sentinel helpers, and public/internal config, telemetry, hash, and `MerchantCredentials` types (per `contract.yaml`).
- `src/core/errors.ts` -- 12-class `KashierError` hierarchy, `redactHeaders`, `redactObject`, `parseRetryAfterMs`, `normalizeApiError`.
- `src/core/crypto.ts` -- Web Crypto `hmacSha256Hex`, `verifyHmacSha256Hex`, `createOrderHash`, `create3dsResumeHash`, `createTokenizationHash`.
- `src/core/auth.ts`, `src/client.ts`, `src/index.ts` -- `validateConfig`, isolated `Kashier` class (`#credentials`, `#config`, readonly `mode`/`merchantId`/`crypto`), and root exports.
- `test/unit/*.test.ts`, `test/contract/error-envelopes.test.ts` -- Offline Vitest suites covering every matrix row.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `.gitignore`, `index.ts`, `tsconfig.json`, `tsconfig.build.json`, `biome.json`, `vitest.config.ts` -- Clean starter files, configure Web-Standard build TS, Biome, and Vitest, run `bun install` -- Sets up baseline (R7).
- [x] `src/types/common.ts`, `src/core/types.ts` -- Implement shared types, `"NA"` sentinels, and `exactOptionalPropertyTypes`-safe interfaces -- Delivers R1/R6 contracts.
- [x] `src/core/errors.ts` -- Implement 12 error classes, canonical+literal redactors, Node-free custom inspect, `Retry-After` parser, and 8-shape `normalizeApiError` -- Delivers R4/AD-4/AD-12.
- [x] `src/core/crypto.ts` -- Implement Web Crypto HMAC-SHA256 and `Kashier-Hash` builders with runtime guards -- Delivers R3/AD-6.
- [x] `src/core/auth.ts`, `src/client.ts`, `src/index.ts` -- Implement `validateConfig`, isolated `Kashier` client, and exact `contract.yaml` root exports -- Delivers R1/AD-1/AD-2/AD-11.
- [x] `test/unit/{client,crypto,errors,sentinels}.test.ts`, `test/contract/error-envelopes.test.ts` -- Unit and contract tests for all I/O matrix scenarios and redaction/isolation guarantees -- Verifies R1, R3, R4, R6, R7 on Node 20+ and Bun.

**Acceptance Criteria:**
- Given `tsconfig.build.json`, `tsconfig.json`, and `biome.json`, when build typecheck, workspace typecheck, and Biome check run, then all exit 0 with zero `node:*` imports, zero `process.env` reads, and zero runtime deps in `src/` and `package.json`.
- Given the offline Vitest suites, when run via `npx vitest run` (Node 20+) and `bunx --bun vitest run` (Bun), then 100% of tests pass identically on both runtimes.
- Given `.gitignore`, when checking `git check-ignore`, then `.env`, `.env.test`, and `.env.sandbox` are ignored while `.env.example` is not.

## Implementation Notes

- Implemented all 6 tasks per plan (`package.json`, `tsconfig.build.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `.gitignore`, `src/*`, `test/*`) with `vitest.config.ts` using `pool: 'threads'` so Vitest 5.1.2 runs identically on both Node 20+ and Bun 1.4.5.
- Patched both `quick` review findings in `src/core/errors.ts` (redacting `options.moreInfo` in `KashierApiError` constructor and checking `Number.isFinite(ms)` after multiplying by `1000` in `parseRetryAfterMs`) and re-verified all checks green.

## Plan Change Log

## Review Triage Log

### Pass 1 (`quick`) — high: 0, medium: 1, low: 1, false: 0, maybe-false: 0

- `src/core/errors.ts` (`KashierApiError` constructor `moreInfo`) | verdict: `medium` | route: `patch` | evidence: `KashierApiError` is publicly exported and redacts `options.rawBody` via `redactObject`, but assigns `this.moreInfo = options.moreInfo` unredacted, allowing sensitive keys in `moreInfo` to leak via `toJSON()` and custom inspect on direct construction. Action: redact `options.moreInfo` with `redactObject` in `KashierApiError` constructor and add a unit test.
- `src/core/errors.ts` (`parseRetryAfterMs` overflow) | verdict: `low` | route: `patch` | evidence: `Number.isFinite(seconds)` is checked before multiplying by `1000`, so a 307-digit numeric `Retry-After` string (`1e307`) overflows `seconds * 1000` to `Infinity` instead of `undefined`. Direct 1-line correction (`const ms = Number(trimmed) * 1000; return Number.isFinite(ms) && ms >= 0 ? ms : undefined;`) + unit test.

## Design Notes

- **Story `1.2` seam:** `Kashier` keeps `#credentials: Readonly<MerchantCredentials>` and `#config: Readonly<ResolvedClientConfig>` (timeout, retries, `fetch`, hooks) in ES private fields so ticket `1.2` wires `#http` directly without breaking public API or leaking secrets.
- **Eager redaction (`AD-12`):** `normalizeApiError` scrubs `rawBody` (normalized key `key.toLowerCase().replace(/[-_]/g, '')` + literal secret string replacement) *before* extracting `message`, `messages`, `moreInfo`, `code`, and `cause`.
- **Node-free inspect:** Use `const INSPECT_CUSTOM = Symbol.for('nodejs.util.inspect.custom')` returning `this.toJSON()`. Serialize non-string `Error` causes in `toJSON()` via scrubbed `cause.message` so `KashierErrorJson.cause` stays `string | undefined`.
- **Empty Web Crypto key:** `verifyHmacSha256Hex` returns `false` on `secret.length === 0`; `hmacSha256Hex` throws `KashierConfigError` on `secret.length === 0`; `create*Hash` throws `KashierConfigError` on blank (`trim() === ''`) secrets or required fields without echoing values.

## Verification

**Commands:**
- `bun run typecheck:build` (`tsc -p tsconfig.build.json --noEmit`) -- expected: exit 0
- `bun run typecheck` (`tsc --noEmit`) -- expected: exit 0
- `bun run lint` (`biome check .`) -- expected: exit 0
- `npx vitest run` -- expected: exit 0, 100% pass on Node 20+
- `bunx --bun vitest run` -- expected: exit 0, identical pass on Bun
- `git check-ignore -v .env .env.test .env.sandbox .env.example` -- expected: `.env*` ignored, `.env.example` not ignored

**Manual checks:**
- Audit `src/` and exports for zero `node:*`, zero `process.env`, zero `any`, and zero raw secret leaks across `Object.keys`, `JSON.stringify`, `util.inspect`, and `KashierConfigError`.
- Confirm `tsconfig.build.json` rejects a temporary `node:crypto` import or `Bun` global reference (then revert).
