---
id: 2
type: story
title: "Dual-host HTTP transport, safe retries, telemetry hooks, and verified package CI"
parent: epic-01-core-client
covers: [R2, R4, R5, R7, R8]
after: [1]
refined: true
hitl: false
risk: high
---

# Dual-host HTTP transport, safe retries, telemetry hooks, and verified package CI

## Description

Wires the internal dual-host (`api`/`fep`) HTTP transport onto Story 1's `Kashier` client core with all five Kashier auth modes, protected auth headers, Node 20.0+-compatible timeout and caller abort composition, safe `GET`-only bounded full-jitter retries (`0` default mutation retries), HTTP `200` business-decline pass-through, and swallowed-error redacted telemetry hooks. Completes the `E01` dual ESM/CJS root package (`tsdown`, `attw --pack .`, `publint`, zero-`node:*`/zero-`any` audits, Miniflare `workerd` smoke suite), GitHub Actions CI verification gates, and opt-in sandbox integration harness — delivering the transport and tarball-exclusion baseline that Story 3's sandbox probe builds on.

## Requirements

1. **Dual-host routing, five auth modes, protected headers, and query stripping** (R2)
   **Given** an instantiated `Kashier` client in `'test'` or `'live'` mode with an injected mock `fetch`
   **When** internal requests execute with explicit `host` (`'api'` or `'fep'`), `auth` (`'secretKey'`, `'secretAndApiKey'`, `'kashierHash'`, `'secretAndHash'`, or `'none'`), optional `hash` spec, query parameters containing `undefined` values, and caller `options.headers` attempting to supply `Authorization`, `api-key`, or `Kashier-Hash` (in any letter casing)
   **Then** requests hit the exact `mode` × `host` base URL (`test-api`/`test-fep` or `api`/`fep`), send raw `Authorization` (never `Bearer`), compute `Kashier-Hash` declaratively when required (throwing `KashierConfigError` if `hash` is omitted for hash-authenticated modes), strip `undefined` query keys, apply default JSON `Accept`/`Content-Type`, and strip any caller-supplied `Authorization`, `api-key`, or `Kashier-Hash` headers (case-insensitively) before applying SDK-managed auth headers.

2. **Composed per-attempt timeout, caller abort, and safe `GET`-only retry policy** (R2, R4)
   **Given** an injectable `fetch` simulating network errors, per-attempt timeouts (default `15_000` ms or per-call `timeoutMs`), caller `AbortSignal` aborts, `429`/`503` responses with `Retry-After` (delta-seconds and HTTP-date, including values above `30_000` ms), `5xx` responses, and non-retryable `400`/`401`/`403`/`404`/`409`/`422` responses
   **When** `GET` and mutating (`POST`/`PUT`/`PATCH`/`DELETE`) requests run with default or explicit per-call `timeoutMs` and `maxRetries`
   **Then** `GET` requests retry retryable failures up to `config.maxRetries` (default `2`) using full-jitter backoff (`250` ms–`5_000` ms) and capped `Retry-After` sleep (`<= 30_000` ms, while `KashierRateLimitError.retryAfterMs` retains the raw parsed milliseconds), while mutating requests execute exactly once by default (`0` retries) unless an explicit per-call `options.maxRetries > 0` is supplied, and never emit a fabricated `Idempotency-Key` header
   **And** caller aborts exit immediately without retrying (canceling any active backoff sleep) throwing `KashierTimeoutError` (`isCallerAbort: true`), per-attempt timeouts throw `KashierTimeoutError` (`isCallerAbort: false`), non-abort fetch rejections throw `KashierNetworkError`, and invalid per-call `timeoutMs`/`maxRetries` throw `KashierConfigError` pre-flight.

3. **HTTP `2xx` business-decline pass-through, `204` empty bodies, and malformed JSON handling** (R2, R4)
   **Given** mocked HTTP `200` responses containing Kashier business-level failure payloads (such as declined transactions with `status: "FAILURE"`), HTTP `204`/empty-body `2xx` responses, `responseType: 'text'` responses, and a non-empty `200` response with malformed JSON
   **When** `HttpClient` processes each response
   **Then** HTTP `200` business-decline payloads return parsed typed objects directly without throwing, HTTP `204`/empty `2xx` responses return `undefined` without calling `JSON.parse`, `'text'` responses return raw strings, and malformed JSON on a `2xx` JSON response throws `KashierApiError` with `httpStatus`, query-free `endpoint`, scrubbed `rawBody`, and the underlying `SyntaxError` as `cause`.

