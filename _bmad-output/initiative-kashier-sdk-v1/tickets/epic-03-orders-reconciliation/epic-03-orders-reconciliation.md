---
type: epic
title: "Orders, Reconciliation & Lifecycle Operations"
parent: initiative-kashier-sdk-v1
covers:
  - R3
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
companions: []
after:
  - epic-01-core-client
refined: false
risk: high
---

# Orders, Reconciliation & Lifecycle Operations

## Description

Deliver canonical order lookup (`GET /v3/payment/orders`), transaction listing, details, and export, raw-faithful `reconcilation` (single-`i`) types paired with explicit retry-safety companion helpers (`isSafeToRetry` / `getReconciliationStatus` handling HTTP `200` declines, `reconcilation: "OK"` on confirmed failures, and non-terminal `UNKNOWN`/`INITIATED` states), and Refund, Void, Capture, and Reversal order mutations routed per `E01` sandbox probe `OQ-5`, plus opt-in sandbox integration coverage.

## Outcome

Callers reconcile any Kashier order truthfully — including HTTP `200` declines and ambiguous `UNKNOWN` outcomes — determine unambiguously whether retry is safe without risking double charges, and execute full/partial refunds, voids, captures, and reversals cleanly (`OKR-1`, `OKR-3`).

## Done when

- Canonical order lookup and transaction read/export endpoints return raw-faithful wire types (never throwing on HTTP `200` business declines, `AD-4`, `AD-5`) and pass offline contract tests on Node 20+ and Bun.
- Explicit retry-safety helpers distinguish confirmed failures, terminal successes, and non-terminal `UNKNOWN`/`INITIATED` outcomes (`0` blind retries on financial mutations, `INV-4`, `AD-7`).
- Refund, Void, Capture (`autoVoid`), and Reversal mutations align to verified `OQ-5` sandbox probe findings (`PUT fep/v3/orders/{orderId}` vs. `PUT api/v3/payment/*`) and pass contract and opt-in sandbox integration tests (`OKR-3`).

## Boundaries

- Belongs to sibling epics: Core transport, `GET`-only retry engine, 8-shape error normalizer, and shared status/sentinel types (`epic-01-core-client`); Payment Sessions (`epic-02-payment-sessions`); Webhook delivery logs and verification (`epic-04-webhooks`); Saved card MIT/CIT charging (`epic-05-tokens-recurring`); Payment Links and reference helpers (`epic-06-links-customers-reference`).
- Local non-goals: No automatic retries on financial mutations (`INV-4`), no runtime property renaming/proxying of wire keys (`AD-5`), and no settlement/balance reporting (deferred to v1.2).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R3), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections Shared nouns and seams, Journeys (UJ-1, UJ-2), Epic map (E03), Deferred decisions and risks (OQ-5)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-5, AD-7, AD-10), Contract index, Capability map
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, section OQ-5

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, dual-host `api`/`fep` transport, 8-shape error normalizer, shared status and `"NA"` sentinel helpers, opt-in sandbox harness, and sandbox probe outcomes for `OQ-5`.
- Decision: 2026-11-29 — `OQ-5` settled by `E01` sandbox probe ADR (`docs/decisions/adr-sandbox-probe-wire-contracts.md`, fixtures in `test/contract/fixtures/probe-summary.json`): `REFUND` and `CAPTURE` (`autoVoid`) reach order lookup on both `PUT fep/v3/orders/{orderId}` and `PUT api/v3/payment/{refund,capture}/{orderId}`; `VOID` must route to `PUT fep/v3/orders/{orderId}` (`api` route returns `Not Found`); `REVERSAL` must route to `PUT api/v3/payment/reversal/{orderId}` (`fep` rejects `REVERSAL` with HTTP `400` even with a `transaction` payload).
