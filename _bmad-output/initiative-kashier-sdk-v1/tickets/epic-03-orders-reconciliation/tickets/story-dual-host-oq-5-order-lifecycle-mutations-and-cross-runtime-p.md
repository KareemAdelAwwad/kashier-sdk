---
id: 2
type: story
title: "Dual-host OQ-5 order lifecycle mutations and cross-runtime package gates"
parent: epic-03-orders-reconciliation
covers: [R4, R5]
after: [1, '1.3']
refined: true
hitl: false
risk: high
---

# Dual-host OQ-5 order lifecycle mutations and cross-runtime package gates

## Description

Extends Story 1's modular `src/resources/orders/` seam and frozen `client.orders` resource with the four `OQ-5`-aligned financial lifecycle mutations — `refund`, `void` (pre-settlement cancellation and authorization release), and `capture` (with optional `autoVoid`) on `PUT fep/v3/orders/{orderId}`, plus POS/BNPL `reverse` on `PUT api/v3/payment/reversal/{orderId}` — enforcing strict `0` default retries (`INV-4`), zero fabricated `Idempotency-Key` headers, pre-flight guards, and HTTP `200` pass-through. Completes the offline, runtime, and packaging verification half of `R5` across Node 20+, Bun, dual ESM/CJS packaging audits, and Cloudflare Workers (`workerd`), supplying the verified `client.orders` surface for Story 3's live sandbox suite.

## Requirements

1. **Canonical `OQ-5` `fep` routing for `refund`, `void`, and `capture`** (R4)
   **Given** valid calls to `client.orders.refund(orderId, params?, options?)`, `client.orders.void(orderId, params?, options?)`, and `client.orders.capture(orderId, params?, options?)` covering full mutations (no `params` or omitted `amount`), partial mutations (`amount`, `targetTransactionId`, `reason`, `autoVoid: true`), IDs requiring URL encoding, and HTTP `200` business-level outcomes (`SUCCESS`, `FAILURE`, `PENDING`)
   **When** each mutation executes
   **Then** it sends `PUT /v3/orders/{encodeURIComponent(orderId)}` to the `fep` host with raw `secretKey` auth, injecting `apiOperation` (`'REFUND'`, `'VOID'`, or `'CAPTURE'`), always emitting a `transaction` object (`{}` for full mutations, stripping runtime `undefined` nested keys), including trimmed `reason` (on `refund`/`void`) and boolean `autoVoid` (on `capture`) only when defined, and returning raw-faithful `OrderOperationResult` on HTTP `200` without throwing
   **And** public JSDoc documents post-settlement available-balance semantics on `refund`, pre-settlement cancellation and authorization hold release on `void`, and the 7/30-day merchant-configured hold window plus `autoVoid` remainder release on `capture`.

2. **Mandatory `OQ-5` `api` routing for POS/BNPL `reverse`** (R4)
   **Given** valid calls to `client.orders.reverse(orderId, params?, options?)` with and without `reason` and HTTP `200` business-level outcomes
   **When** `client.orders.reverse()` executes
   **Then** it sends `PUT /v3/payment/reversal/{encodeURIComponent(orderId)}` strictly to the `api` host (never `fep`, which rejects `REVERSAL` with HTTP `400`) with raw `secretKey` auth, injecting `apiOperation: 'REVERSAL'` and trimmed `reason` when provided, and returning raw-faithful `OrderOperationResult` on HTTP `200` without throwing
   **And** public JSDoc documents that `reverse()` applies strictly to POS (card-present) and BNPL transactions while online card sales use `void()` or `refund()`.

3. **Pre-flight mutation validation, strict `0` default retries, and header/secret protection** (R4)
   **Given** invalid mutation inputs (blank/whitespace `orderId`, path-traversal `orderId` `'.'` or `'..'`, non-plain-object `params`, `amount <= 0` / `NaN` / `Infinity`, blank `targetTransactionId` or `reason`, non-boolean `autoVoid`) as well as simulated `503`/network failures and caller `RequestOptions` (custom `headers`, `signal`, `timeoutMs`, and explicit opt-in `maxRetries`)
   **When** `refund`, `void`, `capture`, or `reverse` runs
   **Then** every invalid input throws `KashierConfigError` pre-flight before issuing any HTTP call
   **And** all four `PUT` mutations default strictly to `0` automatic retries (issuing `1` attempt on transient errors unless caller explicitly passes `options.maxRetries > 0`), never emit a fabricated `Idempotency-Key` header, prevent caller `options.headers` from overwriting SDK-managed `Authorization`, honor `signal`/`timeoutMs`, and redact credentials across all errors and telemetry hooks.

