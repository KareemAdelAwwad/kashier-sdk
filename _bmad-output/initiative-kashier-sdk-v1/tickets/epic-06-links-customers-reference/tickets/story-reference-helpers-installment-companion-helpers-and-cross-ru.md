---
id: 3
type: story
title: "Reference helpers, installment companion helpers, and cross-runtime isolation gates"
parent: epic-06-links-customers-reference
covers: [R3, R4, R5]
after: [2]
refined: true
hitl: false
risk: medium
---

# Reference helpers, installment companion helpers, and cross-runtime isolation gates

## Description

Builds on Stories 1 and 2 to deliver full `R3`, complete `R4` (final `10`-property `Kashier` client, `59`-value root export manifest, and hardened OXC AST `audit:dist` subpath isolation guards per `AD-40`), and deliver the offline, Miniflare `workerd`, and packaging half of `R5`: attaches frozen `client.reference` covering all `10` read-only `GET` routes on `api` (`7` unauthenticated `auth: 'none'` routes across `/v2/constants/*` and `/merchant/installments/*`, plus `3` `auth: 'secretKey'` routes across `/v2/payment-fees/calculate`, `/v2/discounts`, and unwrapped `/v3/payment/exchange-rate`) alongside dual-exported `AD-5` helpers `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` (`AD-38`, `AD-39`), proving the complete `E06` package across Node 20+, Bun, Cloudflare Workers (`workerd`), and dual-format packaging gates for Story 4's live sandbox verification.

## Requirements

1. **Unauthenticated (`auth: 'none'`) constants catalog and authenticated fees, discounts, and unwrapped exchange-rate routes** (R3, R4)
   **Given** an instantiated `Kashier` client calling `client.reference`
   **When** callers invoke `listBanks()`, `listCities()`, `listCountries()`, `listIndustries()`, and `getPaymentMethodDefinitions()` (`/v2/constants/*`), plus `calculateFees()` (`/v2/payment-fees/calculate`), `listDiscounts()` (`/v2/discounts`), and `getExchangeRate()` (`/v3/payment/exchange-rate`)
   **Then** `client.reference` is frozen (`Object.isFrozen(client.reference) === true`), all `5` `/v2/constants/*` calls emit zero `Authorization`, `api-key`, or `Kashier-Hash` headers (`auth: 'none'`), while `calculateFees()`, `listDiscounts()`, and `getExchangeRate()` send raw `Authorization: <secretKey>` (no `Bearer ` prefix), strip runtime `undefined` query params, honor trailing `RequestOptions`, and inherit safe `GET` retries
   **And** `getExchangeRate()` validates optional 3-letter ISO 4217 `from`/`to` codes (rejecting invalid codes pre-flight with `KashierConfigError`) and returns the unwrapped HTTP `200` `{ success, timestamp, base, date, rates }` object directly, while non-2xx responses across all `client.reference` routes normalize all `8` Kashier error envelopes into `KashierError` subclasses with secrets redacted; `calculateFees()` validates positive `amount` (string or finite number serialized as string) and `interactionSource` (`'POS' | 'ECOMMERCE'`), and `FEE_INTERACTION_SOURCES` is exported from root `kashier-sdk`.

2. **Bank installment lookups (`auth: 'none'`), `mid` auto-injection, pre-flight guards, and `AD-5` companion helpers** (R3, R4)
   **Given** callers invoking `client.reference.getInstallmentBanks()` (`/merchant/installments/banks/plans`) and `getInstallmentPlans()` (`/merchant/installments/plans`), plus callers using `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()`
   **When** valid or invalid installment queries and raw wire payloads are processed
   **Then** both installment routes execute with `auth: 'none'` (zero auth headers), auto-inject `mid` from private client credentials when `params.mid` is omitted, serialize positive `amount` as a string, and preserve exact raw Kashier wire keys (`minimunInstallmentAmount`, `banknSystemID`, `"Minimum installment amount"`, `"Merchant Plan ID"`, `"Supported BINs"`) without mutating raw payloads
   **And** `getInstallmentPlans()` defaults `currency` to `'EGP'`, rejects non-`'EGP'` currencies and missing or simultaneous `fiId` + `cardBin` pre-flight with `KashierConfigError`, and both `getMinimumInstallmentAmount()` and `normalizeInstallmentBank()` are exported on both `client.reference` and root `kashier-sdk` as pure synchronous helpers returning accurate normalized views without throwing on missing/nullish inputs.

