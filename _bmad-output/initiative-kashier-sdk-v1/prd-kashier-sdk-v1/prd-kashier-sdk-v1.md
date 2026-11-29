---
title: "Kashier TypeScript SDK v1 — Initiative PRD"
template: prd
label: "Initiative PRD"
version: 1.4.0
status: final
created: "2026-11-29"
updated: "2026-11-29"
sources:
  - "../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md"
---

# Kashier TypeScript SDK v1 — Initiative PRD

## Table of Contents

- [Problem and users](#problem-and-users) — Target users, multi-tenant SaaS pain, non-users, and Phase 0 inputs
- [OKRs](#okrs) — Graded Passable / Good / Excellent delivery outcomes and counter-metrics
- [Scope and non-goals](#scope-and-non-goals) — v1.0 boundaries, v1.1–v1.4 staging, and explicit non-goals
- [Invariants](#invariants) — Non-negotiable security, isolation, runtime, and retry rules inherited by every epic
- [Shared nouns and seams](#shared-nouns-and-seams) — Cross-epic domain nouns, entity relationships, and Kashier external seams
- [Journeys](#journeys) — End-to-end SaaS billing, multi-tenant BYOK, and open-source developer journeys
- [Epic map](#epic-map) — Six cohesive v1.0 capabilities (`E01`–`E06`), dependencies, and first epic
- [Deferred decisions and risks](#deferred-decisions-and-risks) — Open questions (`OQ-1`–`OQ-6`) and initiative-wide risks

## Problem and users

**Audience & inputs:** Written for the SDK author, Winston (System Architect), Sofia (Product Owner), and coding agents building `kashier-sdk`. Grounded in the Phase 0 API audit ([`research-kashier-payment-gateway-api.md`](../../research-kashier-payment-gateway-api/research-kashier-payment-gateway-api.md)).

**The problem:** Integrating Kashier in TypeScript/JavaScript today forces every developer to hand-roll fragile HTTP and cryptographic glue against inconsistent official documentation — two REST hosts (`api.kashier.io` vs. `fep.kashier.io`), raw `Authorization` headers, four incompatible HMAC-SHA256 canonicalization schemes (including a bug in Kashier's own Node.js redirect snippet), 8+ error envelopes, no `Idempotency-Key` header, and wire traps such as misspelled `reconcilation` and non-terminal `UNKNOWN` states. Because Kashier maintains no official Node.js/TypeScript SDK, teams running multiple projects or multi-tenant SaaS systems duplicate and re-debug this boilerplate in every codebase.

**Who it serves:**
- **Primary user (author & first production adopter):** Full-stack TypeScript engineer running multiple projects and a **multi-tenant SaaS (Bun/Elysia + Next.js)** that relies on Kashier both to bill SaaS tenants (recurring subscriptions) and to let tenants connect their own Kashier credentials from a dashboard to accept payments independently.
- **Secondary users:** Open-source TypeScript/JavaScript developers across Egypt/MENA integrating Kashier on Node.js 20+, Bun, or Edge/Cloudflare Workers who expect Stripe/Resend-grade DX.

**Non-users:** Teams not using Kashier; client-side browser code handling secret keys directly; mobile teams needing native iOS/Android/Flutter SDKs or Android `.aar` POS app-to-app integration.

## OKRs

**Objective 1 — Eliminate Kashier glue code across real multi-tenant production apps.**

| ID & Handle | Measure | Baseline | Passable (Ship Floor) | Good (v1.0 Target) | Excellent (Long-Horizon) | How & When Measured | Epics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OKR-1 — Multi-tenant SaaS adoption** | Custom Kashier HTTP/HMAC glue files & production payment/signature incidents in the author's Bun/Elysia + Next.js SaaS | Custom hand-rolled code per project | Both **UJ-1** (SaaS billing) and **UJ-2** (tenant BYOK) work end-to-end in staging with **0** custom Kashier HTTP/HMAC glue code | Both flows live in production with **0** double-charge incidents and **0** signature-verification bugs over first 30 days | Reused unchanged across **2+** separate projects with **0** SDK workarounds or forks | Code audit of SaaS repo + production payment/webhook logs at staging sign-off and day 30 post-launch | E01–E06 |

**Objective 2 — Ship a rock-solid, zero-dependency, cross-runtime npm package.**

| ID & Handle | Measure | Baseline | Passable (Ship Floor) | Good (v1.0 Target) | Excellent (Long-Horizon) | How & When Measured | Epics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OKR-2 — Cross-runtime & packaging quality** | Automated test & package-export pass rate across target runtimes | New empty repo | **100%** unit + contract tests pass on **Node 20+ & Bun**, **0** `node:*` imports, and **0** `@arethetypeswrong/cli` (`attw`) & `publint` errors | Passable **+** **Cloudflare Workers (`workerd`)** smoke suite and opt-in Kashier sandbox integration suite pass | Zero breaking public API changes across v1.x minor releases | CI matrix on release tag (`bun test`, Node 20+, `workerd`, `attw --pack .`, `publint`) | E01, E04 |

**Objective 3 — Guarantee cryptographic fidelity and verified wire behavior against Kashier.**

| ID & Handle | Measure | Baseline | Passable (Ship Floor) | Good (v1.0 Target) | Excellent (Long-Horizon) | How & When Measured | Epics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OKR-3 — Security & wire fidelity** | Official vector coverage, error normalization, and contract-drift resolution | 5 open spec-vs-doc drifts in Phase 0 audit | **100%** official HMAC vectors (`606a8a13...`, `9610477b...`, redirect `'null'`, payout raw/unsorted) pass, all **8** error shapes normalized, and all **5** sandbox probes resolved against sandbox (or, for account-gated routes, confirmed via Kashier support / documented with safe union typing) before v1.0 type freeze | Passable **+** end-to-end test-mode sandbox suite green across sessions, orders, refunds/voids, tokens, webhooks, and links | Automated CI OpenAPI drift check alerts on upstream `openapi.yaml` changes | Unit vector suite + recorded sandbox probe artifacts before E02 freeze + CI check | E01–E06 |

**Counter-metrics (keeping the OKRs honest):**
- **Zero runtime dependencies** (guards **OKR-2** and **OKR-3** against dependency bloat or Node-only polyfill creep).
- **Zero `any` in exported `.d.ts` declarations** (guards **OKR-1** against hiding wire complexity behind untyped escape hatches).
- **Zero unprobed spec assumptions in v1.0 wire serializers** (guards **OKR-3** against shipping broken fields where `openapi.yaml` and Kashier docs disagree).

## Scope and non-goals

### In scope (v1.0)
- **Package identity:** Published on npm as **`kashier-sdk`** (locked package name), standalone open-source repository.
- **Core Client, Transport & Security (`E01`):** Instantiable multi-tenant client, automatic dual-host (`api`/`fep`) routing, mode-vs-key-prefix guard, pure Web Standard `fetch` + `crypto.subtle` (Node 20+, Bun, Cloudflare Workers), typed error hierarchy normalizing all 8+ Kashier envelopes, configurable timeouts, safe `GET`-only retries with jitter, injectable `fetch`, dual ESM/CJS npm package with strict `.d.mts`/`.d.cts` types.
- **Payment Sessions v3 & Checkout (`E02`):** Session creation/listing/lookup, strict chargeable currencies (`EGP`/`USD`/`GBP`/`EUR`) and method helpers, iframe `postMessage` event types, timing-safe redirect callback signature verification (fixing Kashier's JS `'null'` bug).
- **Orders, Reconciliation & Lifecycle Ops (`E03`):** Canonical order search (`reconcilation` + `UNKNOWN` retry-safety helpers), transaction reads/export, and Refund / Void / Capture / Reversal mutations.
- **Webhooks Verification & Management (`E04`):** Timing-safe payment & payout webhook verification (RFC 3986 value-only encoding, signed-field integrity guard, dual-key dispatcher) plus `/v2/webhooks` management CRUD, events catalog, delivery logs, resend, and test.
- **Saved Cards & Recurring Billing (`E05`):** Customer checkout token APIs (`/v3/cards/*`), merchant admin token APIs (`/v3/payment/tokenization/*`), and Pay-with-Token for CIT (3DS + CVV) and MIT (MOTO & recurring agreements).
- **Payment Links, Customers & Reference Helpers (`E06`):** Fixed and itemized Payment Links (`invoiceItems`, sharing, stats, events, `USD_VIRTUAL`), Customer profiles, and read-only constants, fee calculator, discounts, exchange rates, and bank installment lookups.

### Later (v1.1+)
- **Payouts & Beneficiaries (`v1.1`):** Brought in when marketplace disbursement or vendor payout flows need programmatic transfers (requires IPv4 allow-list & `transfer` API key).
- **Balance, Accounts, Holds, Settlement Reporting & Instant Settlement (`v1.2`):** Brought in for finance/reconciliation dashboards (settlement reporting runs in live mode only).
- **Direct API Payment Rails (`v1.2`):** Raw card form + 3DS, Wallet R2P + Reconcile (`k_5`), InstaPay, Kiosk/Cash (Basata, Aman, Cash), standalone BNPL (7 providers), Apple Pay PassKit — brought in once sandbox verification covers docs-only routes.
- **Payment Pages, Product Catalog, Categories & Bulk Batches (`v1.3`):** Brought in for no-code storefront and bulk XLSX billing workflows.
- **POS & Terminals (`kashier-sdk/pos`, `v1.4`):** Brought in as a tree-shakeable subpath export for card-present hardware integrators.

### Never (non-goals)
- **Legacy query-string HPP / `kashier-checkout.js` and Fawry:** Retired/unsupported by Kashier; no epic may re-add them.
- **Fake managed Subscriptions or native Split Payments:** Kashier has neither API; the SDK exposes truthful tokenization/MIT and `connectedAccount` primitives without pretending Kashier hosts billing schedules or commission splits.
- **UI / React / Next.js checkout components:** Keep the SDK strictly backend/core-only (typed `postMessage` contracts only, no UI widgets).
- **Built-in database, ORM, or cron subscription scheduler:** Consuming apps own billing schedules, customer storage, and webhook idempotency persistence.
- **Global singleton client or implicit `process.env` loading:** Every client must be explicitly instantiated.
- **Framework-specific middleware (Elysia/Express/Next route wrappers) in v1.0:** Expose pure Web Standard string/header/object verification helpers instead so any framework integrates in 3 lines.

## Invariants

- **INV-1 — Strict tenant isolation:** Zero module-level mutable state, zero implicit `process.env` reads, and zero credential or config leakage across concurrent `Kashier` instances in the same process.
- **INV-2 — Zero runtime dependencies & Web Standards only:** Production bundle has `0` external runtime dependencies and `0` `node:*` imports — relying strictly on Web Standard `fetch`, `crypto.subtle`, `TextEncoder`, and `AbortSignal` so Node 20+, Bun, and Cloudflare Workers work identically (meeting the Passable floor of **Cross-runtime & packaging quality (OKR-2)**).
- **INV-3 — Fail-closed cryptographic verification:** Every HMAC verification uses constant-time `crypto.subtle.verify`, strict hex validation before decoding, literal `'null'` coercion on absent redirect fields, RFC 3986 value-only encoding on payment webhooks, raw unsorted verification on payout webhooks, and explicit signed-field integrity checks (`status`, `amount`, `currency`, `merchantOrderId`) — rejecting malformed or incomplete signatures rather than passing them (meeting the Passable floor of **Security & wire fidelity (OKR-3)**).
- **INV-4 — No blind retries on financial writes:** Automatic retry/backoff on `429`/`5xx`/network errors defaults strictly to idempotent `GET` reads; non-idempotent financial `POST`/`PUT` mutations never auto-retry by default to eliminate double-charge hazards.
- **INV-5 — No secret leakage in errors or logs:** `secretKey`, `paymentApiKey`, `transferApiKey`, and `Authorization`/`api-key` headers are always redacted from thrown `KashierError` instances, serialized JSON, and debug hooks.
- **INV-6 — Strict public types & verified dual-format package:** Exported public TypeScript surface contains zero `any` escape hatches, and every release passes dual ESM/CJS `.d.mts`/`.d.cts` verification (`attw` and `publint`) at the Passable floor of **Cross-runtime & packaging quality (OKR-2)**.

## Shared nouns and seams

### Shared Nouns

| Noun | What It Is | Major States | System of Record |
| :--- | :--- | :--- | :--- |
| **Merchant Credentials** | Per-tenant config tuple (`merchantId`, `secretKey`, `paymentApiKey`, optional `transferApiKey`, `mode`) | `test` \| `live` (rejects explicit `ksk_test_`/`ksk_live_` mismatch; permits legacy unprefixed Secret Keys) | Consuming app (passed per `Kashier` instance) |
| **Payment Session** | Hosted/embedded v3 checkout session returning `sessionUrl` | 14 `SessionStatus` states (`CREATED` → `OPENED` → `PAID` \| `AUTHORIZED` \| `FAILED` \| `EXPIRED` \| `ABANDONED` \| `REFUNDED` \| `VOIDED` …) | Kashier Core API (`api`) |
| **Order** | Merchant-referenced payment container (`merchantOrderId` / `kashierOrderId`) holding one or more transaction attempts | `INITIATED` \| `CAPTURED` \| `AUTHORIZED` \| `FAILED` \| `REFUNDED` \| `VOIDED` + `reconcilation` (`OK` \| `NA` \| `Failed` \| `Not_Exists`) | Kashier Core API (`api`) & FEP (`fep`) |
| **Transaction** | Individual payment, authorization, capture, void, refund, or reversal attempt under an Order | `SUCCESS` \| `FAILURE` \| `PENDING` + `transactionResponseCode` | Kashier Core API (`api`) & FEP (`fep`) |
| **Card Token** | Reusable tokenized card credential (`cardToken` / `cardDataToken`) scoped to a `customerReference` | `active` \| `deleted` | Kashier FEP (`/v3/cards/*`) & Core API (`/v3/payment/tokenization/*`) |
| **Billing Agreement** | Customer consent record (`agreementId`, `RECURRING` \| `UNSCHEDULED`) authorizing MIT repeat charges | `active` \| `expired` (when card/agreement expires or token deleted) | Kashier Core API & FEP |
| **Webhook Event** | Signed asynchronous notification (`pay`, `authorize`, `capture`, `refund`, `partial_refund`, `void`, `reversal`, or transfer status) | Delivery: `pending` → `retrying` → `delivered` \| `failed` | Kashier Core API (`/v2/webhooks`) |
| **Payment Link** | Shareable fixed-amount or itemized invoice checkout URL (`invoiceItems`, `dueDate`, optional `USD_VIRTUAL`) | `UNPAID` \| `PAID` \| `OVERDUE` \| `EXPIRED` \| soft-deleted (`isDeleted`) | Kashier Core API (`/v2/payment-link`) |
| **Customer** | Reusable buyer profile (`C-...`) linking Payment Links and payment history | `active` \| `deleted` | Kashier Core API (`/v2/customers`) |
| **Kashier Error** | Normalized typed SDK exception wrapping all 8+ Kashier HTTP error shapes, network/timeout failures, and signature errors | Typed subclass hierarchy (`KashierAuthError`, `KashierValidationError`, `KashierConflictError`, `KashierRateLimitError`, `KashierSignatureError`, …) | `kashier-sdk` runtime |

```mermaid
erDiagram
  MERCHANT_CREDENTIALS ||--o{ PAYMENT_SESSION : creates
  MERCHANT_CREDENTIALS ||--o{ WEBHOOK_EVENT : configures_and_verifies
  MERCHANT_CREDENTIALS ||--o{ CUSTOMER : owns
  MERCHANT_CREDENTIALS ||--o{ CARD_TOKEN : vaults_by_customerReference
  CUSTOMER ||--o{ PAYMENT_LINK : billed_via
  CARD_TOKEN ||--o{ BILLING_AGREEMENT : authorizes
  PAYMENT_SESSION ||--o| ORDER : produces
  PAYMENT_LINK ||--o| ORDER : produces
  CARD_TOKEN ||--o{ ORDER : charges_via_CIT_or_MIT
  ORDER ||--|{ TRANSACTION : contains
  ORDER ||--o{ WEBHOOK_EVENT : emits
```

### External Seams

| External System / Contract | What Crosses the Seam | Who Owns the Other Side |
| :--- | :--- | :--- |
| **Kashier Core API** (`[test-]api.kashier.io`) | JSON REST over HTTPS; raw `Authorization` (+ `api-key` on session create); 151 OpenAPI ops + docs-only routes; 8+ error shapes | Kashier |
| **Kashier FEP** (`[test-]fep.kashier.io`) | JSON REST over HTTPS; `Authorization` or `Kashier-Hash` HMAC; order mutations (`PUT /v3/orders/{id}`), Pay-with-Token (`POST /v3/orders`), `/v3/cards/*` | Kashier |
| **Kashier Hosted Checkout** (`payments.kashier.io`) | Browser redirects (`sessionUrl?mode=test\|live`), return URL query strings (`signature`), and iframe `window.postMessage` events | Kashier |
| **Consuming Application (SaaS / Backend)** | Instantiated `Kashier` config, raw HTTP webhook body + `x-kashier-signature` header, redirect query params, optional custom `fetch` | SDK consumer (Bun/Elysia, Next.js, Node 20+, CF Workers) |
| **npm Registry & TS Module Resolution** | Dual ESM/CJS bundles (`dist/*.mjs`, `dist/*.cjs`), paired `.d.mts`/`.d.cts`, subpath exports (`kashier-sdk/webhooks`) | npm / TypeScript / Node / Bun / Wrangler consumers |

```mermaid
flowchart LR
  App["Consuming App (Bun / Node 20+ / Edge)"] -->|"Typed calls + raw webhook body"| SDK["kashier-sdk (Zero-dep Web Standards)"]
  SDK -->|"Authorization (+ api-key)"| API["Kashier Core API (api.kashier.io)"]
  SDK -->|"Authorization or Kashier-Hash"| FEP["Kashier FEP (fep.kashier.io)"]
  API -->|"sessionUrl"| HPP["Kashier Checkout (payments.kashier.io)"]
  HPP -->|"Redirect + signature"| App
  API -->|"Webhook + x-kashier-signature"| App
```

## Journeys

### UJ-1 — Platform SaaS Tenant Subscription & Recurring Billing
1. **SaaS Operator** instantiates the platform's `Kashier` client with platform credentials (**E01**).
2. **Tenant Admin** initiates a subscription; SaaS creates a recurring-consent Payment Session (`saveCard: "forced"`, `agreement`) and redirects/embeds `sessionUrl` (**E02**).
3. **Kashier** sends a signed payment webhook; SaaS verifies `x-kashier-signature` and persists `cardToken` + `agreementId` (**E04**, **E05**).
4. **Billing Job** charges the saved token each cycle via MIT Pay-with-Token and checks `reconcilation` + `status` before ever retrying an ambiguous outcome (**E05**, **E03**).
5. **SaaS Operator** issues full/partial refunds, voids, or token deletions when a tenant cancels (**E03**, **E05**).

### UJ-2 — Multi-Tenant Bring-Your-Own-Kashier (BYOK) Merchant Checkout
1. **Tenant Merchant** saves their own Kashier credentials (`merchantId`, `secretKey`, `paymentApiKey`, `mode`) in the SaaS dashboard; backend instantiates an isolated per-tenant `Kashier` client (**E01**).
2. **SaaS Backend** programmatically registers and tests a tenant-scoped webhook via `/v2/webhooks` (**E04**).
3. **End Customer** pays the tenant via a hosted Payment Session or itemized Payment Link (**E02**, **E06**).
4. **SaaS Backend** verifies the tenant's redirect callback and webhook using that tenant's `paymentApiKey`, reconciles order truth via `orders.search`, and executes refunds/captures on the tenant's behalf (**E02**, **E03**, **E04**).

### UJ-3 — Open-Source Developer Adoption
1. **TypeScript Developer** installs `kashier-sdk` on Node 20+, Bun, or Cloudflare Workers with zero runtime dependency conflicts (**E01**).
2. **Developer** integrates sessions, webhooks, orders, tokens, and payment links with strict autocomplete, typed errors, and copy-pasteable verification helpers (**E01**–**E06**).

```mermaid
flowchart TD
  Start["Tenant connects Kashier in SaaS Dashboard (UJ-2)"] --> Inst["Instantiate per-tenant Kashier client (E01)"]
  Inst --> RegWH["Register & test tenant webhook via /v2/webhooks (E04)"]
  RegWH --> PayChoice{"Checkout channel?"}
  PayChoice -->|"Hosted / iFrame"| Sess["Create Payment Session v3 (E02)"]
  PayChoice -->|"Invoice / Link"| Link["Create Payment Link & Customer (E06)"]
  Sess --> Return["Customer returns -> verify redirect signature (E02)"]
  Link --> WH["Kashier delivers signed webhook (E04)"]
  Return --> WH
  WH --> Reconcile["Reconcile order truth & check reconcilation/UNKNOWN (E03)"]
  Reconcile -->|"Refund / Void / Capture"| Mutate["Execute order mutation (E03)"]
```

## Epic map

**Starting epic: E01 — Core Client, Transport & Security Primitives.** Every other epic depends on its dual-host HTTP transport, raw/HMAC auth layer, typed error hierarchy, Web Crypto primitives, and npm/test harness — and running the 15-minute Kashier sandbox probe during `E01` resolves all 5 OpenAPI-vs-doc drifts before `E02`–`E06` lock wire types.

### E01 — Core Client, Transport & Security Primitives
Delivers the instantiable `Kashier` client, dual-host (`api`/`fep`) HTTP transport, credential/mode-prefix validation, low-level Web Crypto HMAC-SHA256 engine + `Kashier-Hash` request signer, normalized 8-shape error hierarchy, safe `GET`-only retry/timeout logic, Bun/TS/tsdown dual ESM+CJS packaging, and the pre-freeze Kashier sandbox probe script for all SDK consumers.
- **Checkable outcome:** A developer instantiates two concurrent `Kashier` clients (test & live) with zero global state, passes the official `Kashier-Hash` vector (`606a8a13...`), normalizes all 8 error envelopes with secrets redacted, passes unit/contract tests on Node 20+ & Bun (plus `workerd` smoke target), and passes static `attw`/`publint` + zero-`node:*` checks.
- **OKRs moved:** `OKR-1`, `OKR-2`, `OKR-3`
- **Dependencies:** None (foundation epic)
- **Saved for this epic:**
  - Instantiable `new Kashier({ merchantId, secretKey, paymentApiKey, transferApiKey?, mode, timeoutMs?, maxRetries?, fetch? })` with zero `process.env` reads.
  - Raw `Authorization` header (no `Bearer`), automatic `api` vs. `fep` host selection, explicit `ksk_test_`/`ksk_live_` prefix vs. `mode` guard (allowing legacy unprefixed Secret Keys).
  - Injectable custom `fetch` to support static IPv4 egress proxies on serverless/edge and deterministic unit mocking.
  - Run the 15-minute Kashier sandbox probe script to resolve `OQ-1` through `OQ-5` and capture sanitized contract fixtures.

### E02 — Payment Sessions & Checkout
Delivers typed base Payment Sessions v3 creation (`POST /v3/payment/sessions` with dual `Authorization` + `api-key` headers), listing, status inspection (`14` `SessionStatus` values + `"NA"` sentinel handling), typed `allowedMethods`/`defaultMethod` and currency helpers, iframe `postMessage` event types, and timing-safe redirect callback signature verification.
- **Checkable outcome:** Backend creates a Payment Session, embeds or redirects to `sessionUrl`, and verifies return URL signatures with absent fields coerced to literal `'null'` (avoiding Kashier's JS doc bug) and `mode`/`signature` excluded.
- **OKRs moved:** `OKR-1`, `OKR-3`
- **Dependencies:** `E01`
- **Saved for this epic:**
  - Chargeable currencies strictly typed as `'EGP' | 'USD' | 'GBP' | 'EUR'`; display-only `currencyConversionDefault` separate.
  - Serialize `connectedAccount` per sandbox probe outcome (`OQ-1`); validate `customer`/`type`/`merchantRedirect` per `OQ-3`.
  - Document wallet redirect `orderId` UUID mismatch (`windegp/wind-cloudflare#64`) and advise reconciling via `E03`.

### E03 — Orders, Reconciliation & Lifecycle Operations
Delivers canonical order lookup (`GET /v3/payment/orders`), transaction listing/details/export, safe retry/reconciliation helpers (`reconcilation` single-`i` wire field + `UNKNOWN`/`INITIATED` guard), and Refund / Void / Capture / Reversal order mutations.
- **Checkable outcome:** Caller reconciles any order (including HTTP `200` declined or `UNKNOWN` orders), determines unambiguously whether retry is safe, and executes full/partial Refund, Void/Release, Capture (`autoVoid`), or POS/BNPL Reversal against a Kashier order.
- **OKRs moved:** `OKR-1`, `OKR-3`
- **Dependencies:** `E01`
- **Saved for this epic:**
  - Handle HTTP `200` declines and `reconcilation: "OK"` on confirmed failures explicitly (`isSafeToRetry` helper).
  - Route mutations via guide-canonical `PUT fep/v3/orders/{orderId}` or dedicated `PUT api/v3/payment/*` per sandbox probe `OQ-5`.

### E04 — Webhooks Verification & Management
Delivers standalone (`kashier-sdk/webhooks`) and client-bound timing-safe webhook verification — covering Payment webhooks (sorted `signatureKeys`, strict RFC 3986 `%20`/`%7C`, signed-field integrity guard, ignoring `data.hash`, verified against official vector `9610477b...`), Payout webhooks (`transferApiKey`, unsorted/raw, `openForReturn` helper), and unified mixed-endpoint dispatching — plus full `/v2/webhooks` management CRUD, events catalog, transaction/transfer delivery logs, resend (`429`-aware), and test delivery.
- **Checkable outcome:** A multi-tenant SaaS programmatically registers, tests, and resends per-tenant webhooks via `/v2/webhooks`, and verifies incoming raw payment and payout webhooks (passing vector `9610477b...`) in constant time on Node 20+, Bun, and Cloudflare Workers without `URLSearchParams` bugs.
- **OKRs moved:** `OKR-1`, `OKR-2`, `OKR-3`
- **Dependencies:** `E01`
- **Saved for this epic:**
  - Tree-shakeable subpath export `kashier-sdk/webhooks` for lightweight edge/webhook handlers.
  - Explicit JSDoc & types flagging exact-match event subscriptions (`refund` does not include `partial_refund`), `event: "pay"` with `status: "FAILURE"`, and `200`/`409` ACK semantics.

### E05 — Saved Cards & Recurring Billing (CIT / MIT)
Delivers customer checkout token APIs (`/v3/cards/*` on `fep`), merchant-wide token audit/export/delete APIs (`/v3/payment/tokenization/tokens*` on `api`), recurring-consent extensions to `E02`'s session options (`agreement`, `interactionSource`), and CIT (`ECOMMERCE` + CVV `securityCode` + 3DS) / MIT (`MOTO` & recurring agreement) Pay-with-Token charging (`POST fep/v3/orders`).
- **Checkable outcome:** SaaS saves a tenant's card during initial checkout, retrieves masked cards on file, executes subsequent MIT recurring charges with `agreementId` without CVV/3DS, surfaces `MEEZA_NOT_ALLOWED` cleanly, and deletes revoked tokens from either customer or admin scope.
- **OKRs moved:** `OKR-1`, `OKR-3`
- **Dependencies:** `E01`, `E02`, `E04`
- **Saved for this epic:**
  - Apply sandbox probe outcomes for `/v3/cards/*` auth headers (`OQ-2`) and `CONTAUTH` vs. `RECURRING` + `planId`/`plandId` (`OQ-4`).
  - No `ccvToken` field; surface `MEEZA_NOT_ALLOWED` cleanly as a typed reason code.

### E06 — Payment Links, Customers & Reference Helpers
Delivers fixed and itemized Payment Links (`/v2/payment-link` CRUD, share, re-share, create-and-share, stats, events, `USD_VIRTUAL`), Customer profile management (`/v2/customers` CRUD, customer payment links, audit logs), and read-only reference helpers (`/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate`, and `/merchant/installments/*` bank/plan lookups).
- **Checkable outcome:** A tenant creates and shares an itemized invoice Payment Link (including virtual foreign currency) linked to a `C-...` Customer, queries live processing fees/exchange rates/bank installment plans (handling the `minimunInstallmentAmount` wire typo), and tracks link payment status.
- **OKRs moved:** `OKR-1`, `OKR-3`
- **Dependencies:** `E01`
- **Saved for this epic:**
  - Use verified `invoiceItems` field name and `USD_VIRTUAL` underscore convention.
  - Defer XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/customers/import`) to v1.3 unless explicitly pulled in during `E06` inception.
  - Handle unwrapped success envelope on `GET /v3/payment/exchange-rate` vs. standard error envelope.

## Deferred decisions and risks

### Open Questions & Deferred Decisions

| ID & Handle | Decision / Question | Owner / Settling Epic | Needed By |
| :--- | :--- | :--- | :--- |
| **OQ-1 — `connectedAccount` wire format** | Confirm via sandbox probe whether `POST /v3/payment/sessions` expects `string` (`openapi.yaml`) or `{ merchantId }` (`connected-accounts.md` & `PayWithTokenRequest`) | `E01` sandbox probe → `E02` | Before `E02` type freeze |
| **OQ-2 — `/v3/cards/*` auth headers** | Confirm via sandbox probe whether `GET /v3/cards/customer` & `DELETE /v3/cards/tokens/{token}` require `Authorization` + `Kashier-Hash` (docs) or `Kashier-Hash` only (OpenAPI), plus `merchantId` param on `DELETE` | `E01` sandbox probe → `E05` | Before `E05` type freeze |
| **OQ-3 — Payment Session `customer` / `type` / `agreement` / `merchantRedirect`** | Confirm via sandbox probe whether `customer` is optional without `saveCard`, accepted `type` values (`"external"` vs. `"one-time"`), raw vs. URI-encoded `merchantRedirect`, and `order` vs. `merchantOrderId` on recurring sessions | `E01` sandbox probe → `E02` | Before `E02` type freeze |
| **OQ-4 — Pay-with-Token `CONTAUTH` vs. `RECURRING` & `planId`** | Confirm via sandbox probe whether MIT recurring charges expect `CONTAUTH` (`recurring.md`) or `RECURRING` (`pay-with-token.md`), and `installments.planId` vs. OpenAPI `plandId` | `E01` sandbox probe → `E05` | Before `E05` type freeze |
| **OQ-5 — Order mutation paths & `REVERSAL` / `autoVoid`** | Confirm via sandbox probe whether `PUT api/v3/payment/{refund,void,capture,reversal}/{orderId}` matches `PUT fep/v3/orders/{orderId}`, whether FEP accepts `REVERSAL`, and `autoVoid`/`targetTransactionId` behavior | `E01` sandbox probe → `E03` | Before `E03` type freeze |
| **OQ-6 — Wire-typo & sentinel helper pattern** | Direction agreed: preserve exact Kashier wire keys (`reconcilation`, `minimunInstallmentAmount`, `"NA"`) in raw response types **and** provide clean typed helpers/normalized getters (e.g., `isSafeToRetry(order)`). Exact API shape to be locked in Architecture Spine. | Winston (`arch-spine`) | Before `E01` implementation |

### Initiative-Wide Risks

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Upstream Kashier API / doc drift without changelog notices** | Silent breakage in serializers or response types | Never blindly codegen from `openapi.yaml`; verify 5 drifts via `E01` sandbox probe, keep recorded contract fixtures, and add periodic `openapi.yaml` diff checks (`OKR-3`). |
| **Double-charging on ambiguous `UNKNOWN`/`INITIATED` outcomes** | Financial loss & merchant trust failure | Enforce **No blind retries on financial writes (INV-4)** and ship explicit `reconcilation` + `status` retry-safety helpers in `E03`. |
| **Live Secret Key IPv4 allow-list blocking serverless/edge deployments** | Go-live outage for Cloudflare Workers / Vercel users | Support injectable `fetch` (`E01`) for static egress proxies and surface `KashierAuthError` diagnostics + clear IPv4 allow-list documentation. |
| **Sandbox coverage gaps (live-only settlements, unavailable installments/kiosk)** | Untestable code paths in test mode | Stage live-only Settlement Reporting & Direct API rails in `v1.2`; test v1.0 installment reads with recorded contract fixtures plus sandbox where enabled. |