4. **Offline `OQ-5` fixture replay and 8-shape error normalization** (R4, R5)
   **Given** mocked HTTP transport replaying the verified `OQ-5` cases from `test/contract/fixtures/oq-5-order-mutations.json` (`oq5-fep-refund`, `oq5-fep-void`, `oq5-fep-capture-autovoid`, `oq5-api-reversal`, plus `400`/`401`/`404`/`500` error shapes)
   **When** offline contract tests exercise `refund`, `void`, `capture`, and `reverse`
   **Then** every mutation targets the exact `OQ-5`-verified host and path with `contract.yaml`-compliant serialized payloads (matching the `oq5-fep-*` fixture bodies and injecting `apiOperation: 'REVERSAL'` on `reverse` pending `OQ-E03-4`) and normalizes HTTP error responses into the corresponding `KashierError` subclass (`KashierNotFoundError`, `KashierValidationError`, etc.) with zero secret leakage.

5. **Complete Epic 03 public export manifest and cross-runtime offline parity (Node 20+ & Bun)** (R4, R5)
   **Given** the completed Epic 03 `OrdersResource` surface and root `kashier-sdk` exports (`ORDER_MUTATION_OPERATIONS`, `RECONCILED_ORDER_STATUSES`, `RECONCILED_TRANSACTION_STATUSES`, `RECONCILIATION_STATUSES`, `getReconciliationStatus`, `isSafeToRetry`, and all `33` added public types)
   **When** offline unit and contract suites run on both **Node 20+** and **Bun**
   **Then** `100%` of offline suites pass identically on both runtimes, confirming `Kashier` public keys `['crypto', 'merchantId', 'mode', 'orders', 'sessions']`, frozen `client.orders` with all `10` methods, `32` total root value exports with no default singleton, zero internal factory/transport leaks, zero `node:*` imports, and zero `process.env` reads in runtime source.

6. **Dual ESM/CJS packaging, static audits, and Cloudflare Workers (`workerd`) smoke gate** (R5)
   **Given** the compiled dual ESM/CJS package produced from the full Epic 03 root entry
   **When** `tsdown` build, `audit:dist`, `attw --pack .`, `publint`, strict Web-Standard build typecheck (`exactOptionalPropertyTypes: true`), workspace typecheck, Biome check, `npm pack --dry-run`, and the Miniflare (`workerd`) smoke suite execute
   **Then** every build, type, lint, and package audit passes with `0` `node:*` imports in `dist/`, `0` `any` in exported `.d.mts`/`.d.cts`, `0` runtime dependencies, `0` `attw`/`publint` errors, and a clean tarball shipping only `dist/`, `package.json`, and `README.md`
   **And** the Miniflare `workerd` smoke suite verifies `client.orders` calls and `getReconciliationStatus`/`isSafeToRetry` running inside `workerd` from the built ESM artifact.

## Boundaries

- Must not change: Story 1's read (`search`, `listTransactions`, `getTransaction`, `exportTransactions`) and reconciliation (`getReconciliationStatus`, `isSafeToRetry`) contracts; Epic 01 `HttpClient` retry defaults (`GET` retries remain enabled) and error hierarchy; Epic 02 `client.sessions` surface; root-only package entry layout (no subpath exports until `epic-04-webhooks`).
- Out of scope for this story: Opt-in live sandbox integration tests against `test-api.kashier.io`/`test-fep.kashier.io` and empirical resolution of `OQ-E03-1`–`OQ-E03-4` (Story 3); webhook delivery or signature verification (`epic-04-webhooks`); saved-card charging (`epic-05-tokens-recurring`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/epic-03-orders-reconciliation.md, sections Requirements (R4, R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-2, AD-3, AD-4, AD-5, AD-7, AD-9, AD-10)
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, section OQ-5
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/arch-epic-orders-reconciliation.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-20, AD-21), 4. Verification & Packaging Gates (R5)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml, sections module_layout, public_exports_delta, client_attachment, orders_resource (refund, void, capture, reverse), domain_types

## Notes

- Risk reason (high): Financial `PUT` mutations move or release real funds — wrong host routing breaks `VOID`/`REVERSAL` in production and any accidental automatic retry risks duplicate refunds or captures (`INV-4`, `AD-21`, `OQ-5`).
- High-risk check: Manually inspect the built `.d.mts`/`.d.cts` declarations for zero `any`, zero internal `HttpClient`/`MerchantCredentials`/`createOrdersResource` leakage, and `exactOptionalPropertyTypes`-compatible optional fields, and verify in a fault-injection test that a `503` followed by `200` on each of `refund`, `void`, `capture`, and `reverse` stops after exactly `1` HTTP attempt when `maxRetries` is omitted.
