---
title: "Epic 03: Orders, Reconciliation & Lifecycle Operations — Technical Design"
template: arch-epic
label: "Epic Technical Design"
version: 1.0.0
category: delivery
status: final
created: "2026-11-30"
updated: "2026-11-30"
sources:
  - "../epic-03-orders-reconciliation.md"
  - "../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md"
  - "../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md"
  - "../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md"
  - "../../../../../docs/decisions/adr-sessions-list-wire-contract.md"
  - "../../../../../test/contract/fixtures/oq-5-order-mutations.json"
  - "../../../../../test/contract/fixtures/probe-summary.json"
  - "../../../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
  - "../../../../../AGENTS.md"
---

# Epic 03: Orders, Reconciliation & Lifecycle Operations — Technical Design

## Table of Contents

- [Context and inherited spine](#context-and-inherited-spine) — Driving epic spec, inherited OKRs, invariants, `OQ-5` empirical ADR, and binding parent/sibling decisions
- [Codebase grounding](#codebase-grounding) — Live `E01`–`E02` modules inspected, modular `src/resources/sessions/` precedent, and exact extension seams for `E03`
- [Story seam contracts](#story-seam-contracts) — Modular `src/resources/orders/` layout, canonical `OQ-5` mutation routes, read/export contracts, and pure reconciliation helpers (`contract.yaml`)
- [Component and state flows](#component-and-state-flows) — Order reconciliation truth flow, fail-closed retry-safety matrix, and dual-host mutation routing sequence
- [Invariants and decisions](#invariants-and-decisions) — Epic-local architectural decisions (`AD-20`–`AD-23`) verified against OKRs and invariants
- [Spine impact and deferred](#spine-impact-and-deferred) — Parent Contract index and Capability Map updates, deferred `v1.1` auto-pagination, and details deferred to `bmad-build`
- [Open questions](#open-questions) — Unprobed live wire envelopes (`OQ-E03-1`–`OQ-E03-4`) flagged for `E03`'s opt-in sandbox integration story

## Context and inherited spine

**Driving artifacts:**
- Epic specification: [`epic-03-orders-reconciliation.md`](../epic-03-orders-reconciliation.md) (`R1`–`R5`, `C1`–`C6`; no `prd-epic` needed per epic Notes)
- Parent Architecture Spine: [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md)
- Initiative PRD: [`prd-kashier-sdk-v1.md`](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md)
- Empirical wire contracts ADR (`OQ-5`): [`adr-sandbox-probe-wire-contracts.md`](../../../../../docs/decisions/adr-sandbox-probe-wire-contracts.md) and recorded fixtures [`oq-5-order-mutations.json`](../../../../../test/contract/fixtures/oq-5-order-mutations.json), [`probe-summary.json`](../../../../../test/contract/fixtures/probe-summary.json)
- Sibling contracts: Core Client [`contract.yaml`](../../epic-01-core-client/arch-epic-core-client/contract.yaml), Payment Sessions [`contract.yaml`](../../epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml)
- Repository engineering rules: [`AGENTS.md`](../../../../../AGENTS.md) (§1–§6)

**Inherited OKR bounds (from [OKRs](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#okrs)):**
- **Multi-tenant SaaS adoption (`OKR-1`):** `Passable` = `0` custom Kashier HTTP/HMAC glue files across `UJ-1` (SaaS billing) and `UJ-2` (tenant BYOK) in staging; `Good` = `0` double-charge incidents and `0` signature-verification bugs over first 30 days in production.
- **Cross-runtime & packaging quality (`OKR-2`):** `Passable` = `100%` offline Vitest unit + contract pass on Node 20+ and Bun, `0` `node:*` imports, `0` `attw --pack .` and `publint` errors; `Good` = Passable + Cloudflare Workers (`workerd`) smoke suite and opt-in sandbox suite pass.
- **Security & wire fidelity (`OKR-3`):** `Passable` = `100%` official HMAC vectors pass, all `8` error shapes normalized, and `OQ-5` order mutation routing locked from verified sandbox fixtures before `v1.0` freeze; `Good` = Passable + opt-in test-mode sandbox integration suite green.

**Inherited hard invariants (from [Invariants](../../../prd-kashier-sdk-v1/prd-kashier-sdk-v1.md#invariants)):**
- **Strict tenant isolation (`INV-1`)**, **Zero runtime dependencies & Web Standards only (`INV-2`)**, **Fail-closed cryptographic verification (`INV-3`)**, **No blind retries on financial writes (`INV-4`)**, **No secret leakage in errors or logs (`INV-5`)**, and **Strict public types & verified dual-format package (`INV-6`)**.

**Binding parent & sibling decisions (inherited read-only):**
- From [Architecture Spine](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#invariants-and-decisions): **Instantiable multi-tenant client (`AD-1`)**, **Explicit per-operation host & auth table (`AD-2`)**, **Pure Web Standard internals & injectable `fetch` (`AD-3`)**, **Throwing typed `KashierError` hierarchy (`AD-4`)**, **Raw-faithful wire types + companion helpers (`AD-5`)**, **Safe `GET`-only retries & protected auth headers (`AD-7`)**, **Redacted telemetry hooks (`AD-8`)**, **Dual ESM/CJS Web-Standard packaging (`AD-9`)**, and **Recorded sandbox fixtures (`AD-10`)**.
- From [Epic 01 Technical Design](../../epic-01-core-client/arch-epic-core-client/arch-epic-core-client.md#invariants-and-decisions): **Fail-fast credential validation (`AD-11`)**, **Eager secret scrubbing (`AD-12`)**, **Bounded full-jitter `GET` backoff (`AD-13`)**, **Root-only package entry until `E04` (`AD-14`)**, and **Sanitized probe fixtures (`AD-15`)**.
- From [Epic 02 Technical Design](../../epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md#invariants-and-decisions): **Private resource encapsulation & public interface projection (`AD-16`)**.

## Codebase grounding

Direct inspection of the shipped `E01`–`E02` codebase confirms every primitive and modular convention `E03` builds on:

| Live Repo File | Observed Current State | `E03` Extension Seam |
| :--- | :--- | :--- |
| [`src/client.ts`](../../../../../src/client.ts) | `Kashier` holds private `#credentials`, `#config`, `#http` and attaches frozen `crypto` and `sessions` (`createSessionsResource(this.#http, this.#credentials)`). Public keys: `['crypto', 'merchantId', 'mode', 'sessions']`. | Attach `readonly orders: OrdersResource` via `createOrdersResource(this.#http, this.#credentials)` — keeping `#http`, `#credentials`, and internal factory strictly private (`INV-1`, `AD-16`, `AD-20`). |
| [`src/resources/sessions/`](../../../../../src/resources/sessions/index.ts) | Modular 4-file directory (`types.ts`, `redirect.ts`, `iframe.ts`, `index.ts`; each `< 480` lines) establishing the repository's acyclic resource layout per `AGENTS.md` §1 (`createSessionsResource` returns `Object.freeze<SessionsResource>(...)`, rejects `.`/`..` path segments, unwraps `{ message, data }` with `KashierApiError` + `redactObject` on malformed payloads). | Mirror this exact modular layout under `src/resources/orders/` (`types.ts`, `reconciliation.ts`, `index.ts`) — superseding the Spine's single-file `src/resources/orders.ts` scaffold (`AD-20`). |
| [`src/core/http.ts`](../../../../../src/core/http.ts) & [`src/core/auth.ts`](../../../../../src/core/auth.ts) | `HttpClient.request<T>(spec)` supports `host: 'api' \| 'fep'`, `auth: 'secretKey'`, `responseType: 'json' \| 'text'`, strips runtime `undefined` query values, enforces `0` default retries on `PUT` mutations and `config.maxRetries` (default `2`) on `GET` reads, protects `Authorization`, never emits `Idempotency-Key`, and passes HTTP `2xx` payloads through without throwing. | Consumed directly by `src/resources/orders/index.ts` for all 4 `GET` read/export endpoints (`host: 'api'`) and all 4 `PUT` mutations (`host: 'fep'` for `refund`/`void`/`capture`; `host: 'api'` for `reverse`) with zero transport modifications needed. |
| [`src/core/errors.ts`](../../../../../src/core/errors.ts) | Exports `isPlainRecord`, `redactObject`, `KashierConfigError`, `KashierApiError` (plus 8-shape normalizer subclasses `KashierValidationError`, `KashierNotFoundError`, etc.). | Reused verbatim for pre-flight validation (`KashierConfigError`), malformed `{ body }` unwrapping on `getTransaction` (`KashierApiError` + `redactObject`), and plain-object guards in `reconciliation.ts` (`AGENTS.md` §2). |
| [`src/types/common.ts`](../../../../../src/types/common.ts) | Exports frozen `E01` unions `ChargeCurrency`, `OrderStatus` (`9` values), `TransactionStatus` (`4` values), `ReconciliationStatus` (`'OK' \| 'NA' \| 'Failed' \| 'Not_Exists'`), `NotApplicableSentinel` (`'NA'`), `isNotApplicableSentinel`, `normalizeSentinel`. | Reuse verbatim without mutating `E01`'s frozen contract; extend additively in `src/resources/orders/types.ts` via `ReconciledOrderStatus` (`OrderStatus \| 'CANCELLED' \| 'EXPIRED' \| 'REJECTED'`) and `ReconciledTransactionStatus` (`TransactionStatus \| 'INITIATED' \| 'EXPIRED' \| 'CANCEL' \| 'REVOKED'`) matching Kashier's OpenAPI 3.1.0 spec. |
| [`src/index.ts`](../../../../../src/index.ts) & [`test/unit/client.test.ts`](../../../../../test/unit/client.test.ts) | Root `"."` entry exports `26` runtime values and `51` types; `client.test.ts` pins exact `Object.keys(client)` and root `Object.keys(sdk)`. | Export `6` new values (`ORDER_MUTATION_OPERATIONS`, `RECONCILED_ORDER_STATUSES`, `RECONCILED_TRANSACTION_STATUSES`, `RECONCILIATION_STATUSES`, `getReconciliationStatus`, `isSafeToRetry`) and `33` order/transaction/reconciliation types (`0` `any`, `0` `node:*`, explicit `\| undefined` on all optionals); update `client.test.ts` manifests (`32` root values, `orders` on client). |
| [`test/integration/_env.ts`](../../../../../test/integration/_env.ts) & [`test/contract/sandbox-fixtures.test.ts`](../../../../../test/contract/sandbox-fixtures.test.ts) | `loadSandboxEnv()` loads opt-in `KASHIER_TEST_*` credentials; `sandbox-fixtures.test.ts` scans every `.json` file under `test/contract/fixtures/` for raw secrets, `ksk_*` keys, UUIDs, and unmasked `MID-*` values. | Reuse `loadSandboxEnv()` in `test/integration/orders.sandbox.test.ts` (forced `mode: 'test'`, guarding requests strictly to `test-api.kashier.io` / `test-fep.kashier.io`) and sanitize any recorded `E03` fixtures to pass `sandbox-fixtures.test.ts`. |

## Story seam contracts

The canonical machine-readable specification for all `E03` modules, public exports, `OrdersResource` methods, wire DTOs, pre-flight guards, `OQ-5` mutation payloads, and the reconciliation truth matrix lives beside this document in [`contract.yaml`](./contract.yaml). Every optional field explicitly includes `| undefined` to comply with `exactOptionalPropertyTypes: true` (`INV-6`).

### 1. Modular Directory Layout (`src/resources/orders/`) — Superseding `src/resources/orders.ts`

Per [`AGENTS.md`](../../../../../AGENTS.md) §1 (distilled from `E02` retrospective `AI-4`), `E03` supersedes the Architecture Spine Capability Map's single-file `src/resources/orders.ts` with three focused, acyclic modules (each kept under ~500 lines):

| File | Responsibility | Allowed Imports (Strictly Acyclic) |
| :--- | :--- | :--- |
| `src/resources/orders/types.ts` | Readonly constants (`ORDER_MUTATION_OPERATIONS`, `RECONCILED_ORDER_STATUSES`, `RECONCILED_TRANSACTION_STATUSES`, `RECONCILIATION_STATUSES`), raw-faithful wire DTOs (`ReconciledOrder`, `ReconciledOrderTransaction`, `TransactionRecord`, `TransactionDetails`, `OrderOperationResult`, etc.), request/query params, reconciliation assessment types, and public `OrdersResource` interface. | `../../core/types` (`RequestOptions`), `../../types/common` |
| `src/resources/orders/reconciliation.ts` | Pure, synchronous, zero-I/O companion helpers `getReconciliationStatus(input)` and `isSafeToRetry(input)` implementing the fail-closed reconciliation truth matrix. | `./types`, `../../core/errors` (`isPlainRecord`), `../../types/common` |
| `src/resources/orders/index.ts` | Internal `createOrdersResource(http, credentials)` factory (never exported from `src/index.ts`), pre-flight validation, strict query whitelisting, `OQ-5` mutation payload serialization, `HttpClient` wiring, `Object.freeze<OrdersResource>(...)`, and barrel re-exports of public types/values from `./types` and `./reconciliation`. | `../../core/errors`, `../../core/http`, `../../core/types`, `./reconciliation`, `./types` |

### 2. Canonical Endpoint, Route & Signature Seam Map

| Method (`client.orders.*`) | HTTP Route, Host & Auth | Default Retries | Key Contract Rules (Canonical Spec in [`contract.yaml`](./contract.yaml)) |
| :--- | :--- | :---: | :--- |
| `search(params, options?)` | `GET /v3/payment/orders`<br>`host: 'api'`, `auth: 'secretKey'` | `GET` policy (`config.maxRetries`, default `2`) | Whitelists strictly `{ search, status, startDate, endDate, page, limit }`. Validates `search` non-empty trimmed (`1..100` chars), positive integer `page`/`limit`, `Date` → ISO 8601, and `startDate <= endDate` (`KashierConfigError`). Preserves raw `SearchOrdersResponse` (`{ status, message, data, pagination }`) without double-nesting `.data.data`; preserves literal `reconcilation` (single-`i`) and `"NA"` sentinels; returns HTTP `200` declines and empty `data: []` without throwing (`AD-4`, `AD-5`). |
| `listTransactions(params?, options?)` | `GET /v2/aggregator/transactions`<br>`host: 'api'`, `auth: 'secretKey'` | `GET` policy (`2`) | Whitelists strictly the `12` OpenAPI params (`currency`, `sortBy`, `sortType` [`1 \| -1`], `limit`, `page`, `status`, `search`, `amountFrom`, `amountTo`, `channel`, `type`, `method`), strips `undefined`, omits query when unset. Preserves raw v2 `TransactionListResponse` (`{ body, pagination, message }`) without double-nesting (`AD-5`). |
| `getTransaction(transactionId, options?)` | `GET /v2/aggregator/transactions/{id}`<br>`host: 'api'`, `auth: 'secretKey'` | `GET` policy (`2`) | Validates non-empty trimmed `transactionId` (rejecting `.`/`..` path traversal, encoded via `encodeURIComponent`). Unwraps outer `{ body, message }` pure transport wrapper (`AD-5`), returning `TransactionDetails` directly; throws `KashierApiError(httpStatus: 200)` with scrubbed `rawBody` if response lacks a plain-object `body`. |
| `exportTransactions(params?, options?)` | `GET /v3/payment/export`<br>`host: 'api'`, `auth: 'secretKey'` | `GET` policy (`2`) | Asynchronous email export (`responseType: 'json'`, **not** a binary/CSV stream per OpenAPI `exportTransactionBatches`). Whitelists `{ status, startDate, endDate }`, validates `startDate <= endDate`, strips `undefined`. Returns `ExportTransactionsResponse` (`{ messages?: { en?, ar? } }`). |
| `refund(orderId, params?, options?)` | **`PUT /v3/orders/{orderId}`**<br>`host: 'fep'`, `auth: 'secretKey'` | **`0`** (`INV-4`) | Canonical `OQ-5` FEP route (`AD-21`). Sends `{ apiOperation: 'REFUND', reason?, transaction: { amount?, targetTransactionId? } }`. Always emits `transaction` object (empty `{}` for full refund). Pre-flight validates `orderId` (rejecting `.`/`..`), finite `amount > 0`, trimmed `targetTransactionId`/`reason`. Returns `OrderOperationResult` on HTTP `200` without throwing. |
| `void(orderId, params?, options?)` | **`PUT /v3/orders/{orderId}`**<br>`host: 'fep'`, `auth: 'secretKey'` | **`0`** (`INV-4`) | **Mandatory `OQ-5` FEP route** (`api/v3/payment/void/{id}` returns HTML `404`). Sends `{ apiOperation: 'VOID', reason?, transaction: { amount?, targetTransactionId? } }`. Handles both pre-settlement cancellation and authorization hold release. |
| `capture(orderId, params?, options?)` | **`PUT /v3/orders/{orderId}`**<br>`host: 'fep'`, `auth: 'secretKey'` | **`0`** (`INV-4`) | Canonical `OQ-5` FEP route (`AD-21`). Sends `{ apiOperation: 'CAPTURE', transaction: { amount? }, autoVoid? }`. Supports partial capture + `autoVoid: true` to release remaining hold; JSDoc documents 7/30-day merchant-configured hold window. |
| `reverse(orderId, params?, options?)` | **`PUT /v3/payment/reversal/{orderId}`**<br>`host: 'api'`, `auth: 'secretKey'` | **`0`** (`INV-4`) | **Mandatory `OQ-5` API route** (`fep/v3/orders/{id}` rejects `REVERSAL` with HTTP `400`). Sends `{ apiOperation: 'REVERSAL', reason? }`. JSDoc documents POS (card-present) and BNPL-only scope (online card sales use `void`/`refund`). |
| `getReconciliationStatus(input)` *(also root export)* | Pure synchronous (zero I/O) | N/A | Evaluates `OrderReconciliationInput` (`ReconciledOrder`, `ReconciledOrderTransaction`, or structural subset) into `OrderReconciliationAssessment` (`{ outcome, safeToRetry, isPaid, isTerminal, isReconciled, status, reconcilation, reason }`), never throws. |
| `isSafeToRetry(input)` *(also root export)* | Pure synchronous (zero I/O) | N/A | Strictly returns `getReconciliationStatus(input).safeToRetry`. Fail-closed (`false`) on every paid, terminal-other, non-terminal (`INITIATED`/`PENDING`/`UNKNOWN`), unreconciled (`reconcilation !== 'OK'`), mismatched (`Failed`/`Not_Exists`), or invalid input. |

### 3. `OQ-5` Route Choice Trade-Off Summary (`REFUND` & `CAPTURE`)

| Candidate Route for `REFUND` & `CAPTURE` | Evidence & Trade-Off | Verdict |
| :--- | :--- | :---: |
| **`PUT fep/v3/orders/{orderId}`** (`host: 'fep'`, unified with `VOID`) | Matches all narrative official Kashier guides (`refunds.md`, `void.md`, `authorize-capture.md`) where guide-only `targetTransactionId` (Refund) and `autoVoid: true` (Capture) are exclusively documented; matches OpenAPI `updateOrder` `oneOf` (`RefundRequest`, `VoidRequest`, `CaptureRequest`) 1:1; verified reaching order lookup in `oq5-fep-refund` and `oq5-fep-capture-autovoid`; keeps all online card lifecycle ops on one host (`fep`) while isolating POS/BNPL `REVERSAL` to `api`. | **Selected (`AD-21`)** |
| `PUT api/v3/payment/{refund,capture}/{orderId}` (`host: 'api'`, unified with `REVERSAL`) | Reached order lookup `404` on nonexistent IDs in `oq5-api-refund` and `oq5-api-capture-autovoid`, but `oq5-api-void` proved `api/v3/payment/*` aliases can be missing/unmaintained (HTML `404`); diverges from all official guides and risks proxy lag on `targetTransactionId` and `autoVoid` once executing against real orders. | Rejected |

### 4. Verification & Packaging Gates (`R5`)

- **Offline Vitest suites (Node 20+ & Bun):** Unit tests for the full `getReconciliationStatus` / `isSafeToRetry` decision matrix (order-level + transaction-level, 3DS pre-step filtering, HTTP `200` declines with `reconcilation: 'OK'`, sandbox `05/37` `UNKNOWN`/`INITIATED`, `NA`/`Failed`/`Not_Exists`/absent verdicts, invalid inputs), pre-flight validation & query whitelisting, and contract tests replaying `test/contract/fixtures/oq-5-order-mutations.json` verifying exact `fep`/`api` routing, `0` default retries, zero `Idempotency-Key`, and 8-shape error normalization.
- **Runtime & packaging audits:** `biome check .`, `npm run typecheck:build && npm run typecheck`, `npm run build && npm run audit:dist && npm run verify:pack` (`tsdown`, `attw --pack .`, `publint`, `0` `node:*`, `0` exported `any`), `npm run test:runtime` (Miniflare `workerd` smoke exercising `client.orders` + `isSafeToRetry` / `getReconciliationStatus`), and `npm pack --dry-run`.
- **Opt-in sandbox integration (`test/integration/orders.sandbox.test.ts`):** Reuses `loadSandboxEnv()` (skips cleanly when `KASHIER_TEST_*` absent); restricts `fetch` strictly to `test-api.kashier.io` / `test-fep.kashier.io`; exercises live `search()`, `listTransactions()`, `getTransaction()` (404 / live record), `exportTransactions()`, and `OQ-5` `refund`/`void`/`capture`/`reverse` routing + credential-free error normalization, settling `OQ-E03-1`–`OQ-E03-4` and recording sanitized fixtures passing `test/contract/sandbox-fixtures.test.ts`.

## Component and state flows

### Order Reconciliation & Dual-Host Lifecycle Mutation Flow

```mermaid
sequenceDiagram
  participant App as Consuming Backend
  participant Orders as client.orders (E03)
  participant Recon as reconciliation.ts (Pure)
  participant HTTP as HttpClient (E01)
  participant API as Kashier Core API (api)
  participant FEP as Kashier FEP (fep)

  App->>Orders: search({ search: merchantOrderId }, options?)
  Orders->>Orders: Pre-flight guard (search 1..100, whitelist 6 query keys, startDate <= endDate)
  Orders->>HTTP: GET /v3/payment/orders (host: api, auth: secretKey, safe GET retries)
  HTTP->>API: Authorization: <secretKey>
  API-->>HTTP: 200 { status, message, data: ReconciledOrder[], pagination }
  HTTP-->>Orders: SearchOrdersResponse (HTTP 200 declines never throw)
  Orders-->>App: SearchOrdersResponse

  App->>Orders: getReconciliationStatus(order) / isSafeToRetry(order)
  Orders->>Recon: Evaluate status + financial transactions[] + reconcilation (single-i)
  Recon-->>App: OrderReconciliationAssessment (confirmed_paid | confirmed_failed | terminal_other | ambiguous)

  alt outcome === 'confirmed_failed' (safeToRetry: true, e.g. FAILED + reconcilation: 'OK')
    Note over App: Safe to create a new payment session / retry attempt
  else outcome === 'ambiguous' (safeToRetry: false, e.g. INITIATED / UNKNOWN / reconcilation !== 'OK')
    Note over App: Do NOT blindly retry — poll later or escalate (prevents double-charge)
  else outcome === 'confirmed_paid' (CAPTURED / AUTHORIZED)
    alt Post-settlement refund, pre-settlement void/release, or manual capture
      App->>Orders: refund / void / capture (orderId, params?, options?)
      Orders->>HTTP: PUT /v3/orders/{orderId} (host: fep, auth: secretKey, retries: 0, no Idempotency-Key)
      HTTP->>FEP: { apiOperation: REFUND|VOID|CAPTURE, transaction, reason?, autoVoid? }
      FEP-->>HTTP: 200 OrderOperationResult (or 4xx/5xx -> normalized KashierApiError)
      HTTP-->>App: OrderOperationResult
    else POS / BNPL rail-level reversal
      App->>Orders: reverse(orderId, params?, options?)
      Orders->>HTTP: PUT /v3/payment/reversal/{orderId} (host: api, auth: secretKey, retries: 0)
      HTTP->>API: { apiOperation: 'REVERSAL', reason? }
      API-->>HTTP: 200 OrderOperationResult
      HTTP-->>App: OrderOperationResult
    end
  end
```

### Fail-Closed Reconciliation Truth Matrix (`getReconciliationStatus` / `isSafeToRetry`)

```mermaid
flowchart TD
  Start["Input: OrderReconciliationInput (ReconciledOrder or Transaction)"] --> Valid{"Plain object with non-empty status?"}
  Valid -- "No" --> Amb["outcome: 'ambiguous' / safeToRetry: false"]
  Valid -- "Yes" --> NonTerm{"status in INITIATED | PENDING | UNKNOWN?"}
  NonTerm -- "Yes (e.g. sandbox 05/37)" --> Amb
  NonTerm -- "No" --> Paid{"status in CAPTURED | AUTHORIZED | SUCCESS?"}
  Paid -- "Yes" --> PaidCheck{"Mismatch (Failed/Not_Exists) OR tx SUCCESS with reconcilation != OK?"}
  PaidCheck -- "Yes" --> Amb
  PaidCheck -- "No" --> ConfPaid["outcome: 'confirmed_paid' / isPaid: true / safeToRetry: false"]
  Paid -- "No" --> TermOther{"status in REFUNDED | PARTIALLY_REFUNDED | VOIDED | CANCELLED | REVERSED | CANCEL | REVOKED?"}
  TermOther -- "Yes" --> TermCheck{"reconcilation in Failed | Not_Exists?"}
  TermCheck -- "Yes" --> Amb
  TermCheck -- "No" --> Other["outcome: 'terminal_other' / isTerminal: true / safeToRetry: false"]
  TermOther -- "No" --> Fail{"status in FAILED | FAILURE | REJECTED | EXPIRED?"}
  Fail -- "No (unrecognized status)" --> Amb
  Fail -- "Yes" --> FailCheck{"Any financial tx UNKNOWN/PENDING/INITIATED/SUCCESS OR reconcilation != OK?"}
  FailCheck -- "Yes" --> Amb
  FailCheck -- "No (reconcilation === 'OK')" --> ConfFail["outcome: 'confirmed_failed' / isPaid: false / isReconciled: true / safeToRetry: true"]
```

## Invariants and decisions

*(Continuing above sibling `E02`'s highest ID `AD-19`; parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-19` remain binding read-only.)*

### AD-20 — Modular `src/resources/orders/` Layout & Private Encapsulation `[ADOPTED]`
- **Binds:** `E03` (supersedes Architecture Spine Capability Map's single-file `src/resources/orders.ts` scaffold per `AGENTS.md` §1)
- **Prevents:** God-file sprawl in `src/resources/orders.ts`, circular imports between pure helpers and HTTP transport, or leaking internal `HttpClient` / `MerchantCredentials` / `createOrdersResource` into published `.d.mts`/`.d.cts`.
- **Rule:** Organize orders under `src/resources/orders/` into `types.ts` (wire DTOs, constants, `OrdersResource` interface), `reconciliation.ts` (pure synchronous `getReconciliationStatus` and `isSafeToRetry`), and `index.ts` (internal `createOrdersResource(http, credentials)`, pre-flight guards, HTTP wiring, frozen `Object.freeze<OrdersResource>`, barrel re-exports), maintaining the strict acyclic graph `src/index.ts` → `src/client.ts` → `src/resources/orders/index.ts` → `{types.ts, reconciliation.ts}` → `src/core/*` + `src/types/common.ts` with each file under ~500 lines. Attach `readonly orders: OrdersResource` privately inside `Kashier`.
- **Why:** Enforces `INV-1`, `INV-6`, `AD-16`, and `AGENTS.md` §1 while mirroring `E02`'s proven `src/resources/sessions/` structure.

### AD-21 — Canonical Dual-Host `OQ-5` Mutation Routing (`fep` vs. `api`) & Zero Blind Retries `[ADOPTED]`
- **Binds:** `E03`
- **Prevents:** Broken `VOID` calls on nonexistent `api/v3/payment/void/{id}` (HTML `404`), rejected `REVERSAL` calls on `fep/v3/orders/{id}` (HTTP `400`), proxy lag on guide-only `targetTransactionId`/`autoVoid` fields, or double-refunds/double-captures from automatic write retries.
- **Rule:** Route `refund()`, `void()`, and `capture()` to `PUT fep/v3/orders/{encodeURIComponent(orderId)}` (`host: 'fep'`, `auth: 'secretKey'`, injecting `apiOperation: 'REFUND' | 'VOID' | 'CAPTURE'` and always emitting `transaction: { ... }`), and route `reverse()` strictly to `PUT api/v3/payment/reversal/{encodeURIComponent(orderId)}` (`host: 'api'`, `auth: 'secretKey'`, injecting `apiOperation: 'REVERSAL'`). All four mutations validate `orderId` (non-empty, rejecting `.`/`..`) and optional numeric/boolean/string fields pre-flight via `KashierConfigError`, default strictly to `0` retries (`options.maxRetries ?? 0`), never emit a fabricated `Idempotency-Key` header, and return HTTP `200` business outcomes without throwing.
- **Why:** Directly implements empirical `OQ-5` evidence (`adr-sandbox-probe-wire-contracts.md`), enforces `INV-4`/`AD-7`/`AD-4`, and clears `OKR-1`/`OKR-3`.

### AD-22 — Fail-Closed Reconciliation Truth Matrix & Dual Root/Resource Companion Helpers `[ADOPTED]`
- **Binds:** `E03` (and downstream callers in `E04` webhooks / `E05` recurring)
- **Prevents:** Treating HTTP `200` declines with `reconcilation: "OK"` as paid, silently reading `undefined` via misspelled `reconciliation`, double-charging customers after `UNKNOWN`/`INITIATED` outcomes (sandbox card `05/37`), or mutating `E01`'s frozen `src/types/common.ts` unions.
- **Rule:** Preserve exact wire keys (`reconcilation` single-`i`, `merchantWebhookReconciliation` two-`i`, `"NA"` sentinels) on raw DTOs and add additive `ReconciledOrderStatus` / `ReconciledTransactionStatus` unions without altering `src/types/common.ts`. Expose pure synchronous `getReconciliationStatus(input: OrderReconciliationInput): OrderReconciliationAssessment` and `isSafeToRetry(input: OrderReconciliationInput): boolean` (invariant: `isSafeToRetry(x) === getReconciliationStatus(x).safeToRetry`) on both `client.orders` and root `kashier-sdk`. Filter non-payment 3DS pre-steps (`3dsecure_verify`, `authenticate_payer`) when inspecting `transactions[]`, return `safeToRetry: true` (`outcome: 'confirmed_failed'`) **only** for `FAILED`/`FAILURE`/`REJECTED`/`EXPIRED` with `reconcilation === 'OK'` and zero ambiguous/paid/mismatched financial attempts, and fail closed (`safeToRetry: false`) on every other state.
- **Why:** Directly delivers `AD-5`, `INV-4`, `OKR-1` Good (`0` double-charge incidents), and `OKR-3` wire fidelity.

### AD-23 — Strict Read/Export Query Whitelisting, Single-Record Unwrapping & Deferred Auto-Pagination `[ADOPTED]`
- **Binds:** `E03`
- **Prevents:** HTTP `400` failures from unknown or `undefined` query keys, double-nested `.data.data` / `.body.body` list envelopes, silent `undefined` returns on malformed single-transaction responses, mis-parsing JSON email export acks as binary streams, or premature async-iterator coupling before `E06` confirms all 5 Kashier pagination shapes.
- **Rule:** Whitelist strictly documented query parameters on `search()` (`6` keys, required `search` `1..100` chars), `listTransactions()` (`12` keys, `sortType: 1 | -1`), and `exportTransactions()` (`3` keys, JSON async ack `responseType: 'json'`), stripping runtime `undefined` and enforcing `startDate <= endDate` and positive integer `page`/`limit` pre-flight (`KashierConfigError`). Preserve raw paginated envelopes (`SearchOrdersResponse`, `TransactionListResponse`) without double-nesting; unwrap `{ body, message }` on `getTransaction()` (throwing `KashierApiError(httpStatus: 200)` with scrubbed `rawBody` if malformed). Keep auto-pagination async iterators explicitly deferred to `v1.1`.
- **Why:** Guarantees raw wire fidelity (`AD-5`, `INV-6`) and safe `GET` retryability (`AD-7`) across Node 20+, Bun, and `workerd` (`OKR-2`).

## Spine impact and deferred

### Parent Architecture Spine Updates
- **Contract index registration:** Registered the `E03` row (`Orders Reconciliation & Lifecycle Mutations Contract`) in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#contract-index) as `Active`, pointing to `../tickets/epic-03-orders-reconciliation/arch-epic-orders-reconciliation/contract.yaml`.
- **Capability map update:** Updated `E03`'s module location in [`arch-spine-kashier-sdk-v1.md`](../../../arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md#capability-map) from single-file `src/resources/orders.ts` to modular `src/resources/orders/` per `AD-20` and `AGENTS.md` §1 (matching `E02`'s live `src/resources/sessions/` refactor).
- **No parent `AD-n` conflicts:** `AD-20`–`AD-23` operate strictly inside parent `AD-1`–`AD-10` and sibling `AD-11`–`AD-19`.

### Explicitly Deferred
- **Auto-pagination async iterators (`for await`):** Deferred to **`v1.1`** (owner: `v1.1` initiative; revisit trigger: once `E03` and `E06` empirically verify all live Kashier v2/v3 pagination shapes). `E03` exposes explicit `page`/`limit` and raw paginated envelopes only.
- **Settlement reporting & balance/holds (`/v3/payment/settlement/*`, `/v2/balance/*`, `/v2/account/*`):** Deferred to **`v1.2`** per Architecture Spine and `epic-03-orders-reconciliation.md` Boundaries.
- **Per-story implementation details deferred to `bmad-build`:** Exact Vitest test file decomposition under `test/unit/` and `test/contract/`, internal validator helper naming inside `src/resources/orders/index.ts`, and exact JSDoc prose phrasing (e.g., 7/30-day capture hold window, POS/BNPL reversal scope, and single-`i` `reconcilation` warning).

## Open questions

Unprobed live wire envelopes flagged for empirical confirmation during `E03`'s opt-in test-mode sandbox integration story (`test/integration/orders.sandbox.test.ts`, following the `OQ-E02-1` / [`adr-sessions-list-wire-contract.md`](../../../../../docs/decisions/adr-sessions-list-wire-contract.md) precedent; none block offline `E03` implementation because response types include open index signatures `readonly [key: string]: unknown`):

- **OQ-E03-1 — Live `GET api/v3/payment/orders` empty-match & pagination envelope (`test-api.kashier.io`):** Confirm whether zero-match searches return `data: []` consistently (vs. omitted/`null`), exact `pagination` keys (`total`, `page`, `limit`, `pages`, `lastPage`), and which order/transaction fields use `"NA"` sentinels vs. omission on live sandbox orders. *(Owner: `E03` opt-in sandbox integration story; revisit trigger: before `E03` acceptance / `v1.0` freeze.)*
- **OQ-E03-2 — Live `GET api/v2/aggregator/transactions[/{id}]` envelope shape (`test-api.kashier.io`):** Confirm whether live `listTransactions` places `pagination` at top level (`{ body: TransactionRecord[], pagination, message }`) vs. nested under `body`, numeric vs. string typing on `amount`/`totalCapturedAmount`/`totalRefundedAmount`/`totalAuthorizedAmount`, and live `{ body, message }` wrapping + `404` envelope on `getTransaction`. *(Owner: `E03` opt-in sandbox integration story; revisit trigger: before `E03` acceptance / `v1.0` freeze.)*
- **OQ-E03-3 — Live `GET api/v3/payment/export` test-mode behavior (`test-api.kashier.io`):** Confirm whether test mode returns the OpenAPI JSON async email acknowledgement (`{ messages: { en, ar } }`) when `status`/`startDate`/`endDate` are omitted or supplied, or whether test mode gates email exports (`403`/account-gated). *(Owner: `E03` opt-in sandbox integration story; revisit trigger: before `E03` acceptance / `v1.0` freeze.)*
- **OQ-E03-4 — `apiOperation: 'REVERSAL'` acceptance on `PUT api/v3/payment/reversal/{orderId}` (`test-api.kashier.io`):** Confirm that sending `{ apiOperation: 'REVERSAL', reason }` (matching OpenAPI `ReversalRequest`, whereas `E01`'s `oq5-api-reversal` sent `{ reason }` alone) reaches order lookup (`HTTP 404 Order not found`) rather than `HTTP 400`. *(Owner: `E03` opt-in sandbox integration story; revisit trigger: before `E03` acceptance / `v1.0` freeze.)*
