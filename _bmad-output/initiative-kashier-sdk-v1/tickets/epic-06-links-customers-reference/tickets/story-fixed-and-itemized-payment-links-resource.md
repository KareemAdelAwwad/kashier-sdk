---
id: 2
type: story
title: "Fixed and itemized Payment Links resource"
parent: epic-06-links-customers-reference
covers: [R1, R4]
after: [1]
refined: true
hitl: false
risk: medium
---

# Fixed and itemized Payment Links resource

## Description

Builds on Story 1's shared internal validation primitives and `client.customers` foundation to deliver full `R1` and the `payment-links` modular slice of `R4` (`AD-35`, `AD-36`): attaches a privately constructed, frozen `client.paymentLinks` resource covering all `11` `/v2/payment-link*` operations on `api` with raw `secretKey` auth, fixed and itemized `invoiceItems` support (rejecting simultaneous `invoiceItems` + `items`), `USD_VIRTUAL` virtual currencies, `{ paymentLink }` `PUT` wrapping, sharing/re-sharing, statistics, events, async export, and `0`-retry mutation safety. Completes the offline `UJ-2` Customer-to-Payment-Link invoicing journey that Story 3 locks into the final package manifest and isolation gates.

## Requirements

1. **Fixed and itemized Payment Link creation, `createAndShare`, and `USD_VIRTUAL` serialization** (R1, R4)
   **Given** an instantiated `Kashier` client and callers creating fixed or itemized Payment Links (including `invoiceItems`, `extraFees`, `dueDate` ISO 8601, `labels`, and virtual currencies such as `USD_VIRTUAL`) via `client.paymentLinks.create()` and `createAndShare()`
   **When** valid or invalid create payloads are submitted
   **Then** `client.paymentLinks` is frozen (`Object.isFrozen(client.paymentLinks) === true`), both operations route to `POST /v2/payment-link` and `POST /v2/payment-link/create-and-share` on `api` with raw `Authorization: <secretKey>` (no `Bearer ` prefix), preserve virtual-currency response fields (`virtualAmount`, `virtualCurrency`, `virtualExchangeRate`, `virtualRateRecordedAt`), and default strictly to `0` retries with zero fabricated `Idempotency-Key` headers
   **And** invalid inputs — including non-positive `totalAmount`, simultaneous `invoiceItems` and legacy `items`, invalid `invoiceItems` entries, invalid `dueDate`, or `createAndShare()` lacking both `customer.emailAddress` and `customer.phoneNumber` — fail pre-flight with `KashierConfigError` before issuing any HTTP request.

2. **Payment Link read, update (`{ paymentLink }` wrapper), soft-delete, share, and re-share lifecycle** (R1)
   **Given** an instantiated `Kashier` client operating on existing Payment Links
   **When** callers invoke `list()`, `get()`, `update()`, `delete()`, `share()`, and `reshare()`
   **Then** `list()` (`GET /v2/payment-link`) whitelists query filters and strips runtime `undefined` keys, `get()` (`GET /v2/payment-link/{paymentLinkId}`) validates and URL-encodes `{paymentLinkId}` with safe `GET` retries, and `update()` (`PUT /v2/payment-link/{paymentLinkId}`) wraps validated editable fields inside `{ paymentLink: { ... } }`
   **And** `update()`, `delete()` (`DELETE /v2/payment-link/{paymentLinkId}` soft-delete), `share()` (`POST /v2/payment-link/share` requiring `operation: 'email' | 'sms'`, `urlIdentifier`, `key`), and `reshare()` (`POST /v2/payment-link/re-share` requiring non-empty `paymentLinkIds`) all default strictly to `0` retries with zero `Idempotency-Key` headers and reject traversal/empty IDs or invalid params pre-flight with `KashierConfigError`.

3. **Statistics, events, async export, and root constant exports** (R1, R4)
   **Given** callers invoking `client.paymentLinks.getStatistics()`, `listEvents()`, and `export()`, plus applications importing Payment Link constants from root `kashier-sdk`
   **When** these operations and imports are exercised
   **Then** `getStatistics()` (`GET /v2/payment-link/statistics`) and `listEvents()` (`GET /v2/payment-link/{paymentLinkId}/events`) inherit safe `GET` retries, strip runtime `undefined` query params, and honor trailing `RequestOptions`, while `export()` (`POST /v2/payment-link/export`) sends whitelisted filter query params with `0` default retries and zero `Idempotency-Key`
   **And** `PAYMENT_LINK_TYPES`, `PAYMENT_LINK_STATES`, `PAYMENT_LINK_STATUSES`, `PAYMENT_LINK_VIRTUAL_CURRENCIES`, and `PAYMENT_LINK_SHARE_OPERATIONS` are exported from root `kashier-sdk`, while `createPaymentLinksResource` is never exported publicly.

4. **Error normalization, secret redaction, and modular strict-type offline gates** (R1, R4)
   **Given** simulated Kashier errors across all `8` error envelopes, protected auth-header override attempts, and telemetry hooks during `client.paymentLinks` calls
   **When** offline verification runs on Node 20+ and Bun alongside lint and strict Web-Standard typechecks
   **Then** all `8` error envelopes normalize into `KashierError` subclasses with `secretKey` and `Authorization` redacted across error messages, `toJSON()`, and telemetry hooks, and caller `options.headers` cannot overwrite SDK-managed `Authorization`
   **And** the `payment-links` directory stays modular (`<= ~500` lines per file, strictly acyclic, zero sibling imports from `customers` or other resources, zero `node:*`/`process.env`, zero exported `any`), and `biome check .`, `typecheck:build`, `typecheck`, `npm test`, and `bunx --bun vitest run` all pass.

## Boundaries

- Must not change: Story 1's `src/core/validation.ts` contract, `client.customers` behavior, existing `E01`–`E05` resources, and `kashier-sdk/webhooks` subpath isolation must remain intact; `client.reference` is not yet attached in this story.
- Out of scope for this story: Standalone Invoices API (Kashier models invoices via `/v2/payment-link`), Reference helpers (`client.reference`, Story 3), `audit:dist` / Miniflare `workerd` E06 expansion (Story 3), live sandbox probes (Story 4), and XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/paymentRequest/saveInvoice`, deferred to `v1.3`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/epic-06-links-customers-reference.md, sections Requirements (R1, R4), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-4, AD-5, AD-7), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/arch-epic-links-customers-reference.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-35, AD-36)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml, sections module_layout, public_exports, resources (paymentLinks)

## Notes

- Risk reason (medium): Payment Links carry Kashier's richest request/response surface (`11` routes, itemized `invoiceItems` vs. `items` mutual exclusion, `USD_VIRTUAL` fields, and `{ paymentLink }` `PUT` wrapper) where subtle serialization mistakes would break `UJ-2` invoicing workflows.
