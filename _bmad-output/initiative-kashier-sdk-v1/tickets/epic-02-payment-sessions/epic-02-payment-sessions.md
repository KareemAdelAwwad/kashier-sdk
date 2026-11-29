---
type: epic
title: "Payment Sessions & Checkout"
parent: initiative-kashier-sdk-v1
covers:
  - R2
sources:
  - _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md
  - _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md
  - docs/decisions/adr-sandbox-probe-wire-contracts.md
companions: []
after:
  - epic-01-core-client
refined: false
risk: medium
---

# Payment Sessions & Checkout

## Description

Deliver typed base Payment Sessions v3 creation (`POST /v3/payment/sessions` with dual `Authorization` + `api-key` headers), listing, and status inspection (`14` `SessionStatus` states plus `"NA"` sentinel handling), typed `allowedMethods`/`defaultMethod` and chargeable vs. display currency helpers, iframe `postMessage` event types, and timing-safe redirect callback signature verification (coercing absent fields to literal `'null'` and excluding `mode`/`signature`), plus opt-in sandbox integration coverage.

## Outcome

Backends create and inspect v3 Payment Sessions returning `sessionUrl` and verify checkout return URL signatures in constant time without hitting Kashier's documented JavaScript `'null'` bug, advancing `UJ-1` and `UJ-2` checkout flows with verified wire types (`OKR-1`, `OKR-3`).

## Done when

- Payment Session creation, listing, and status lookup pass offline contract tests against `E01`-captured fixtures (`OQ-1`, `OQ-3`) and opt-in test-mode sandbox integration tests (`OKR-3`).
- Timing-safe redirect callback verifier passes official and edge-case vectors (including absent fields serialized as literal `'null'`, fixed 10-field non-alphabetical order, and `mode`/`signature` exclusion) under both `verify*` (boolean) and `parse*`/`assert*` (throws `KashierSignatureError`) semantics (`INV-3`, `AD-6`).
- Base session option types cleanly support downstream recurring-consent extension by `epic-05-tokens-recurring`, and wallet redirect `orderId` UUID mismatch guidance is documented in JSDoc (`OKR-1`).

## Boundaries

- Belongs to sibling epics: Core transport, Web Crypto HMAC engine, `ChargeCurrency`, and generic `"NA"` sentinel helpers (`epic-01-core-client`); Order reconciliation and mutations (`epic-03-orders-reconciliation`); Webhook verification and `/v2/webhooks` (`epic-04-webhooks`); Recurring-consent session extensions (`agreement`, `interactionSource`) and saved card charging (`epic-05-tokens-recurring`); Payment Links (`epic-06-links-customers-reference`).
- Local non-goals: No legacy query-string HPP / `kashier-checkout.js`, no UI/React/Next.js components, and no framework-specific route handlers.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R2), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections Shared nouns and seams, Journeys (UJ-1, UJ-2), Epic map (E02), Deferred decisions and risks (OQ-1, OQ-3)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-6, AD-10), Contract index, Capability map
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-1, OQ-3

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, dual-host HTTP transport, Web Crypto HMAC engine, shared `ChargeCurrency` and `"NA"` sentinel helpers, opt-in sandbox harness, and sandbox probe outcomes for `OQ-1` and `OQ-3`.
- Decision: 2026-11-29 — `OQ-1` and `OQ-3` settled by `E01` sandbox probe ADR (`docs/decisions/adr-sandbox-probe-wire-contracts.md`, fixtures in `test/contract/fixtures/probe-summary.json`): `POST api/v3/payment/sessions` requires `connectedAccount` as a `string` MID (`{ merchantId }` rejected with HTTP `400`), `customer` is required even without `saveCard`, `merchantRedirect` must be a raw URL (not URI-encoded), and both `type: "one-time"` and `type: "external"` are accepted.
