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
  - docs/decisions/adr-sessions-list-wire-contract.md
companions:
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md
  - _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml
after:
  - epic-01-core-client
refined: true
status: done
risk: high
---

# Payment Sessions & Checkout

## Description

Deliver typed base Payment Sessions v3 creation (`POST /v3/payment/sessions` with dual `Authorization` + `api-key` headers), listing, and status inspection (`14` `SessionStatus` states plus `"NA"` sentinel handling), typed `allowedMethods`/`defaultMethod` and chargeable vs. display currency helpers, iframe `postMessage` event types, and timing-safe redirect callback signature verification (coercing absent fields to literal `'null'` and excluding `mode`/`signature`), plus opt-in sandbox integration coverage.

## Outcome

Backends create and inspect v3 Payment Sessions returning `sessionUrl` and verify checkout return URL signatures in constant time without hitting Kashier's documented JavaScript `'null'` bug, advancing `UJ-1` and `UJ-2` checkout flows with verified wire types (`OKR-1`, `OKR-3`).

## Requirements

- R1 (parent R2, AD-2, AD-5, AD-10, OQ-1, OQ-3): Backends can create v3 Payment Sessions (`POST api/v3/payment/sessions` with dual `Authorization` + `api-key` headers) returning typed session payloads with `sessionUrl`, enforcing `ChargeCurrency` (`'EGP' | 'USD' | 'GBP' | 'EUR'`) separately from display-only `currencyConversionDefault`, typed `allowedMethods`/`defaultMethod`, `connectedAccount` as a `string` MID (`OQ-1`), required `customer` even without `saveCard`, raw (non-URI-encoded) `merchantRedirect`, accepted `type` (`'one-time' | 'external'`), and an extensible base session option shape ready for `epic-05-tokens-recurring` (`agreement`, `interactionSource`) — shown by offline contract tests against `E01`'s `OQ-1`/`OQ-3` fixtures verifying request serialization, dual-header auth, and raw-faithful response unwrapping.
- R2 (parent R2, AD-2, AD-5): Backends can list Payment Sessions and inspect individual session payment status across all `14` `SessionStatus` values with raw-faithful wire keys and `"NA"` sentinel handling (`isNotApplicableSentinel` / `normalizeSentinel`), stripping runtime `undefined` query keys and returning HTTP `200` business-level outcomes without throwing — shown by offline contract tests covering list pagination preservation without double-nesting, all `14` `SessionStatus` states, `"NA"` sentinel fields, and query-param sanitization.
- R3 (parent R2, AD-5): Consumers embedding Kashier Hosted Checkout in an iframe can type-check Kashier `window.postMessage` event payloads using exported TypeScript union types without runtime UI or framework dependencies — shown by strict Web-Standard TypeScript compilation (`0` `any`, `0` `node:*`/framework imports) and type/unit tests covering embedded checkout `postMessage` event shapes.
- R4 (parent R2, AD-6, INV-3): Backends can verify Kashier redirect return URL signatures in constant time via async Web Crypto — exposed both on root `kashier-sdk` and on `client.sessions` — following the fixed 10-field non-alphabetical canonical order, coercing absent fields to literal `'null'`, excluding `mode` and `signature`, offering both boolean `verify*` and throwing `parse*`/`assert*` (`KashierSignatureError`) semantics, and documenting the wallet redirect `orderId` UUID mismatch (`windegp/wind-cloudflare#64`) with guidance to reconcile via `epic-03-orders-reconciliation` — shown by unit tests passing official and edge-case vectors (absent fields as `'null'`, malformed hex, tampered fields, excluded `mode`/`signature`) on Node 20+ and Bun.
- R5 (parent R2, OKR-2, OKR-3): Developers and CI can verify `epic-02-payment-sessions` end to end via offline Node 20+ and Bun Vitest suites, dual ESM/CJS `tsdown` + `attw --pack .` + `publint` + zero-`node:*`/zero-`any` audits, and opt-in live test-mode sandbox integration tests (`test/integration/`) creating and inspecting real Kashier test sessions — shown by green offline suites and packaging audits plus an opt-in sandbox integration test that passes with `KASHIER_TEST_*` credentials and skips cleanly when absent.

## Constraints

- C1 (INV-1, AD-1): Strict tenant isolation — `client.sessions` uses the owning `Kashier` instance's private `#http` and credentials with zero module-level mutable state and zero `process.env` reads under `src/`.
- C2 (INV-2, AD-3, AD-9): Zero runtime dependencies and Web Standards only — `0` external production dependencies and `0` `node:*` imports in `src/` and `dist/`.
- C3 (INV-3, AD-6): Fail-closed async Web Crypto redirect verification — constant-time `crypto.subtle.verify`, strict 64-character hex validation, fixed 10-field non-alphabetical order, literal `'null'` coercion for absent fields, and `mode`/`signature` exclusion.
- C4 (INV-4, AD-7): Safe financial retries — `POST /v3/payment/sessions` defaults to `0` retries and never emits a fabricated `Idempotency-Key` header; `GET` session list/status reads use `HttpClient`'s safe `GET` retry policy.
- C5 (INV-5, AD-4): No secret leakage and truthful HTTP `200` handling — `Authorization`, `api-key`, and `paymentApiKey` are always redacted in errors and telemetry hooks; HTTP `200` business-level outcomes return typed payloads rather than throwing.
- C6 (INV-6, AD-5, AD-9): Strict public types and raw wire fidelity — zero `any` in exported `.d.mts`/`.d.cts`, raw-faithful Kashier wire keys with explicit sentinel helpers, and clean `attw --pack .` + `publint` dual ESM/CJS exports.

