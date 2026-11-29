---
type: epic
title: "Webhooks Verification & Management"
parent: initiative-kashier-sdk-v1
covers:
  - R4
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
companions: []
after:
  - epic-01-core-client
refined: false
risk: high
---

# Webhooks Verification & Management

## Description

Deliver standalone (`kashier-sdk/webhooks`) and client-bound timing-safe webhook verification — covering Payment webhooks (alphabetically sorted `data.signatureKeys`, strict RFC 3986 value-only `%20`/`%7C` encoding escaping `!'()*`, mandatory signed-field presence guard for `status`/`amount`/`currency`/`merchantOrderId`, ignoring `data.hash`), Payout webhooks (`transferApiKey`, unsorted raw), and a unified mixed-endpoint dispatcher — plus full `/v2/webhooks` management CRUD, events catalog, transaction and transfer delivery logs, `429`-aware resend, and test delivery, extending the dual ESM/CJS build and CI gates for `./webhooks`.

## Outcome

Multi-tenant SaaS applications programmatically register, test, and resend per-tenant webhooks and verify incoming payment and payout webhooks in constant time on Node 20+, Bun, and Cloudflare Workers via a lightweight tree-shakeable `kashier-sdk/webhooks` subpath (`OKR-1`, `OKR-2`, `OKR-3`).

## Done when

- Payment webhook verification passes official vector `9610477b...`, rejects tampered/missing required `signatureKeys` fields, and avoids `URLSearchParams` encoding bugs; payout webhook verification passes unsorted raw vectors and surfaces `openForReturn` semantics (`INV-3`, `AD-6`, `OKR-3`).
- `kashier-sdk/webhooks` subpath builds cleanly as dual ESM/CJS with paired `.d.mts`/`.d.cts`, `0` `node:*` imports, `0` `attw --pack .` / `publint` errors, and passes Miniflare (`workerd`) smoke verification alongside Node 20+ and Bun (`OKR-2`, `AD-9`).
- `/v2/webhooks` CRUD, events catalog, delivery logs, `429`-aware resend, and test delivery pass contract and opt-in sandbox tests, and typed payment webhook payloads expose `cardToken` and `agreementId` fields for `epic-05-tokens-recurring` (`OKR-1`, `OKR-3`).

## Boundaries

- Belongs to sibling epics: Core HTTP transport, Web Crypto HMAC engine, and base `tsdown`/CI pipeline (`epic-01-core-client`); Redirect callback signature verification (`epic-02-payment-sessions`); Order reconciliation (`epic-03-orders-reconciliation`); Recurring token persistence and MIT charging (`epic-05-tokens-recurring`).
- Local non-goals: No framework-specific route middleware (Elysia/Express/Next wrappers), no built-in webhook idempotency database, and no Payout/Transfer REST APIs (deferred to v1.1; payout webhook signature verification ships here so mixed endpoints stay safe).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R4), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Journeys (UJ-1, UJ-2), Epic map (E04)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-4, AD-6, AD-9), Structural seed and operations, Contract index, Capability map

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, HTTP transport, Web Crypto HMAC engine, opt-in sandbox harness, and subpath-ready dual ESM/CJS `tsdown` build pipeline for `kashier-sdk/webhooks`.