3. **Final `E06` export manifest and extended OXC AST `audit:dist` subpath isolation guards** (R4, R5)
   **Given** the compiled dual ESM/CJS root (`dist/index.{mjs,cjs}`) and standalone webhooks subpath (`dist/webhooks.{mjs,cjs}`) bundles
   **When** client/root manifest tests, negative OXC AST unit tests (`test/unit/audit-dist.test.ts`), and `npm run audit:dist` run
   **Then** `Kashier` exposes exactly the `10` public keys (`crypto`, `customers`, `merchantId`, `mode`, `orders`, `paymentLinks`, `reference`, `sessions`, `tokens`, `webhooks`), root `kashier-sdk` exports exactly `59` runtime values (never exporting `createPaymentLinksResource`, `createCustomersResource`, `createReferenceResource`, `src/core/validation.ts` primitives, `HttpClient`, or `MerchantCredentials`), and `kashier-sdk/webhooks` retains its exact `15` exports
   **And** `scripts/audit-dist.mjs` mechanically bans all `7` `E06` path regexes (`/v2/payment-link`, `/v2/customers`, `/v2/constants/`, `/v2/payment-fees/`, `/v2/discounts`, `/v3/payment/exchange-rate`, `/merchant/installments/`) and all `3` `E06` factory names from `dist/webhooks.{mjs,cjs}` and transitive chunks, proven by failing negative AST unit tests for every added marker and identifier.

4. **Cross-runtime (`workerd`, Node 20+, Bun) and dual-format packaging verification gates** (R5)
   **Given** the built `dist/` bundle exercising `client.paymentLinks`, `client.customers`, and `client.reference` (including `auth: 'none'` public routes, unwrapped exchange-rate parsing, and installment helpers) alongside `kashier-sdk/webhooks`
   **When** `npm run lint`, `npm run typecheck:build`, `npm run typecheck`, `npm test`, `bunx --bun vitest run`, `npm run build`, `npm run audit:dist`, `npm run verify:pack`, `npm run test:runtime` (Miniflare `workerd`), and `npm pack --dry-run` run
   **Then** all suites and gates pass with `0` lint/typecheck/`attw`/`publint`/`audit:dist` errors, `0` `node:*` imports, `0` `process.env` reads, `0` exported `any` in `.d.{mts,cts}`, and a clean tarball shipping only `dist/`, `package.json`, and `README.md`.

## Boundaries

- Must not change: Existing `E01`–`E05` and Story 1–2 (`client.customers`, `client.paymentLinks`) behavior must remain intact; `kashier-sdk/webhooks` must remain `100%` isolated from `HttpClient`, `src/core/validation.ts`, and all `E06` resources; `globalThis.fetch` must never be invoked with a non-global `this` binding.
- Out of scope for this story: Live network calls against `test-api.kashier.io` and empirical resolution of `OQ-E06-1`–`OQ-E06-5` (Story 4).

## References

- parent — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/epic-06-links-customers-reference.md, sections Requirements (R3, R4, R5), Constraints (C1–C6), Done when, Boundaries
- architecture — _bmad-output/initiative-kashier-sdk-v1/arch-spine-kashier-sdk-v1/arch-spine-kashier-sdk-v1.md, sections Invariants and decisions (AD-1, AD-2, AD-3, AD-4, AD-5, AD-7, AD-9)
- architecture — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/arch-epic-links-customers-reference.md, sections Codebase grounding, Story seam contracts, Component and state flows, Invariants and decisions (AD-35, AD-38, AD-39, AD-40)
- contract — _bmad-output/initiative-kashier-sdk-v1/tickets/epic-06-links-customers-reference/arch-epic-links-customers-reference/contract.yaml, sections module_layout, public_exports, resources (reference), subpath_isolation_guards, verification_gates

## Notes

- Risk reason (medium): Mixes `auth: 'none'` public endpoints with `auth: 'secretKey'` endpoints, an unwrapped HTTP `200` exchange-rate envelope, and the final `E06` subpath-isolation and `workerd` packaging gates where any accidental import could break edge bundle isolation.