## Done when

- Payment Session creation, listing, and status lookup pass offline contract tests against `E01`-captured fixtures (`OQ-1`, `OQ-3`) and opt-in test-mode sandbox integration tests (`OKR-3`).
- Timing-safe redirect callback verifier passes official and edge-case vectors (including absent fields serialized as literal `'null'`, fixed 10-field non-alphabetical order, and `mode`/`signature` exclusion) under both `verify*` (boolean) and `parse*`/`assert*` (throws `KashierSignatureError`) semantics (`INV-3`, `AD-6`).
- Base session option types cleanly support downstream recurring-consent extension by `epic-05-tokens-recurring`, and wallet redirect `orderId` UUID mismatch guidance is documented in JSDoc (`OKR-1`).

## Boundaries

- Belongs to sibling epics: Core transport, Web Crypto HMAC engine, `ChargeCurrency`, and generic `"NA"` sentinel helpers (`epic-01-core-client`); Order reconciliation and mutations (`epic-03-orders-reconciliation`); Webhook verification and `/v2/webhooks` (`epic-04-webhooks`); Recurring-consent session extensions (`agreement`, `interactionSource`) and saved card charging (`epic-05-tokens-recurring`); Payment Links (`epic-06-links-customers-reference`).
- Local non-goals: No legacy query-string HPP / `kashier-checkout.js`, no UI/React/Next.js components, and no framework-specific route handlers.

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/initiative-kashier-sdk-v1.md, sections Requirements (R2), Constraints (C1–C6), Done when, Boundaries
- prd — _bmad-output/initiative-kashier-sdk-v1/prd-kashier-sdk-v1/prd-kashier-sdk-v1.md, sections OKRs, Invariants, Shared nouns and seams, Journeys (UJ-1, UJ-2), Epic map (E02), Deferred decisions and risks (OQ-1, OQ-3)
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1–AD-7, AD-9, AD-10), Consistency conventions, Contract index, Capability map
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/arch-epic-payment-sessions.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-16–AD-19), Spine impact and deferred, Open questions (OQ-E02-1)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/arch-epic-payment-sessions/contract.yaml, sections public_exports_delta, client_attachment, sessions_resource, domain_types, iframe_post_message, redirect_verification
- decision — docs/decisions/adr-sandbox-probe-wire-contracts.md, sections OQ-1, OQ-3
- decision — docs/decisions/adr-sessions-list-wire-contract.md, sections Decision, Evidence
- retrospective — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-02-payment-sessions/epic-02-payment-sessions-retrospective.md

## Notes

- Waits on `epic-01-core-client` because: Needs instantiable client, dual-host HTTP transport, Web Crypto HMAC engine, shared `ChargeCurrency` and `"NA"` sentinel helpers, opt-in sandbox harness, and sandbox probe outcomes for `OQ-1` and `OQ-3`.
- Decision: 2026-11-29 — `OQ-1` and `OQ-3` settled by `E01` sandbox probe ADR (`docs/decisions/adr-sandbox-probe-wire-contracts.md`, fixtures in `test/contract/fixtures/probe-summary.json`): `POST api/v3/payment/sessions` requires `connectedAccount` as a `string` MID (`{ merchantId }` rejected with HTTP `400`), `customer` is required even without `saveCard`, `merchantRedirect` must be a raw URL (not URI-encoded), and both `type: "one-time"` and `type: "external"` are accepted.
- Decision: 2026-11-29 — No `prd-epic` needed; Initiative PRD (`E02`, `UJ-1`, `UJ-2`, `OKR-1`, `OKR-3`, `INV-1`–`INV-6`), Architecture Spine (`AD-1`–`AD-6`, `AD-10`), and the `E01` sandbox probe ADR (`OQ-1`, `OQ-3`) already settle all `E02` product behavior, edge cases, and failure paths.
- Note: 2026-11-29 — Adopted Winston's finalized `arch-epic-payment-sessions.md` (`AD-16`–`AD-19`) and `contract.yaml` as companions; zero conflicts with `R1`–`R5` or `C1`–`C6`. External wire observation `OQ-E02-1` (live `GET /v3/payment/sessions` pagination envelope and `page`/`limit` query acceptance) is assigned to the `E02` opt-in sandbox integration story (`R5`) to confirm against `test-api.kashier.io` and record a sanitized fixture in `test/contract/fixtures/`.
- Decision: 2026-11-29 — Approved 3-story linear split (`1` → `2` → `3`, pinning `1` after `1.1`, `1.2`, `1.3`) keeping offline Stories 1–2 decoupled from the live-sandbox HITL Story 3, elevating Story 2 to `risk: high` (constant-time redirect verification under `INV-3`/`AD-18`), keeping `plan_checkpoint = true` on all three entries, and detailing all three Refined Stories at epic inception.
- Decision: 2026-11-30 — Closed `epic-02-payment-sessions` (`status: done`; stories `2.1`, `2.2`, `2.3` marked `done`) after independent Closure validation passed all `R1`–`R5`, `C1`–`C6`, `Done when` criteria, `OQ-E02-1` resolution (`docs/decisions/adr-sessions-list-wire-contract.md`, sanitized fixture `test/contract/fixtures/oq-e02-1-sessions-list.json`), and retrospective remediations `AI-1`–`AI-4` (commits `c9f5c39`, `61f6a79`; `106/106` offline Node/Bun Vitest, `3/3` `workerd`, `5/5` live sandbox + clean skip, `8`-file tarball, `0` `any`/internal leaks). Two non-blocking items remain deferred to `E04`: optional `F-08` defensive edge-case guards and Epic 01's `AI-6` CI/devDep cleanup.
