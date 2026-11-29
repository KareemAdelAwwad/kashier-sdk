---
type: epic
title: "Payment Links, Customers & Reference Helpers"
parent: initiative-kashier-sdk-v1
covers:
  - R6
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
companions: []
after:
  - epic-01-core-client
refined: false
risk: medium
---

# Payment Links, Customers & Reference Helpers

## Description

Deliver fixed and itemized Payment Links (`/v2/payment-link` CRUD, share, re-share, create-and-share, stats, events, `invoiceItems`, `USD_VIRTUAL`), reusable `C-...` Customer profile management (`/v2/customers` CRUD, customer payment links, audit logs), and read-only reference helpers (`/v2/constants/*`, `/v2/payment-fees/calculate`, `/v2/discounts`, `/v3/payment/exchange-rate`, and `/merchant/installments/*` bank/plan lookups preserving `minimunInstallmentAmount` with helpers), plus opt-in sandbox integration coverage.

## Outcome

Tenants create, share, and track fixed or itemized invoice Payment Links tied to reusable Customer profiles and query live fees, exchange rates, discounts, and bank installment plans without hand-rolled glue (`OKR-1`, `OKR-3`).

## Done when

- Fixed and itemized Payment Link endpoints (using verified `invoiceItems` and `USD_VIRTUAL` conventions) and Customer profile endpoints pass offline contract tests and opt-in sandbox tests (`UJ-2`, `OKR-3`).
- Read-only reference helpers handle both authenticated and unauthenticated modes (`AD-2`), unwrap/preserve envelopes accurately (including unwrapped `GET /v3/payment/exchange-rate` success responses), and preserve `minimunInstallmentAmount` with companion helpers (`AD-5`).
- All exported types compile with zero `any` under `tsconfig.build.json` (`INV-6`).

## Boundaries

- Belongs to sibling epics: Core client, HTTP transport, auth modes, shared `ChargeCurrency` types, and 8-shape error normalizer (`epic-01-core-client`); Payment Sessions (`epic-02-payment-sessions`); Order reconciliation (`epic-03-orders-reconciliation`); Webhooks (`epic-04-webhooks`); Saved Card tokens scoped by `customerReference` (`epic-05-tokens-recurring`).
- Local non-goals: No standalone Invoices API (Kashier models invoices via `/v2/payment-link`), no Payment Pages or Product Catalog (v1.3), and XLSX bulk-import endpoints (`/v2/paymentRequest/import`, `/v2/customers/import`) remain deferred to v1.3 unless pulled in during `E06` refinement.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R6), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections Shared nouns and seams, Journeys (UJ-2), Epic map (E06)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-5), Contract index, Capability map

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, HTTP transport, authenticated and unauthenticated request modes, shared `ChargeCurrency` types, 8-shape error normalizer, and opt-in sandbox harness.
