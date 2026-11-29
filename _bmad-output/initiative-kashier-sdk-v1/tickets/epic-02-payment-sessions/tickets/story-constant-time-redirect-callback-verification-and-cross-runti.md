---
id: 2
type: story
title: "Constant-time redirect callback verification and cross-runtime package gates"
parent: epic-02-payment-sessions
covers: [R4, R5]
after: [1]
refined: true
hitl: false
risk: high
---

# Constant-time redirect callback verification and cross-runtime package gates

## Description

Extends Story 1's `client.sessions` resource and root `kashier-sdk` entry with fail-closed, constant-time async Web Crypto redirect callback signature verification (`verifyRedirectSignature` and `parseRedirectParams`), protecting consumers against Kashier's confirmed JavaScript `'null'` coercion bug, HTTP parameter pollution, and wallet `orderId` UUID mismatches. Completes the offline and packaging verification half of `R5` across Node 20+, Bun, dual ESM/CJS packaging audits, and Cloudflare Workers (`workerd`), delivering the fully verified Epic 02 surface for Story 3's live sandbox suite.

## Requirements

1. **Constant-time 10-field canonical redirect verification across all input shapes** (R4)
   **Given** valid signed Kashier checkout redirect callbacks supplied in every supported input format — full `https://` URL string, relative `/path?query` string (with or without `#fragment`), raw query string (with or without leading `?` or `#fragment`), `URL`, `URLSearchParams`, and `Record` — including vectors with absent signed fields, explicit empty-string `""` values, extra `mode` and custom merchant query parameters, and URL-encoded query values
   **When** `verifyRedirectSignature(input, paymentApiKey)` (root export) and `client.sessions.verifyRedirectSignature(input)` (bound to the client's private `paymentApiKey`) execute
   **Then** both compute the canonical body in the exact fixed non-alphabetical 10-field order (`REDIRECT_SIGNATURE_FIELDS`: `paymentStatus`, `cardDataToken`, `maskedCard`, `merchantOrderId`, `orderId`, `cardBrand`, `orderReference`, `transactionId`, `amount`, `currency`) using raw decoded values, coercing absent (`undefined`/`null`) fields to literal `'null'` while preserving explicit `""` verbatim, and excluding `mode`, `signature`, and custom merchant params
   **And** both delegate constant-time HMAC-SHA256 verification to `verifyHmacSha256Hex` (async Web Crypto) and resolve to `true`.

2. **Fail-closed `verifyRedirectSignature` and throwing `parseRedirectParams` with parameter-pollution defense** (R4)
   **Given** invalid redirect callback inputs — blank `paymentApiKey`, unparseable full URL containing `://`, duplicate occurrences of any of the `10` signed keys or `signature` (in query string, `URLSearchParams`, or array-valued `Record`), missing or blank `signature`, malformed non-64-character hex `signature`, tampered signed field values, wrong key, or single-character hex flip
   **When** `verifyRedirectSignature` and `parseRedirectParams` (both root and `client.sessions` bound forms) execute
   **Then** `verifyRedirectSignature` resolves to `false` without throwing on every invalid input
   **And** `parseRedirectParams` returns `VerifiedRedirectParams` on valid input, throws `KashierConfigError` on blank `paymentApiKey`, and throws `KashierSignatureError` with the exact structured `code` (`MALFORMED_PAYLOAD` for unparseable URL or duplicate signed key/`signature`, `MISSING_SIGNATURE` for absent/blank signature, `INVALID_HEX` for non-64-char hex, `SIGNATURE_MISMATCH` for HMAC failure) without ever echoing `paymentApiKey` in error messages or serialized JSON.

3. **Wallet redirect `orderId` UUID mismatch advisory** (R4)
   **Given** consumers using `verifyRedirectSignature`, `parseRedirectParams`, or `VerifiedRedirectParams` to handle Kashier mobile wallet checkout returns
   **When** inspecting the exported JSDoc on those symbols and `VerifiedRedirectParams.orderId`
   **Then** JSDoc explicitly documents the mobile wallet redirect `orderId` UUID mismatch (`windegp/wind-cloudflare#64`) and instructs callers to match on `merchantOrderId` and reconcile authoritative payment state via `client.sessions.getStatus(sessionId)` or `epic-03-orders-reconciliation`.

4. **Offline cross-runtime Vitest verification (Node 20+ & Bun)** (R4, R5)
   **Given** the complete Epic 02 offline unit and contract test suites (covering all redirect signature vectors, client-bound vs. standalone parity, and updated `Kashier` instance keys `['crypto', 'merchantId', 'mode', 'sessions']` plus all `6` newly exported root values)
   **When** the offline test suite runs on both **Node 20+** and **Bun**
   **Then** `100%` of offline unit and contract tests pass identically on both runtimes with zero `node:*` imports and zero `process.env` reads in runtime source.

5. **Dual ESM/CJS packaging, static audits, and Cloudflare Workers (`workerd`) smoke gate** (R5)
   **Given** the compiled dual ESM/CJS package produced from the full Epic 02 root entry
   **When** `tsdown` build, `audit:dist`, `attw --pack .`, `publint`, strict Web-Standard build typecheck, workspace typecheck, Biome check, and the Miniflare (`workerd`) smoke suite execute
   **Then** all build, type, lint, and package audits pass with `0` `node:*` imports in `dist/`, `0` `any` in exported `.d.mts`/`.d.cts`, `0` runtime dependencies, and `0` `attw`/`publint` errors
   **And** the Miniflare `workerd` smoke suite verifies both `client.sessions` calls and `verifyRedirectSignature`/`parseRedirectParams` running inside `workerd` from the built ESM artifact.

## Boundaries

- Must not change: Story 1's `client.sessions.create`, `list`, `getStatus`, and iframe `postMessage` contracts; Epic 01's `verifyHmacSha256Hex` and `KashierSignatureError` primitives; root-only package export layout (no subpath exports until `epic-04-webhooks`).
- Out of scope for this story: Opt-in live sandbox integration tests against `test-api.kashier.io` and `OQ-E02-1` live list envelope confirmation (Story 3); webhook signature verification and `kashier-sdk/webhooks` subpath (`epic-04-webhooks`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/epic-02-payment-sessions.md, sections Requirements (R4, R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-3, AD-4, AD-6, AD-9)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-16, AD-18), Verification & Packaging Gates (R5)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml, sections public_exports_delta, client_attachment, sessions_resource (verifyRedirectSignature, parseRedirectParams), redirect_verification

## Notes

- High-risk check: Manually inspect the built `.d.mts`/`.d.cts` declarations for zero `any`, zero internal `HttpClient`/`MerchantCredentials` leakage, and `exactOptionalPropertyTypes`-compatible optional fields, and cross-check one canonical 10-field redirect vector (with absent fields coerced to literal `'null'` and `mode`/`signature` excluded) against an independent HMAC-SHA256 digest calculation.
