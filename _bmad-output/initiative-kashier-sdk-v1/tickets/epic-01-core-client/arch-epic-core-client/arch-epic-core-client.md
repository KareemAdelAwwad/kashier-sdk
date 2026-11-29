---
title: "Epic 01: Core Client, Transport & Security Primitives — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-11-29"
updated: "2026-11-29"
sources:
  - "../epic-01-core-client.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
---

# Epic 01: Core Client, Transport & Security Primitives — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, and binding spine decisions (`AD-1`–`AD-10`)
- [Codebase grounding](#codebase-grounding) — Audit of live Bun-starter files and concrete cleanup targets
- [Story seam contracts](#story-seam-contracts) — Core interfaces across client config, transport, crypto, errors, telemetry, shared base types, packaging, and sandbox probes (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — Request execution, retry/backoff, timeout, error normalization, and telemetry isolation sequence
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-11`–`AD-15`) verified against OKRs and invariants
- [Stack](#stack) — Single dev-only type dependency delta over the parent spine
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index registration, `AD-9` staging note, and details deferred to `bmad-build`
- [Open questions](#open-questions) — Unsettled external observations owned by the `E01` sandbox probe

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-01-core-client.md`](../epic-01-core-client.md) (no `prd-epic` needed; all `E01` behavior and verification criteria are settled in the Initiative PRD and Architecture Spine)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Phase 0 API research: [`research-kashier-payment-gateway-api.md`](../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` and `UJ-2` in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) Miniflare smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass (`606a8a13...` owned by `E01`), all `8` Kashier error envelopes normalized, and all `5` sandbox probes (`OQ-1`–`OQ-5`) resolved (or documented as account-gated/union-typed) before v1.0 wire-type freeze.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent spine decisions (inherited read-only from [Invariants and decisions](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions)):**
- **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy & 8-shape normalizer (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Async constant-time Web Crypto & `Kashier-Hash` (`AD-6`)**, **Safe `GET`-only retries, timeouts & protected auth headers (`AD-7`)**, **Optional redacted telemetry hooks (`AD-8`)**, **Dual ESM/CJS packaging & Web-Standard build config (`AD-9`)**, and **Pre-freeze sandbox probe gate & recorded contract fixtures (`AD-10`)**.

## Codebase grounding

Direct inspection of the live repository shows a freshly initialized Bun starter with **no `src/`, `test/`, `scripts/`, `tsdown.config.ts`, `biome.json`, or GitHub Actions workflows** yet:

| Live Repo File | Observed Current State | Required `E01` Change |
| :--- | :--- | :--- |
| [`package.json`](../../../../../package.json) | `"name": "kashier-sdk"`, `"type": "module"`, `"module": "index.ts"`, `"scripts": { "typecheck": "bun check" }`, `"devDependencies": { "@types/bun": "latest" }`, `"peerDependencies": { "typescript": "^7" }` | Remove `"module": "index.ts"` and `peerDependencies`; add `"engines": { "node": ">=20" }`, `"files": ["dist"]`, conditional `"exports"` (`"."` with `"types"`-first `"import"`/`.mjs` and `"require"`/`.cjs`), `"sideEffects": false`, pinned `devDependencies`, and CI/test/build scripts (`build`, `typecheck`, `lint`, `test`, `test:runtime`, `test:integration`, `verify:pack`). |
| [`tsconfig.json`](../../../../../tsconfig.json) | Enables `strict`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, but sets `lib: ["ESNext"]`, `jsx: "react-jsx"`, `allowJs: true`, and global `"types": ["bun"]` | Remove `jsx` and `allowJs`; enable `exactOptionalPropertyTypes: true`; keep workspace `tsconfig.json` scoped to dev/test/scripts (`src/`, `test/`, `scripts/`, `tsdown.config.ts`) and split out a strict Web-Standard-only `tsconfig.build.json` (`src/` only, `lib: ["ES2022", "DOM"]`, `"types": []`). |
| [`index.ts`](../../../../../index.ts) | Single placeholder line `console.log("Hello via Bun!");` | Delete starter file; replace with `src/index.ts` and `src/client.ts` per the parent spine directory scaffold. |
| [`.gitignore`](../../../../../.gitignore) | Ignores `node_modules`, `dist`, `*.tgz`, `coverage`, `*.tsbuildinfo`, and only `.env` + `.env.*.local` (leaving `.env.test` / `.env.sandbox` unignored) | Add `.env*` with `!.env.example` so local sandbox/probe env files can never be committed accidentally (`INV-5`), while keeping `test/contract/fixtures/` tracked. |
| [`README.md`](../../../../../README.md) | Single heading `# kashier-sdk` | Keep out of scope for `E01` core contracts beyond optional verified install/test commands during build. |

## Story seam contracts

The canonical machine-readable contract for all internal and public `E01` seams consumed by `E01` stories and sibling epics (`E02`–`E06`) lives beside this document in [`contract.yaml`](./contract.yaml) (including the full `public_exports` manifest, `MerchantCredentials` type, constructor signatures, `exactOptionalPropertyTypes: true` rules, and telemetry event types).

### Internal & Public Seam Map

| Module (`src/`) | Public vs. Internal | Responsibility & Key Seams (Canonical Spec in [`contract.yaml`](./contract.yaml)) | Consumed By |
| :--- | :---: | :--- | :--- |
| `src/client.ts` | Public | Instantiable `Kashier` class holding private `#credentials` and `#http` (never publicly exposed); trims and validates credentials + `ksk_test_`/`ksk_live_` prefix vs. `mode` on construction; exposes read-only `mode`, `merchantId`, and bound `crypto` hash helpers; injects `#http` / `#credentials` privately into resource constructors (`E02`–`E06`) without shipping dead stubs. | Consumers, `E02`–`E06` |
| `src/core/http.ts` | Internal | `HttpClient.request<T>(spec)` resolving `api`/`fep` base URL by `mode`, normalizing headers via Web Standard `Headers` (`Accept` + `Content-Type: application/json`), stripping runtime `undefined` query params, delegating header/hash construction to `auth.ts`, composing per-attempt timeout with caller `signal` (Node 20.0+ compatible), running full-jitter `GET`-only retries with capped `Retry-After`, handling `204`/empty and `text` responses, returning HTTP `2xx` declines intact, and invoking swallowed-error telemetry hooks. | `E02`, `E03`, `E04`, `E05`, `E06` |
| `src/core/auth.ts` | Internal | Credential validator (`validateConfig`, trimming before prefix check and never echoing secrets in `KashierConfigError`) and `buildRequestHeaders()` supporting all 5 auth modes (`secretKey`, `secretAndApiKey`, `kashierHash`, `secretAndHash`, `none`), deleting case-insensitive protected caller headers (`authorization`, `api-key`, `kashier-hash`) before writing SDK auth headers. | `src/client.ts`, `src/core/http.ts` |
| `src/core/crypto.ts` | Public + Internal | Pure Web Crypto (`crypto.subtle`) standalone functions `hmacSha256Hex`, constant-time `verifyHmacSha256Hex` (with strict `/^[0-9a-fA-F]{64}$/` regex guard), and `Kashier-Hash` builders (`createOrderHash`, `create3dsResumeHash`, `createTokenizationHash`) enforcing runtime `string` amounts. Verified against official vector `606a8a13...`. | Consumers, `src/core/auth.ts`, `E02`, `E04`, `E05` |
| `src/core/errors.ts` | Public + Internal | 12-class `KashierError` hierarchy (`KashierError` → `Config`, `Network`, `Timeout` with `isCallerAbort`, `Signature`, `Api` → `Auth`, `Validation`, `NotFound`, `Conflict`, `RateLimit`, `Server`), 8-shape `normalizeApiError()`, `redactHeaders()`, `redactObject()` (matching `[-_]`-stripped lowercase keys), eager credential scrubbing *before* field extraction, `toJSON()`, and `[Symbol.for('nodejs.util.inspect.custom')]`. | Consumers, `src/core/http.ts`, `E02`–`E06` |
| `src/core/types.ts` & `src/types/common.ts` | Public + Internal | `KashierConfig`, `KashierMode`, `HostRole`, `RequestOptions`, telemetry event interfaces, `ChargeCurrency` (`'EGP' \| 'USD' \| 'GBP' \| 'EUR'`), base `TransactionStatus`/`OrderStatus`/`ReconciliationStatus` unions, and `"NA"` sentinel helpers (`isNotApplicableSentinel`, `normalizeSentinel`). | Consumers, `E02`–`E06` |
| `src/index.ts` | Public root | Root package entry (`"."`) exporting the exact manifest in [`contract.yaml`](./contract.yaml) (`Kashier`, error classes, standalone crypto/hash functions, shared base types, and `"NA"` sentinel helpers). Zero `any` in generated `.d.mts`/`.d.cts`. | All consumers |
| `scripts/probe-sandbox.ts` | Dev-only | Tarball-excluded sandbox probe runner importing `src/core/*` utilities directly, reading `KASHIER_TEST_*` env vars, executing `OQ-1`–`OQ-5` in `mode: 'test'`, scrubbing keys/values + MIDs, and writing sanitized JSON fixtures + `probe-summary.json` under `test/contract/fixtures/`. | `E01` verification, `E02`, `E03`, `E05` |

### Packaging, CI & Test Harness Seams

- **Dual ESM/CJS output (`tsdown.config.ts`):** Builds `src/index.ts` into `dist/index.mjs`, `dist/index.cjs`, `dist/index.d.mts`, `dist/index.d.cts`, and sourcemaps with zero `node:*` imports.
- **Automated CI pipeline (`.github/workflows/ci.yml`):** Runs 5 gates on push and PR: (1) `biome check` + `tsc -p tsconfig.build.json --noEmit` + `tsc --noEmit`; (2) `vitest run test/unit test/contract` on both **Node 20+** and **Bun**; (3) `tsdown` build + static zero-`node:*` & zero-exported-`any` audit on `dist/`; (4) `attw --pack .` + `publint`; (5) Miniflare (`workerd`) smoke test (`test/runtime/`) exercising `new Kashier(...)`, `createOrderHash` / `verifyHmacSha256Hex` over Web Crypto, and mocked `fetch` request/error normalization (with `kashier-sdk/webhooks` added in `E04` per `AD-14`).
- **Opt-in sandbox harness (`test/integration/`):** Gated strictly on `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, and `KASHIER_TEST_PAYMENT_API_KEY`; skips cleanly with zero failures when env vars are unset.

## Component and state flows

The core transport pipeline enforces dual-host routing, protected auth header injection, Node 20.0+ compatible composed timeout/abort handling, `GET`-only bounded full-jitter retries, HTTP `2xx` pass-through, 8-shape secret-redacted error normalization, and swallowed-error telemetry hooks:

```mermaid
sequenceDiagram
  participant Caller as Resource / Consumer
  participant HTTP as HttpClient
  participant Auth as AuthHeaderBuilder & Crypto
  participant Hook as Telemetry Hooks
  participant Net as fetch (Web Standard / Custom)
  participant Err as ErrorNormalizer & Redactor

  Caller->>HTTP: request(spec) [host, path, auth, hash?, query?, options?]
  HTTP->>HTTP: Validate options (timeoutMs/maxRetries), resolve host URL, strip undefined query keys
  HTTP->>Auth: buildRequestHeaders(auth, hash?, options.headers)
  Auth-->>HTTP: Normalized Headers (protected auth headers written last)

  loop attempt = 0 .. effectiveMaxRetries (GET: config.maxRetries, mutations: 0 unless per-call override)
    HTTP->>Hook: try { onRequest(redactedMeta) } catch {}
    HTTP->>HTTP: Compose per-attempt timeoutMs + caller options.signal
    HTTP->>Net: fetch(url, { method, headers, body, signal })
    alt Network reject or Abort/Timeout
      Net--xHTTP: Error
      HTTP->>Err: Classify KashierTimeoutError (isCallerAbort) or KashierNetworkError
      HTTP->>Hook: try { onError(redactedMeta) } catch {}
      alt Retryable (network error or per-attempt timeout + attempts remain + caller not aborted)
        HTTP->>HTTP: Abort-aware full-jitter sleep (250ms..5000ms)
      else Exhausted or non-retryable
        HTTP-->>Caller: throw KashierTimeoutError / KashierNetworkError
      end
    else HTTP 2xx Response (including business declines & 204 empty)
      Net-->>HTTP: Response (res.ok === true)
      HTTP->>Hook: try { onResponse(redactedMeta) } catch {}
      HTTP-->>Caller: Return parsed JSON / text (or undefined on 204/empty) directly
    else HTTP Non-2xx Response (!res.ok)
      Net-->>HTTP: Response (4xx / 5xx)
      HTTP->>Err: Scrub rawBody first, then normalizeApiError(status, body, endpoint)
      Err-->>HTTP: Typed KashierApiError subclass (eagerly redacted)
      HTTP->>Hook: try { onError(redactedMeta) } catch {}
      alt Retryable (429/5xx + attempts remain + caller not aborted)
        HTTP->>HTTP: Wait min(Retry-After, 30000ms) on 429/503 or full-jitter backoff
      else Exhausted or non-retryable (400/401/403/404/409/422 or effectiveMaxRetries exhausted)
        HTTP-->>Caller: throw KashierApiError subclass
      end
    end
  end
```

### Key Failure & Edge-Case Rules
- **Caller abort vs. per-attempt timeout:** When `options.signal` aborts before `timeoutMs`, immediately exit without retrying (even for `GET`), cancel any active backoff timer, and throw `KashierTimeoutError` with `isCallerAbort: true`. When `timeoutMs` fires on an attempt (and `options.signal` is not aborted), treat it as retryable whenever attempts remain (`GET` defaults to `2` retries; mutations default to `0`, retrying timeouts only if the caller explicitly passed per-call `options.maxRetries > 0`).
- **Node 20.0+ signal composition:** Use `AbortSignal.any([timeoutSignal, callerSignal])` when available, falling back to a lightweight `AbortController` listener helper so Node `20.0.0`–`20.2.x` works without bumping `engines.node` above `>=20`.
- **Empty `204` / non-JSON responses:** HTTP `204` or zero-length `2xx` responses return `undefined` (as `T`) without calling `JSON.parse`. When `responseType` is `'json'` and a non-empty `2xx` body fails `JSON.parse`, throw `KashierApiError` with `httpStatus`, `endpoint`, scrubbed `rawBody`, and the `SyntaxError` as `cause`. On non-2xx HTML/text bodies (e.g., `502`/`504`), `normalizeApiError()` falls back to HTTP status text with the scrubbed text snippet in `rawBody`.
- **Async telemetry hooks:** `HttpClient` invokes `onRequest` / `onResponse` / `onError` (`attempt` 0-based, query-free `path`, per-attempt `durationMs`, zero headers/bodies) inside `try { Promise.resolve(hook(event)).catch(() => {}); } catch {}` so neither synchronous throws nor rejected Promises can fail or stall a payment call.

## Invariants and decisions

*(Continuing above the parent Architecture Spine's highest ID `AD-10`; parent `AD-1`–`AD-10` remain binding read-only.)*

### AD-11 — Fail-Fast Credential Validation & Declarative Request-Time Hash Generation `[ADOPTED]`
- **Binds:** `E01`, `E02`, `E05`
- **Prevents:** Late runtime surprises from missing core credentials, whitespace bypassing the `ksk_test_`/`ksk_live_` guard, resource modules hand-building `Kashier-Hash` outside `HttpClient`, or caller `options.headers` overriding SDK auth headers.
- **Rule:** `new Kashier(config)` trims string credentials **before** validating non-empty `merchantId`, `secretKey`, `paymentApiKey`, optional `transferApiKey`, and `ksk_test_`/`ksk_live_` vs. `mode` (`'test' | 'live'`), throwing `KashierConfigError` without ever echoing raw credential values. For `kashierHash` and `secretAndHash` endpoints, `HttpClient.request()` accepts a declarative `hash: KashierHashSpec` (`order` | `3ds` | `tokenization`) and computes `Kashier-Hash` internally after stripping protected caller headers from a normalized `Headers` object.
- **Why:** Keeps every auth header 100% SDK-managed and protected (`AD-7`) while catching bad tenant config at instantiation (`INV-1`, `OKR-1`).

### AD-12 — Eager Secret Scrubbing & Node-Free Custom Inspect on `KashierError` `[ADOPTED]`
- **Binds:** `E01` (enforced across `E02`–`E06`)
- **Prevents:** Credential leaks via echoed `rawBody` error payloads, snake_case/hyphenated header keys, `console.log`/Pino/Sentry object serialization, or `node:util` imports breaking Cloudflare Workers (`workerd`).
- **Rule:** `ErrorNormalizer` normalizes keys via `key.toLowerCase().replace(/[-_]/g, '')` to redact `authorization`, `apikey`, `kashierhash`, `secretkey`, `paymentapikey`, and `transferapikey` recursively **and** replaces literal occurrences of the client instance's own `secretKey`, `paymentApiKey`, and `transferApiKey` across `rawBody` **before** extracting `message`, `messages`, `moreInfo`, `code`, and `cause`. `KashierError` defines both `toJSON()` and `[Symbol.for('nodejs.util.inspect.custom')]()` (zero `node:*` imports) returning the redacted `KashierErrorJson` snapshot.
- **Why:** Closes structured-logging, extracted-field, and raw-echo leakage paths (`INV-5`) without violating zero-`node:*` compatibility (`INV-2`, `OKR-2`).

### AD-13 — Bounded Full-Jitter `GET` Backoff & Capped `Retry-After` `[ADOPTED]`
- **Binds:** `E01`
- **Prevents:** Unbounded waits from hostile/malformed `Retry-After` headers, synchronized retry storms across multi-tenant servers, inconsistent retry behavior on timeouts, or leaked timers when callers abort requests.
- **Rule:** Retryable failures (network errors, per-attempt `timeoutMs` expirations when `options.signal` is not aborted, `429`, and `5xx`) use full-jitter exponential backoff (`delayMs = Math.random() * Math.min(maxDelayMs, baseDelayMs * 2 ** attempt)`) with `baseDelayMs = 250` and `maxDelayMs = 5_000`. Valid `Retry-After` headers on `429` or `503` (delta-seconds or HTTP-date) are parsed raw onto `KashierRateLimitError.retryAfterMs` and honored for sleep up to a hard cap of `30_000` ms. Effective retries default to `config.maxRetries` (`2`) for `GET` and `0` for mutations (retrying mutations only when an explicit per-call `options.maxRetries > 0` is passed); invalid `timeoutMs`/`maxRetries` throw `KashierConfigError` pre-flight. Every backoff delay listens to `options.signal`, canceling its timer immediately on abort.
- **Why:** Keeps retry latency bounded for serverless/edge callers while strictly preserving `GET`-only default retry safety (`AD-7`, `INV-4`, `OKR-1`).

### AD-14 — Root-Only Package Entry in `E01` with Subpath Readiness for `E04` `[ADOPTED]`
- **Binds:** `E01`, `E04`
- **Prevents:** Publishing an empty or misleading `kashier-sdk/webhooks` subpath before `E04` delivers real webhook verifiers, or leaking `bun`/`node` ambient types into published `.d.mts`/`.d.cts`.
- **Rule:** `E01` configures `tsdown.config.ts` and `package.json` `exports` for the root `"."` entry (`src/index.ts` → `dist/index.mjs`, `dist/index.cjs`, paired `.d.mts`/`.d.cts`), deferring the `"./webhooks"` export entry until `E04` implements `src/webhooks/index.ts`. `tsconfig.build.json` restricts `src/` strictly to `lib: ["ES2022", "DOM"]`, `"types": []`, `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, and `verbatimModuleSyntax: true`, while `tsconfig.json` isolates `@types/node` and `@types/bun` to `test/`, `scripts/`, and build configs.
- **Why:** Exercises the full `tsdown` + `attw --pack .` + `publint` + Miniflare `workerd` verification gates in `E01` (`INV-2`, `INV-6`, `OKR-2`) without shipping stub subpaths.

### AD-15 — Sanitized Sandbox Probe Fixtures & Summary Contract (`OQ-1`–`OQ-5`) `[ADOPTED]`
- **Binds:** `E01` (writes), `E02`, `E03`, `E05` (consume)
- **Prevents:** Committing merchant credentials into `test/contract/fixtures/` or producing unparseable probe notes that cannot drive offline contract tests.
- **Rule:** `scripts/probe-sandbox.ts` imports `src/core/*` helpers directly, loads credentials solely from `KASHIER_TEST_MERCHANT_ID`, `KASHIER_TEST_SECRET_KEY`, `KASHIER_TEST_PAYMENT_API_KEY` (and optional `KASHIER_TEST_TRANSFER_API_KEY`), forces `mode: 'test'`, probes `OQ-1`–`OQ-5` sequentially against `test-api.kashier.io` and `test-fep.kashier.io`, runs every response through `redactObject`/`redactHeaders`, literal credential scrubbing, and MID masking (`MID-TEST-REDACTED`), and writes deterministic fixtures (`oq-1-*.json`..`oq-5-*.json`) plus `probe-summary.json` (`status: 'verified' | 'account_gated' | 'unsupported'`, `hosts: ('api' | 'fep')[]`) under `test/contract/fixtures/`.
- **Why:** Produces repeatable, secret-free fixtures that directly unlock wire-type freeze for `E02`, `E03`, and `E05` (`AD-10`, `INV-5`, `OKR-3`).

## Stack

Inherits the pinned stack from [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#stack) unchanged (`0` runtime dependencies, `engines.node >= 20.0.0`), adding one dev-only type package scoped strictly to `tsconfig.json` (excluded from `tsconfig.build.json` and `src/`):

*(Verified via `https://registry.npmjs.org/@types/node/latest` on `2026-11-29`.)*

| Name | Version | Role & Scope |
| :--- | :--- | :--- |
| **@types/node** | `26.6.11` (`devDependencies` only) | Dev/test type definitions for `test/`, `scripts/probe-sandbox.ts`, and `tsdown.config.ts` (`tsconfig.json` only — never loaded in `tsconfig.build.json`; runtime target floor remains Node `>=20.0.0`). |

## Spine impact and deferred

### Parent Architecture Spine Updates
- **Contract index registration:** Registered the `E01` row in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#contract-index) (`Core Transport, Auth, Crypto & Error Contracts`) as `Active`, pointing to `../tickets/epic-01-core-client/arch-epic-core-client/contract.yaml`.
- **No parent `AD-n` conflicts:** `AD-11`–`AD-15` refine `E01` seams strictly inside `AD-1`–`AD-10`. Note that `AD-14` stages `AD-9`'s two v1.0 entry points incrementally (root `"."` in `E01`, `"./webhooks"` added in `E04`) so v1.0 still publishes both entries without shipping a stub subpath during `E01`.

### Deferred to `bmad-build` (Per-Story Implementation Details)
- Exact internal helper decomposition inside `src/core/http.ts`, `src/core/errors.ts`, and `scripts/probe-sandbox.ts`.
- Specific Biome formatting rules (`biome.json`), Vitest config (`vitest.config.ts`), and GitHub Actions workflow caching syntax (`.github/workflows/ci.yml`).
- Individual unit/contract test file naming and mock-`fetch` helper ergonomics under `test/unit/`, `test/contract/`, `test/runtime/`, and `test/integration/`.

## Open questions

- **Operational probe findings (`OQ-1`–`OQ-5` & live `Retry-After` / error-body nuances):** Settled empirically when running `scripts/probe-sandbox.ts` in `E01` (`AD-10`, `AD-15`); any account-gated endpoint unavailable in standard test mode is documented in `test/contract/fixtures/probe-summary.json` with Kashier-support confirmation or safe union typing (`OKR-3`). Owner: `E01` sandbox probe story before `E02`–`E05` wire-type freeze.
