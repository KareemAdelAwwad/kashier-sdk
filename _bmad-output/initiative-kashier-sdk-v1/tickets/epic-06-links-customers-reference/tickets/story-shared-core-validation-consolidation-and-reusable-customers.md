---
id: 1
type: story
title: "Shared core validation consolidation and reusable Customers resource"
parent: epic-06-links-customers-reference
covers: [R2, R4]
after: ['1.1', '1.2']
refined: true
hitl: false
risk: medium
---

# Shared core validation consolidation and reusable Customers resource

## Description

Delivers the `src/core/validation.ts` consolidation and `customers` slice of `R4` (`E05` `F-06`, `AD-35`) alongside full `R2` (`client.customers`, `AD-37`): extracts duplicated pre-flight validation primitives into one internal core module shared by core config validation and existing `E02`–`E05` resource validators (without importing it from the standalone webhooks subpath or exporting it publicly), and attaches a privately constructed, frozen `client.customers` resource covering all `9` `/v2/customers*` operations on `api` with raw `secretKey` auth, strict path-segment guards, `0` default retries on mutations, and a self-contained customer payment-links record type. Establishes the consolidated validation primitives and Customer profile foundation that Story 2's Payment Links build on.

## Requirements

1. **Shared internal validation consolidation with zero regressions and zero public/subpath leakage** (R4)
   **Given** the existing core auth validator and `E02`–`E05` resource validators (sessions, orders, webhooks management, and tokens) alongside the standalone `kashier-sdk/webhooks` subpath
   **When** duplicated string, control-character, path-segment, HTTP/HTTPS URL, integer/number, boolean, sort-type, currency, and ISO date/range guards are consolidated into the internal core validation module and consumed by core auth, `E02`–`E05` validators, and `customers`
   **Then** all existing `E01`–`E05` offline unit and contract tests continue to pass identically on Node 20+ and Bun with invalid inputs throwing `KashierConfigError` without echoing raw secrets, tokens, or PII
   **And** none of the internal validation primitives or `createCustomersResource` are exported from the root `kashier-sdk` entrypoint or `kashier-sdk/webhooks`, and the standalone webhooks subpath imports zero modules from core validation or `customers`.

2. **Private frozen `client.customers` CRUD lifecycle and `0`-retry mutation safety** (R2, R4)
   **Given** an instantiated `Kashier` client configured with test or live merchant credentials
   **When** a tenant invokes `client.customers.create()`, `list()`, `get()`, `update()`, and `delete()` against `/v2/customers` and `/v2/customers/{id}` on `api`
   **Then** `client.customers` is frozen (`Object.isFrozen(client.customers) === true`), every call sends raw `Authorization: <secretKey>` with no `Bearer ` prefix (and cannot be overwritten by caller `options.headers`), `list()` whitelists query filters and strips runtime `undefined` keys, and trailing `RequestOptions` (timeout, signal, custom headers) are honored
   **And** `create()`, `update()`, and `delete()` default strictly to `0` automatic retries (retrying only when caller passes explicit `options.maxRetries > 0`) and never emit fabricated `Idempotency-Key` headers, while `GET` reads inherit safe `GET` retries and `CUSTOMER_COMMUNICATION_CHANNELS` is exported from root `kashier-sdk`.

3. **Customer sub-resources, async exports, and strict pre-flight input & path-segment guards** (R2, R4)
   **Given** callers invoking `client.customers.listPaymentLinks()`, `listAuditLogs()`, `export()`, and `exportBatch()`, or passing invalid inputs (empty/traversal `{id}` like `"../admin"` or control characters, empty `name`, invalid `preferredCommunicationChannel`, malformed `customFields`, invalid `sortType`, or inverted `startDate`/`endDate` ranges)
   **When** the calls execute
   **Then** `listPaymentLinks()` (`GET /v2/customers/{id}/payment-links`), `listAuditLogs()` (`GET /v2/customers/audit-logs/{id}`), and `export()` (`GET /v2/customers/export-async`) route on `api` with safe `GET` retries and stripped `undefined` query params, while `exportBatch()` (`POST /v2/customers/export-batch-async`) defaults to `0` retries with zero `Idempotency-Key`
   **And** invalid `{id}` or body/query inputs fail pre-flight with `KashierConfigError` before issuing any network request, and the customer payment-links record type remains self-contained within the `customers` domain with zero sibling imports from other resources.

4. **Error normalization, secret redaction, and modular strict-type offline gates** (R2, R4)
   **Given** simulated Kashier error responses across all `8` documented error envelopes, network failures, and telemetry hooks during `client.customers` calls
   **When** offline verification runs on Node 20+ and Bun alongside lint and strict Web-Standard typechecks (`tsconfig.build.json` with `exactOptionalPropertyTypes: true` and `types: []`)
   **Then** all `8` error envelopes normalize into the typed `KashierError` hierarchy with `secretKey`, `Authorization`, and sensitive fields redacted across error messages, `toJSON()`, and telemetry hooks
   **And** every file in `customers` stays modular (`<= ~500` lines, acyclic, zero `node:*` imports, zero `process.env` reads, zero exported `any`), and `biome check .`, `typecheck:build`, `typecheck`, `npm test`, and `bunx --bun vitest run` all pass.

## Boundaries

- Must not change: Existing `E01`–`E05` public exports, error behavior, and `kashier-sdk/webhooks` subpath isolation (`15` exports, zero `HttpClient` or core-validation coupling) must remain intact; `client.paymentLinks` and `client.reference` are not yet attached in this story.
- Out of scope for this story: Payment Links (`client.paymentLinks`, Story 2), Reference helpers (`client.reference`, Story 3), `audit:dist` / Miniflare `workerd` E06 expansion (Story 3), live sandbox probes (Story 4), and XLSX bulk-import endpoints (`/v2/customers/import`, `/v2/customers/savecustomers`, deferred to `v1.3`).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/epic-06-links-customers-reference.md, sections Requirements (R2, R4), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-4, AD-5, AD-7), Consistency conventions, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/arch-epic-links-customers-reference.md, sections Codebase grounding, Story seam contracts, Invariants and decisions (AD-35, AD-37)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml, sections core_extensions, module_layout, public_exports, resources (customers)

## Notes

- Risk reason (medium): Refactoring shared validation primitives touches `src/core/auth.ts` and five shipped `E02`–`E05` resource validators alongside attaching a new `9`-route `client.customers` resource; full `E01`–`E05` offline regression coverage guards against subtle error-message or edge-case drift.
