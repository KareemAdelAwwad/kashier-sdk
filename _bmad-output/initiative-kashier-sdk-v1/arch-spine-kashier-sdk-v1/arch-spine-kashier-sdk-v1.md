---
title: "Kashier TypeScript SDK v1 — Architecture Spine"
template: arch-spine
label: "Architecture Spine"
version: 1.0.0
category: delivery
status: final
created: "2026-11-29"
updated: "2026-11-29"
sources:
  - "../initiative-kashier-sdk-v1.md"
  - "../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
---

# Kashier TypeScript SDK v1 — Architecture Spine

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants) — Initiative links, inherited OKR bounds, INV-1–INV-6, and brownfield starter cleanup
- [Coupling radar](#coupling-radar) — Cross-cutting patterns swept from E01–E06 PRD seed notes
- [Design paradigm and boundaries](#design-paradigm-and-boundaries) — Layered SDK architecture, dependency direction, tenant isolation, and telemetry hooks
- [Invariants and decisions](#invariants-and-decisions) — Enforceable `AD-1`–`AD-10` architectural contracts verified against OKRs and invariants
- [Consistency conventions](#consistency-conventions) — Cross-epic naming, formatting, query-string, error, and testing defaults
- [Stack](#stack) — Verified runtime, build, lint, and package-validation versions
- [Structural seed and operations](#structural-seed-and-operations) — CI/release pipeline, verification gates, directory scaffold, and core entity ERD
- [Contract index](#contract-index) — Pointer table for child `arch-epic` contracts
- [Capability map](#capability-map) — Mapping `E01`–`E06` to modules and governing `AD-n` rules
- [Explicitly deferred decisions](#explicitly-deferred-decisions) — Choices intentionally left to child `arch-epic` designs or v1.1+
- [Open questions](#open-questions) — Inherited sandbox-probe contracts awaiting `E01` resolution

## Context and inherited invariants

**Driving artifacts:**
- Initiative container: [`initiative-kashier-sdk-v1.md`](../initiative-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Phase 0 API research: [`research-kashier-payment-gateway-api.md`](../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md)

**Inherited OKR bounds (from [OKRs](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` (SaaS billing) and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` unit + contract tests pass on Node 20+ & Bun, `0` `node:*` imports, `0` `attw`/`publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass, all `8` error shapes normalized, and all `5` sandbox probes resolved (or confirmed/union-typed where account-gated) before `v1.0` freeze; `Good` = Passable + test-mode E2E sandbox suite green.

**Inherited hard invariants (from [Invariants](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Inherited shared nouns (from [Shared nouns and seams](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#shared-nouns-and-seams)):** Merchant Credentials, Payment Session, Order, Transaction, Card Token, Billing Agreement, Webhook Event, Payment Link, Customer, Kashier Error.

**Live repository audit (ratified & corrected from current repo files):**
- [`package.json`](../../../package.json) already sets `"name": "kashier-sdk"` and `"type": "module"`, but ships Bun-init `"peerDependencies": { "typescript": "^7" }` and `"module": "index.ts"` — `E01` replaces these with `typescript` in `devDependencies` only, `"engines": { "node": ">=20" }`, and explicit conditional `exports`.
- [`tsconfig.json`](../../../tsconfig.json) already enables `strict`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`, and `noImplicitOverride`, but injects `"types": ["bun"]` and `"jsx": "react-jsx"` globally — `E01` splits build/typecheck config so `src/` compiles strictly against Web Standard globals (`ES2022` + `DOM`/`Fetch`/`WebCrypto`) with zero Bun-only or Node-only ambient types.

## Coupling radar

Sweeping all `Saved for this epic:` notes across `E01`–`E06` in [`prd-kashier-sdk-v1.md`](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#epic-map) surfaces **7 cross-cutting seams** that every epic shares:

| Cross-Cutting Signal | Epics Coupled | Why It Must Be Locked Here |
| :--- | :--- | :--- |
| **Per-operation dual-host routing (`api` vs. `fep`)** | `E01`, `E02`, `E03`, `E04`, `E05`, `E06` | `33/41` `/v3` endpoints use `api.kashier.io` while `8` use `fep.kashier.io`; inferring host from `/v2` vs. `/v3` breaks `E03` and `E05`. |
| **4-credential / 5-header-combo auth matrix** | `E01`, `E02`, `E03`, `E04`, `E05`, `E06` | Raw `Authorization` (no `Bearer`), `Authorization` + `api-key` (`E02`), `Kashier-Hash` (`E05`), public unauthenticated (`E06`), plus `ksk_test_`/`ksk_live_` prefix guard allowing legacy unprefixed keys. |
| **4 incompatible HMAC-SHA256 schemes on one Web Crypto core** | `E01`, `E02`, `E04`, `E05` | `E01` owns constant-time `crypto.subtle` + `Kashier-Hash`; `E02` owns redirect `'null'` verification; `E04` owns sorted RFC 3986 payment webhooks & unsorted raw payout webhooks (`transferApiKey`). |
| **8+ error shapes & strict query-string validation** | `E01`–`E06` | Every resource call must normalize all 8 Kashier error envelopes into one typed `KashierError` hierarchy (`AD-4`), strip `undefined` query keys (Kashier `400`s unknown params), and redact all secrets (`INV-5`). |
| **Safe retry policy & reconciliation-first resilience** | `E01`, `E03`, `E04`, `E05` | No `Idempotency-Key` exists on Kashier; `E01` enforces `GET`-only default retries (`INV-4`), while `E03` exposes `reconcilation` + `UNKNOWN` safety checks. |
| **Raw-faithful wire types + companion helpers (`OQ-6`)** | `E02`, `E03`, `E06` | All epics encountering wire typos (`reconcilation`, `minimunInstallmentAmount`) or `"NA"` sentinels must follow one consistent raw-faithful + helper convention (`AD-5`). |
| **Dual ESM/CJS & subpath exports (`kashier-sdk/webhooks`)** | `E01`, `E04` | Edge webhook handlers import `kashier-sdk/webhooks` without pulling full REST resource modules; `tsdown` entry layout and `package.json` `exports` must prevent cross-layer circular imports. |

## Design paradigm and boundaries

**Paradigm:** **Layered, stateless-by-default Resource-Facade SDK** (modeled on `stripe-node`'s class-per-resource client ergonomics with pure Web Standard internals).

- **Layer 1 — Public Entry & Resource Facades (`src/index.ts`, `src/client.ts`, `src/resources/*`, `src/webhooks/*`):** Thin, strongly typed resource classes (`client.sessions`, `client.orders`, `client.tokens`, `client.webhooks`, `client.paymentLinks`, `client.customers`, `client.reference`) plus standalone tree-shakeable verification exports under `kashier-sdk/webhooks`. Resources own endpoint paths, host tags, auth modes, and domain helpers — never raw `fetch` or `crypto.subtle` calls.
- **Layer 2 — Internal Core Substrate (`src/core/*`):** `HttpClient` (dual-host URL resolution, timeout via `AbortSignal.timeout`, safe `GET`-only retry loop, redacted lifecycle hooks), `AuthHeaderBuilder` (mode-vs-prefix guard + header strategy), `KashierCrypto` (`crypto.subtle` HMAC-SHA256 sign/verify + strict hex codec), and `ErrorNormalizer` (8-shape HTTP error parser + redaction).
- **Layer 3 — Web Standard Runtime Platform:** Global `fetch`, `crypto.subtle`, `TextEncoder`, `AbortSignal`, `URL` / `URLSearchParams` (for REST query strings only — **never** for payment webhook HMAC signing!).

**Multi-tenant & telemetry backbone:**
- Each `new Kashier(config)` freezes its resolved `MerchantCredentials`, `HttpClient`, and optional lifecycle hooks (`onRequest`, `onResponse`, `onError`) inside private instance fields (`#http`, `#config`) — zero module singletons, zero `process.env` reads (`INV-1`).
- Lifecycle hooks receive redacted request metadata (`method`, `hostRole`, `path`, `attempt`, `durationMs`, `httpStatus`, `errorClass`) so multi-tenant SaaS apps (`UJ-1`, `UJ-2`) can wire Pino/Sentry/Axiom logging and directly prove `OKR-1` without the SDK shipping a logger dependency.

```mermaid
flowchart TD
  Consumer["Consuming App (Bun / Node 20+ / Cloudflare Workers)"]
  RootEntry["Entry: kashier-sdk (Kashier Client + Errors + Redirect Verifier + Types)"]
  WebhookEntry["Subpath: kashier-sdk/webhooks (Standalone Webhook Verifiers — E04)"]
  Resources["Resources (sessions + redirect E02, orders E03, webhooks E04, tokens E05, links/customers/ref E06)"]
  WebhookVerify["Webhook Verifiers (payment RFC3986, payout raw, unified dispatcher — E04)"]
  CoreHTTP["Core: HttpClient + AuthBuilder + ErrorNormalizer (E01)"]
  CoreCrypto["Core: KashierCrypto (crypto.subtle + strict hex — E01)"]
  Platform["Web Standards (fetch, crypto.subtle, TextEncoder, AbortSignal)"]

  Consumer --> RootEntry
  Consumer --> WebhookEntry
  RootEntry --> Resources
  RootEntry --> WebhookVerify
  WebhookEntry --> WebhookVerify
  Resources --> CoreHTTP
  Resources --> CoreCrypto
  WebhookVerify --> CoreCrypto
  CoreHTTP --> CoreCrypto
  CoreHTTP --> Platform
  CoreCrypto --> Platform
```

## Invariants and decisions

### AD-1 — Instantiable, Zero-Global-State Multi-Tenant Client `[ADOPTED]`
- **Binds:** `all`
- **Prevents:** Cross-tenant credential leakage, hidden `process.env` coupling, or singleton reconfiguration races in multi-tenant SaaS servers (`UJ-2`).
- **Rule:** Every API call runs through an explicitly instantiated `new Kashier(config)` holding frozen private credentials and transport state; no module-level mutable config, no default singleton export, and no `process.env` access anywhere under `src/`.
- **Why:** Allows one Bun/Elysia or Next.js server to hold concurrent platform and tenant BYOK clients safely.
- **Checks:** Directly enforces `INV-1`; satisfies `OKR-1` Passable (`0` custom multi-tenant glue).

### AD-2 — Explicit Per-Operation Host & Auth Metadata Table
- **Binds:** `all`
- **Prevents:** Misrouting `/v3/*` requests to `fep.kashier.io` (33 of 41 `/v3` ops live on `api.kashier.io`), prepending `Bearer ` to `Authorization`, or forgetting `api-key` on `POST /v3/payment/sessions`.
- **Rule:** Every internal `http.request(spec)` call declares explicit `host: 'api' | 'fep'` and `auth: 'secretKey' | 'secretAndApiKey' | 'kashierHash' | 'secretAndHash' | 'none'`. `Authorization` sends the raw `secretKey` verbatim (never `Bearer`). Constructor rejects explicit `ksk_test_` keys in `'live'` mode and `ksk_live_` keys in `'test'` mode via `KashierConfigError`, while permitting legacy unprefixed Secret Keys.
- **Why:** Decouples URL path prefixes (`/v2`, `/v3`, `/merchant`) from Kashier's host and header matrix.
- **Checks:** Satisfies `OKR-3` wire fidelity and prevents silent cross-mode failures (`INV-1`).

### AD-3 — Pure Web Standard Internals & Injectable `fetch` `[ADOPTED]`
- **Binds:** `all`
- **Prevents:** Bundler/runtime crashes on Cloudflare Workers or Bun caused by `node:crypto`, `node:https`, or third-party HTTP libraries (`axios`/`undici`).
- **Rule:** `src/` must contain `0` external runtime dependencies and `0` `node:*` imports, using solely Web Standard `fetch`, `crypto.subtle`, `TextEncoder`, and `AbortSignal`. `KashierConfig` accepts an optional `fetch?: typeof globalThis.fetch` override for static IPv4 egress proxies (serverless/edge) and deterministic test mocks.
- **Why:** Delivers single-bundle Node 20+, Bun, and Cloudflare Workers support without maintaining split `.node`/`.worker` builds.
- **Checks:** Enforces `INV-2`; clears `OKR-2` Passable (`0` `node:*` imports) and `Good` (`workerd` smoke suite).

### AD-4 — Throwing Typed `KashierError` Hierarchy & 8-Shape Envelope Normalizer `[ADOPTED]`
- **Binds:** `all`
- **Prevents:** Inconsistent error-return conventions across epics (`{ data, error }` vs. throwing), accidental throws on HTTP `200` business declines, and unhandled crashes from Kashier's 8+ non-uniform JSON error bodies.
- **Rule:** All resource methods return typed domain payloads directly and throw subclasses of `KashierError` **strictly on transport/signature failures or non-2xx HTTP responses (`!res.ok`)**: `KashierConfigError`, `KashierNetworkError`, `KashierTimeoutError`, `KashierSignatureError`, and `KashierApiError` → `KashierAuthError` [401/403], `KashierValidationError` [400/422], `KashierNotFoundError` [404], `KashierConflictError` [409], `KashierRateLimitError` [429], `KashierServerError` [5xx]. HTTP `200` business-level outcomes (such as declined payments in `GET /v3/payment/orders`, `status: "FAILURE"` inside a 200 payload, or wallet `PENDING`) **always return the typed payload** — never thrown as exceptions — so callers inspect `status`, `transactionResponseCode`, and `reconcilation` explicitly. `ErrorNormalizer` extracts human messages in precedence order: `messages?.en` → `message` → `error` (string or `error.message`/`explanation`/`cause`) → `more_info?.[0]?.message` → HTTP status text, attaching `httpStatus`, `code`, `cause`, `messages`, `moreInfo`, `endpoint`, and `rawBody`. Custom `toJSON()` / inspect hooks always redact `secretKey`, `paymentApiKey`, `transferApiKey`, `Authorization`, and `api-key`.
- **Why:** Gives `stripe-node`-familiar ergonomics while shielding callers from Kashier's inconsistent error schemas, HTTP 200 decline semantics, and credential leaks.
- **Checks:** Enforces `INV-5`; clears `OKR-3` Passable (all `8` error shapes normalized).

### AD-5 — Raw-Faithful Wire Types + Explicit Companion Helpers (Resolves PRD `OQ-6`) `[ADOPTED]`
- **Binds:** `E02`, `E03`, `E06`
- **Prevents:** Builders in `E02`, `E03`, and `E06` inventing conflicting response-renaming layers, double-nesting `.data.data`, or silently breaking 1:1 Kashier support payloads.
- **Rule:** Resource methods preserve exact Kashier wire keys on returned domain objects (including `reconcilation`, `minimunInstallmentAmount`, and `"NA"` sentinels) with prominent JSDoc warnings — never silently mutating or proxying response properties at runtime. For single-record endpoints wrapped in pure transport envelopes (`{ message, data }` or `{ body }`), resource methods unwrap the outer transport wrapper to return the typed domain record directly; for paginated list endpoints, resource methods preserve the list+pagination envelope (`{ data, pagination }` / `{ body, ... }`) without double-nesting. Ergonomic interpretation lives in pure, explicitly typed companion helpers (`orders.isSafeToRetry(order)`, `orders.getReconciliationStatus(order)`, `isNotApplicableSentinel(val)` / `normalizeSentinel(val)`).
- **Why:** Zero serialization surprises, zero runtime cloning overhead, and exact 1:1 traceability when debugging responses with Kashier support.
- **Checks:** Clears `OKR-1` (clean DX without brittle magic), `OKR-3` (`reconcilation` + `UNKNOWN` safety), and `INV-6` (strict typing).

### AD-6 — Async Constant-Time Web Crypto, Isolated Canonicalizers & Verification Semantics
- **Binds:** `E01`, `E02`, `E04`, `E05`
- **Prevents:** Timing side-channels, `timingSafeEqual` length-throw crashes, `URLSearchParams` `+` encoding bugs, `E02`/`E04` module ownership clashes, or inconsistent boolean-vs-throw verification signatures.
- **Rule:** All signing and verification functions are `async`, built on `crypto.subtle.importKey` + `crypto.subtle.sign`/`verify("HMAC", "SHA-256")` with strict hex regex (`/^[0-9a-fA-F]{64}$/`) validation before byte decoding. Verification APIs follow a strict two-tier naming contract: `verify*` functions return `Promise<boolean>` (returning `false` on bad hex, missing header, or mismatch), while `parse*` / `assert*` / `verifyAndParse` functions throw `KashierSignatureError` (on invalid signature, malformed JSON, or missing required `signatureKeys` fields). Webhook verifiers accept raw `string | Uint8Array` payloads plus `signature: string | null | undefined`. Ownership across the four canonicalizers is partitioned strictly:
  1. `E01` (`src/core/crypto.ts`): low-level Web Crypto HMAC engine + `Kashier-Hash` literal-dot request signer (`order`, `3ds`, `tokenization`), accepting strictly `string` for `amount` so `"20"` vs. `"20.00"` never silently drifts.
  2. `E02` (`src/resources/sessions.ts`, exported on root `kashier-sdk` and `client.sessions`): fixed 10-field redirect verifier coercing absent fields to literal `'null'`.
  3. `E04` (`src/webhooks/*`, exported on `kashier-sdk/webhooks` and `client.webhooks`): payment webhook verifier (sorted `data.signatureKeys` + strict RFC 3986 value-only `%20`/`%7C` escaping `!'()*` + mandatory signed-field presence guard for `status`, `amount`, `currency`, `merchantOrderId`), payout webhook verifier (`transferApiKey`, unsorted, unencoded `signatureKeys`), and unified mixed-endpoint dispatcher.
- **Why:** Isolates Kashier's four incompatible HMAC specs cleanly with zero ownership overlap between `E02` and `E04`.
- **Checks:** Enforces `INV-3`; clears `OKR-3` Passable (`100%` official vectors verified) and `OKR-2` (`workerd` Web Crypto).

### AD-7 — Safe `GET`-Only Retries, Configurable Timeouts & Protected Auth Headers
- **Binds:** `E01`, `E03`, `E05`
- **Prevents:** Double-charging customers on timeout/`5xx` responses, sending undocumented headers rejected by Kashier, or silently clobbering SDK auth headers via per-request overrides.
- **Rule:** `HttpClient` applies a default per-attempt timeout (`timeoutMs`, default `15_000` ms via `AbortSignal.timeout` composed with any caller `AbortSignal`) and exponential backoff with full jitter (`config.maxRetries`, default `2`) **strictly for `GET` requests** on network failures, `429` (honoring `Retry-After` if present), and `5xx`. Instance-level `config.maxRetries` **never** applies to `POST`/`PUT`/`DELETE` mutations; mutating calls default to `0` retries (retrying only if the caller passes an explicit per-call `options.maxRetries > 0`) and **never** emit a fabricated `Idempotency-Key` header. SDK-managed auth headers (`Authorization`, `api-key`, `Kashier-Hash`) are applied after merging `options.headers` and cannot be overwritten by caller overrides.
- **Why:** Kashier has no server-side `Idempotency-Key` and leaves ambiguous failures in `INITIATED`/`UNKNOWN`.
- **Checks:** Enforces `INV-4`; protects `OKR-1` Good (`0` double-charge incidents).

### AD-8 — Optional Redacted Per-Instance Telemetry Hooks `[ADOPTED]`
- **Binds:** `E01`
- **Prevents:** Bundling opinionated logging libraries, forcing SaaS teams to monkey-patch `fetch`, or letting a broken telemetry callback abort a live payment call.
- **Rule:** `KashierConfig` accepts optional callbacks `onRequest`, `onResponse`, and `onError` receiving structured, secret-redacted metadata (`method`, `hostRole`, `path`, `attempt`, `httpStatus?`, `durationMs?`, `error?`). `HttpClient` wraps every hook invocation in `try { ... } catch {}` (swallowing sync/async hook errors) so observability bugs never mask or abort payment outcomes.
- **Why:** Gives multi-tenant SaaS apps zero-dependency observability to measure `OKR-1` in production safely.
- **Checks:** Preserves `INV-2` (zero deps) and `INV-5` (redacted payloads); enables `OKR-1` measurement.

### AD-9 — Dual ESM/CJS Packaging with Isolated Web-Standard Build Config & Subpath Exports `[ADOPTED]`
- **Binds:** `E01`, `E04`
- **Prevents:** Bun/Node global type leakage into published `.d.ts` files, CJS/ESM dual-package hazards, or bloated edge bundles for webhook-only handlers.
- **Rule:** Build with `tsdown` (`format: ['esm', 'cjs']`, `dts: true`, `sourcemap: true`) publishing exactly two v1.0 entry points: `.` (`kashier-sdk`) and `./webhooks` (`kashier-sdk/webhooks`), each exposing paired `"types"`-first `"import"` (`.d.mts`/`.mjs`) and `"require"` (`.d.cts`/`.cjs`) entries in `package.json` `exports`. `tsconfig.build.json` restricts `src/` to `lib: ["ES2022", "DOM"]` with `"types": []` (no `bun` or `node` ambient types). Every build is gated by `attw --pack .`, `publint`, and a static zero-`node:*` check.
- **Why:** Matches proven 2026 SDK packaging (`resend@6.41.0`) while keeping edge webhook imports minimal.
- **Checks:** Enforces `INV-2` and `INV-6`; clears `OKR-2` Passable (`0` `attw`/`publint` errors, `0` `node:*` imports).

### AD-10 — Pre-Freeze Sandbox Probe Gate & Recorded Contract Fixtures `[ADOPTED]`
- **Binds:** `E01` (executes), `E02`, `E03`, `E05` (consume)
- **Prevents:** Freezing broken TypeScript request/response contracts across the 5 verified Kashier `openapi.yaml`-vs-docs contradictions (`OQ-1`–`OQ-5`).
- **Rule:** `E01` delivers an opt-in, developer-runnable sandbox probe script (`scripts/probe-sandbox.ts`, excluded from npm tarball) that tests `OQ-1`–`OQ-5` against `test-api.kashier.io` and `test-fep.kashier.io` and writes sanitized JSON fixtures to `test/contract/fixtures/`. Resource epics (`E02`, `E03`, `E05`) freeze wire types against those verified fixtures (or, for account-gated endpoints unavailable in standard sandbox, document Kashier-support confirmation or safe union types per `OKR-3`).
- **Why:** Eliminates guesswork where official OpenAPI and Markdown docs disagree without coupling CI builds to live sandbox credentials.
- **Checks:** Directly clears `OKR-3` Passable (`5` probes resolved before `v1.0` freeze).

## Consistency conventions

| Concern | Convention |
| :--- | :--- |
| **File & symbol naming** | Files in `kebab-case.ts`; classes and TypeScript types/interfaces in `PascalCase`; methods/fields in `camelCase`; constant lookup maps in `SCREAMING_SNAKE_CASE`. |
| **Trailing request options** | Every network-calling resource method accepts an optional final `options?: RequestOptions` (`signal?: AbortSignal`, `timeoutMs?: number`, `maxRetries?: number`, `headers?: Record<string, string>`). |
| **Query-string serialization** | Defensively strip runtime `undefined` property values (for JS callers / dynamic objects alongside `exactOptionalPropertyTypes: true` in TS) before building query strings; **never** forward unknown keys to Kashier list endpoints (Kashier returns HTTP `400` on unrecognized query parameters). |
| **Monetary amounts & currencies** | Match Kashier's exact wire type per endpoint (string vs. number verified in `arch-epic` / fixtures) and never silently reformat decimal precision when computing `Kashier-Hash` (`"20"` != `"20.00"`). Chargeable currency union is strictly `ChargeCurrency = 'EGP' | 'USD' | 'GBP' | 'EUR'`, separate from display/virtual currency types. |
| **Response envelope handling** | Follow `AD-5`: unwrap single-record pure transport wrappers (`{ message, data }` / `{ body }`), preserve paginated list envelopes without double-nesting `.data.data`, and keep exact wire keys intact inside returned records. |
| **Type strictness (`INV-6`)** | Zero `any` in exported `.d.mts`/`.d.cts` (use `unknown` for open metadata bags like `metaData` and `rawBody`); compile with `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`, `verbatimModuleSyntax: true`. |
| **Secret redaction (`INV-5`)** | Central `redactHeaders()` and `redactObject()` utility in `src/core/errors.ts` used by both `KashierError` serialization and telemetry hooks (`AD-8`). |
| **Cross-runtime test runner & tiers** | Write all `test/unit/` and `test/contract/` suites with **Vitest** (`vitest`) — zero `bun:test`-only imports — so the exact same suite runs 100% under both **Node 20+** (`npx vitest run`) and **Bun** (`bunx --bun vitest run`). `test/runtime/` runs Miniflare (`workerd`) smoke tests; `test/integration/` runs opt-in sandbox tests (ONLY `test/integration/` reads `KASHIER_TEST_*` env vars — never `src/`). |

## Stack

*(Every version below verified directly via local CLI or `https://registry.npmjs.org/<pkg>/latest` on `2026-11-29`.)*

| Name | Version | Role & Scope |
| :--- | :--- | :--- |
| **Runtime Dependencies** | **None (`0`)** | Zero external production dependencies (`INV-2`, `AD-3`) |
| **Node.js (Target Floor)** | `>=20.0.0` *(local verified: `v24.15.0`)* | Supported production LTS floor (`engines.node`) & CI test runtime |
| **Bun** | `1.4.5` *(local verified)* | Dev runtime, package manager & CI test runtime |
| **TypeScript** | `7.0.2` (`devDependencies` only) | Strict type-checking (`tsc --noEmit` on `tsconfig.build.json`) |
| **tsdown** | `0.23.7` (`devDependencies`) | Dual ESM/CJS bundler + `.d.mts`/`.d.cts` generator (`AD-9`) |
| **vitest** | `5.1.2` (`devDependencies`) | Cross-runtime unit & contract test runner executed identically on Node 20+ and Bun (`OKR-2`) |
| **@biomejs/biome** | `2.6.9` (`devDependencies`) | Linting and formatting |
| **@arethetypeswrong/cli** | `0.18.5` (`devDependencies`) | CI package-export & TypeScript module-resolution verification (`attw --pack .`) |
| **publint** | `0.3.25` (`devDependencies`) | CI npm package manifest & tarball lint |
| **miniflare** | `4.20260730.0` (`devDependencies`) | Cloudflare Workers (`workerd`) runtime smoke-test harness (`OKR-2` Good) |

## Structural seed and operations

### Distribution, Environments & Operational Envelope
- **Artifact & deployment model:** Stateless npm library (`kashier-sdk`) published via GitHub Actions on semver tags (`npm publish --provenance` optional at launch); no servers, databases, or hosted infrastructure owned by the SDK.
- **Environments:** Consuming apps select `mode: 'test'` (`test-api.kashier.io` / `test-fep.kashier.io`) or `mode: 'live'` (`api.kashier.io` / `fep.kashier.io`) per client instance.
- **Metered cost & spend bounds:** `$0` SDK infrastructure or third-party service cost (zero runtime deps; GitHub Actions public OSS runners free; Kashier sandbox is free). Live monetary transactions occur exclusively under the consuming merchant's own Kashier account and credentials.
- **Pre-ship CI verification gates (required before tagging `v1.0.0`):**
  1. `biome check` + `tsc -p tsconfig.build.json --noEmit` (zero `any` in exported types, zero Bun/Node ambient leaks).
  2. `vitest run test/unit test/contract` on **both Node 20+ and Bun** (100% pass across official HMAC vectors & 8 error envelopes — `OKR-2` Passable).
  3. Static zero-`node:*` import audit on `dist/`.
  4. `tsdown` build → `attw --pack .` + `publint` (0 errors).
  5. Miniflare (`workerd`) smoke test (`test/runtime/`) exercising `kashier-sdk` client instantiation + `kashier-sdk/webhooks` `crypto.subtle.verify` (`OKR-2` Good).
  6. Opt-in manual/scheduled `test/integration/` run against Kashier sandbox (`OKR-3` Good).

### Minimal Directory Scaffold

```text
kashier-sdk/
├── src/
│   ├── index.ts                 # Public root entry (Kashier, errors, redirect verifier, shared types)
│   ├── client.ts                # Instantiable Kashier client (E01)
│   ├── core/                    # http.ts, auth.ts, crypto.ts, errors.ts, types.ts (E01)
│   ├── webhooks/                # Subpath entry: kashier-sdk/webhooks (E04)
│   ├── resources/               # sessions.ts (E02), orders.ts (E03), webhooks.ts (E04),
│   │                            # tokens.ts (E05), payment-links.ts, customers.ts, reference.ts (E06)
│   └── types/                   # Shared domain unions (currencies, methods, reason codes)
├── scripts/
│   └── probe-sandbox.ts         # Dev-only sandbox probe for OQ-1..OQ-5 (excluded from npm files)
├── test/
│   ├── unit/                    # Offline Vitest suites (run on Node 20+ & Bun): crypto, retries, errors, redaction
│   ├── contract/                # Offline Vitest fixture suites (run on Node 20+ & Bun): JSON fixtures & wire typos
│   ├── runtime/                 # Miniflare (workerd) Cloudflare Workers smoke tests
│   └── integration/             # Opt-in live sandbox suite (gated on KASHIER_TEST_* env vars)
├── tsconfig.json                # Workspace/dev TS config (includes test/ and scripts/)
├── tsconfig.build.json          # Strict Web-Standard-only build config for src/ (AD-9)
├── tsdown.config.ts             # Dual ESM/CJS + .d.mts/.d.cts build config
└── package.json                 # "files": ["dist"], engines node >=20, conditional exports
```

### Core Entity Relationship Diagram (Cross-Epic Domain Model)

```mermaid
erDiagram
  MERCHANT_CREDENTIALS ||--o{ PAYMENT_SESSION : creates
  MERCHANT_CREDENTIALS ||--o{ WEBHOOK_CONFIG : manages
  MERCHANT_CREDENTIALS ||--o{ CUSTOMER : owns
  MERCHANT_CREDENTIALS ||--o{ CARD_TOKEN : vaults_by_customerReference
  CUSTOMER ||--o{ PAYMENT_LINK : receives
  CARD_TOKEN ||--o{ BILLING_AGREEMENT : authorizes
  PAYMENT_SESSION ||--o| ORDER : produces
  PAYMENT_LINK ||--o| ORDER : produces
  CARD_TOKEN ||--o{ ORDER : charges
  ORDER ||--|{ TRANSACTION : records
  ORDER ||--o{ WEBHOOK_EVENT : emits
```

## Contract index

Cross-epic contracts live in each owning epic's `arch-epic` folder and are populated at Epic Inception (no endpoint payloads are duplicated here):

| Contract | Status | Owning Epic | Canonical Path |
| :--- | :--- | :---: | :--- |
| Core Transport, Auth, Crypto & Error Contracts | Active | `E01` | `../tickets/epic-01-core-client/arch-epic-core-client/contract.yaml` |
| Payment Sessions v3 & Redirect Verification Contract | Active | `E02` | `../tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml` |
| Orders Reconciliation & Lifecycle Mutations Contract | Active | `E03` | `../tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml` |
| Webhooks Verification & `/v2/webhooks` Management Contract | Active | `E04` | `../tickets/epic-04-webhooks/arch-epic-webhooks/contract.yaml` |
| Saved Cards & CIT/MIT Recurring Contract | Active | `E05` | `../tickets/epic-05-tokens-recurring/arch-epic-tokens-recurring/contract.yaml` |
| Payment Links, Customers & Reference Helpers Contract | Active | `E06` | `../tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml` |

*(Canonical paths will align to the exact epic folder slugs Sofia creates when slicing `initiative-kashier-sdk-v1`.)*

## Capability map

| Epic | Capability | Module Location(s) | Governing Decisions |
| :--- | :--- | :--- | :--- |
| **E01** | Core Client, Transport & Security Primitives | `src/client.ts`, `src/core/*`, `scripts/probe-sandbox.ts`, build/CI configs | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-6`, `AD-7`, `AD-8`, `AD-9`, `AD-10` |
| **E02** | Payment Sessions & Checkout | `src/resources/sessions.ts` (includes redirect verifier) | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `AD-6`, `AD-10` |
| **E03** | Orders, Reconciliation & Lifecycle Operations | `src/resources/orders/` | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `AD-7`, `AD-10`, `AD-20` |
| **E04** | Webhooks Verification & Management | `src/webhooks/*`, `src/resources/webhooks/` | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `AD-6`, `AD-7`, `AD-9`, `AD-24`–`AD-28` |
| **E05** | Saved Cards & Recurring Billing (CIT / MIT) | `src/resources/tokens/`, `src/resources/sessions/` (recurring validation & types), `src/core/{errors,http,types}.ts` | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `AD-6`, `AD-7`, `AD-10`, `AD-29`–`AD-34` |
| **E06** | Payment Links, Customers & Reference Helpers | `src/core/validation.ts`, `src/resources/payment-links/`, `src/resources/customers/`, `src/resources/reference/` | `AD-1`, `AD-2`, `AD-3`, `AD-4`, `AD-5`, `AD-7`, `AD-9`, `AD-10`, `AD-35`–`AD-40` |

## Explicitly deferred decisions

| Deferred Decision | Owning Epic / Phase | Revisit Trigger |
| :--- | :--- | :--- |
| Exact request/response field interfaces for Payment Sessions, Orders, Tokens, Links, Customers, and Reference endpoints | `E02`–`E06` (`arch-epic`) | Each epic's Inception after `E01` sandbox probe fixtures land (`AD-10`) |
| Auto-pagination async iterator ergonomics (`for await (const tx of ...)`) across Kashier's 5 pagination shapes | `E03` / `E06` (`arch-epic`) or `v1.1` | Once `E03`/`E06` confirm live list-endpoint pagination shapes |
| Exact `isSafeToRetry` / `normalizeSentinel` method names & helper signatures | `E02` & `E03` (`arch-epic`) | At `E02`/`E03` Inception under `AD-5` |
| Payouts & Beneficiaries (`v1.1`), Balance/Settlements & Direct API rails (`v1.2`), Pages/Catalog/Batches (`v1.3`), POS subpath `kashier-sdk/pos` (`v1.4`) | Future `v1.1`–`v1.4` initiatives | After `v1.0` clears `OKR-1` in production |
| Automated CI OpenAPI spec-drift diffing job (`OKR-3` Excellent stretch) | Post-`v1.0` maintenance | Once `v1.0` ships and baseline `openapi.yaml` snapshot is pinned |

## Open questions

- **Inherited sandbox-probe contracts (`OQ-1`–`OQ-5` from [Deferred decisions](../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#deferred-decisions-and-risks)) & Epic wire contracts (`OQ-E02-1` through `OQ-E06-5`):** **All settled empirically** — `OQ-1`–`OQ-3` & `OQ-5` via `docs/decisions/adr-sandbox-probe-wire-contracts.md` (`E01`–`E03`), `OQ-4` (`CONTAUTH` confirmed for MIT recurring charges on `POST fep/v3/orders`) plus `OQ-E05-1`–`OQ-E05-5` via `docs/decisions/adr-tokens-live-wire-contracts.md` (`E05`), and `OQ-E06-1`–`OQ-E06-5` (Payment Links wire `items` & `simple`/`professional`, Customers MongoDB `_id` & sub-resource envelopes, Exchange Rate unwrapped `200`, and Reference `auth: 'none'` constants & undeployed sandbox installments) via `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` (`E06`). *(PRD `OQ-6` wire-typo & sentinel ergonomics is **resolved** by `AD-5`; `createOrderHash` `amount` typing is **resolved** as strictly `string` in `AD-6`.)*