4. **Redacted per-instance telemetry hooks with failure isolation** (R5)
   **Given** a `Kashier` client configured with `onRequest`, `onResponse`, and `onError` callbacks — including callbacks that throw synchronously or return rejected Promises
   **When** requests succeed, retry, or fail across `api` and `fep` hosts
   **Then** hooks fire with 0-based `attempt`, `method`, `hostRole`, query-free `path`, per-attempt `durationMs`, and on errors `errorClass`, `httpStatus`, and already-redacted `error` — never passing request/response headers, raw bodies, or credentials
   **And** synchronous throws and asynchronous rejections inside any telemetry hook are swallowed so the underlying request succeeds or throws its real `KashierError` unaffected.

5. **Dual ESM/CJS root packaging, strict declaration audits, and Cloudflare Workers smoke suite** (R7)
   **Given** the complete `E01` public root export manifest in `contract.yaml`
   **When** the package build (`tsdown`), tarball validation (`attw --pack .` and `publint`), static `dist/` audits, offline Node 20+ and Bun Vitest suites, and Miniflare (`workerd`) smoke suite execute
   **Then** `dist/` ships paired `.mjs`/`.cjs` and `.d.mts`/`.d.cts` with `"exports"` exposing the root `"."` entry (`"types"` first), `0` `node:*` imports, `0` `any` in exported `.d.mts`/`.d.cts`, `0` external runtime dependencies, `0` `attw`/`publint` errors, `100%` identical Vitest pass on Node 20+ and Bun, and a green Miniflare `workerd` smoke suite exercising `new Kashier(...)`, Web Crypto `createOrderHash`/`verifyHmacSha256Hex`, and mocked `fetch` request/error normalization.

6. **GitHub Actions CI verification gates and opt-in sandbox integration harness** (R8)
   **Given** `.github/workflows/ci.yml` and the opt-in integration harness under `test/integration/`
   **When** all 5 CI gates (lint + strict/workspace typecheck, Node 20+ & Bun Vitest matrix, `tsdown` + zero-`node:*`/zero-`any` audit, `attw --pack .` + `publint`, and Miniflare `workerd` smoke suite) run locally and `test/integration/` runs with `KASHIER_TEST_*` env vars unset
   **Then** all 5 gates pass locally, `.github/workflows/ci.yml` defines all 5 gates on push and pull request cleanly, and `test/integration/` skips cleanly with zero failures while keeping `process.env` reads strictly outside runtime source.

## Boundaries

- Must not change: Story 1's strict tenant isolation, mode-vs-prefix validation, official `Kashier-Hash` vector `606a8a13...`, eager secret redaction, and `tsconfig.build.json` Web-Standard compilation boundary.
- Out of scope for this story: Shipping a stub `./webhooks` package export (`AD-14` defers `./webhooks` to `epic-04-webhooks`); pushing to a remote git repository or waiting for a live GitHub Actions cloud run (per 2026-11-29 decision); `scripts/probe-sandbox.ts` and `OQ-1`–`OQ-5` live sandbox fixtures (Story 3).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/epic-01-core-client.md, sections Requirements (R2, R4, R5, R7, R8), Constraints (C1–C6), Done when, Boundaries, Notes
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-2, AD-3, AD-4, AD-7, AD-8, AD-9), Stack, Structural seed and operations
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md, sections Story seam contracts, Component and state flows, Invariants and decisions (AD-11, AD-12, AD-13, AD-14)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-01-core-client/arch-epic-core-client/contract.yaml, sections public_exports, host_matrix, http_transport, crypto_primitives, error_hierarchy, telemetry_hooks

## Notes

- Waits on Story 1 because: Builds `HttpClient` on Story 1's `Kashier` client config, auth/crypto primitives, 8-shape error normalizer, shared base types, and cleaned Web-Standard workspace baseline.
- Decision: 2026-11-29 — `R8` is verified in Story 2 by running all 5 CI gates locally and validating `.github/workflows/ci.yml` (no live GitHub push required during Story 2 build).
- High-risk check: Inspect `npm pack --dry-run` output to confirm only `dist/` (and package metadata) is packed with zero test/script/env files, and verify under Node `>=20` that `AbortSignal` composition works both with and without `AbortSignal.any`.
