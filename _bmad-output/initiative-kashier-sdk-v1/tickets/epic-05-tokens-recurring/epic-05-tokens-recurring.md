---
type: epic
title: "Saved Cards & Recurring Billing (CIT / MIT)"
parent: initiative-kashier-sdk-v1
covers:
  - R5
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
companions: []
after:
  - epic-01-core-client
  - epic-02-payment-sessions
  - epic-04-webhooks
refined: false
risk: high
---

# Saved Cards & Recurring Billing (CIT / MIT)

## Description

Deliver customer checkout token APIs (`/v3/cards/*` on `fep`), merchant-wide token audit, export, and delete APIs (`/v3/payment/tokenization/tokens*` on `api`), recurring-consent extensions to `E02`'s Payment Sessions options (`agreement`, `interactionSource`), and CIT (`ECOMMERCE` + CVV `securityCode` + 3DS) and MIT (`MOTO` and recurring agreement) Pay-with-Token charging (`POST fep/v3/orders`), surfacing `MEEZA_NOT_ALLOWED` cleanly and omitting any non-existent `ccvToken` field, plus opt-in sandbox integration coverage.

## Outcome

SaaS platforms vault a tenant's card during initial checkout, retrieve masked saved cards, execute recurring MIT charges with `agreementId` without CVV/3DS, surface `MEEZA_NOT_ALLOWED` as a typed reason code, and revoke tokens cleanly from customer or merchant admin scope (`OKR-1`, `OKR-3`).

## Done when

- Recurring-consent session creation extends `E02`'s session options per `OQ-3` probe outcomes and pairs cleanly with `E04`'s verified payment webhook token/agreement payload types (`UJ-1`).
- Customer (`/v3/cards/*`) and merchant admin (`/v3/payment/tokenization/*`) token APIs apply verified `OQ-2` auth headers and pass contract and opt-in sandbox tests (`OKR-3`).
- CIT and MIT Pay-with-Token charging applies verified `OQ-4` (`CONTAUTH` vs. `RECURRING` and `planId`/`plandId`) wire shapes, enforces zero default retries (`INV-4`, `AD-7`), surfaces `MEEZA_NOT_ALLOWED` cleanly, and passes contract and opt-in sandbox tests (`OKR-1`, `OKR-3`).

## Boundaries

- Belongs to sibling epics: Core client, dual-host transport, `Kashier-Hash` signer, and shared status types (`epic-01-core-client`); Base Payment Sessions v3 and redirect verification (`epic-02-payment-sessions`); Order reconciliation and refund/void/capture mutations (`epic-03-orders-reconciliation`); Webhook verification (`epic-04-webhooks`).
- Local non-goals: No fake managed Subscriptions API, no built-in billing schedule/cron/database persistence, and no `ccvToken` field.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R5), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections Shared nouns and seams, Journeys (UJ-1), Epic map (E05), Deferred decisions and risks (OQ-2, OQ-3, OQ-4)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-4, AD-6, AD-7, AD-10), Contract index, Capability map
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-2, OQ-3, OQ-4

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, dual-host `api`/`fep` transport, `Kashier-Hash` signer, shared status types, opt-in sandbox harness, and sandbox probe outcomes for `OQ-2`, `OQ-3` recurring fields, and `OQ-4`.
- Waits on `epic-02-payment-sessions` because: Extends base Payment Sessions v3 creation options with recurring `agreement` and `interactionSource` parameters.
- Waits on `epic-04-webhooks` because: Consumes verified payment webhook payload types delivering `cardToken` and `agreementId` after initial checkout.
- Decision: 2026-11-29 — `OQ-2` and `OQ-3` recurring fields settled by `E01` sandbox probe ADR (`docs/decisions/adr-sandbox-probe-wire-contracts.md`, fixtures in `test/contract/fixtures/probe-summary.json`): `GET fep/v3/cards/customer` and `DELETE fep/v3/cards/tokens/{token}` accept `Kashier-Hash` alone (`Authorization` optional) and `DELETE` requires the `merchantId` query parameter; recurring sessions on `POST /v3/payment/sessions` accept both `order` and `merchantOrderId`.
- Decision: 2026-11-29 — `OQ-4` is recorded as `account_gated` by the `E01` sandbox probe (`POST fep/v3/orders` fails card-brand lookup with HTTP `404 Unsupported Card Brand` on synthetic tokens before validating `CONTAUTH` vs. `RECURRING` or `installments.planId` vs. `plandId`); per `OKR-3` and `docs/decisions/adr-sandbox-probe-wire-contracts.md`, `E05` resolves `OQ-4` via safe union typing or Kashier support / vaulted 3DS sandbox token confirmation (`KASHIER_TEST_CARD_TOKEN`) during `E05` inception.
