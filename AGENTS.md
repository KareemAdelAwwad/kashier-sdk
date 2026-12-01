# Kashier TypeScript SDK — Agent Engineering Rules

Concise, binding standards distilled from Epics 01–02 for all work in this repository (`E03`–`E06` and maintenance).

## 1. Modular Resource Layout (No God Files)
- Never let a resource module grow into a monolith. Organize each domain under `src/resources/<domain>/` into focused, acyclic files (e.g., `types.ts`, concern-specific helpers like `redirect.ts`/`iframe.ts`, and `index.ts` for HTTP wiring + barrel re-exports).
- Keep individual source files roughly under ~500 lines and separate HTTP resource wiring, cryptographic/signature verification, and pure domain/event guards.
- Maintain a strict acyclic import graph (`src/index.ts` → `src/client.ts` → `src/resources/*` → `src/core/*` + `src/types/*`).

## 2. Reuse Internal Helpers (DRY)
- Reuse existing internal utilities instead of duplicating them:
  - `isPlainRecord`, `REDACTED_CANONICAL_KEYS`, `KSK_KEY_PATTERN`, `normalizeRedactionKey`, `redactObject`, `redactHeaders`, `scrubString` from `src/core/errors.ts`.
  - `HEX_64_REGEX`, `hmacSha256Hex`, `verifyHmacSha256Hex` from `src/core/crypto.ts`.
  - `loadSandboxEnv()` from `test/integration/_env.ts` for opt-in `KASHIER_TEST_*` integration suites.
- Never re-export internal factories or helpers (`create*Resource`, `isPlainRecord`, `HEX_64_REGEX`, `HttpClient`, `MerchantCredentials`) from `src/index.ts`.

## 3. Cross-Runtime & Zero-Dependency Invariants
- **Zero runtime dependencies** (`package.json` `dependencies` must remain absent/empty) and **zero `node:*` imports** or `process.env` reads under `src/` or `dist/`.
- Use Web Standards only (`fetch`, `crypto.subtle`, `TextEncoder`, `AbortSignal`, `URL`, `URLSearchParams`) under `tsconfig.build.json` (`"types": []`, `exactOptionalPropertyTypes: true`).
- Never invoke `globalThis.fetch` with a non-global `this` binding (breaks Cloudflare Workers `workerd` and browsers with `TypeError: Illegal invocation`).
- Keep all cryptographic signing/verification async and constant-time via `crypto.subtle` (`verifyHmacSha256Hex`).

## 4. Secret Redaction & Fixture Hygiene
- Keep one canonical redaction source of truth (`REDACTED_CANONICAL_KEYS` / `KSK_KEY_PATTERN` in `src/core/errors.ts`) across error normalization, `HttpClient` telemetry hooks, and `scripts/probe-sandbox.ts`.
- Trim credential inputs consistently in standalone functions (`verify*` / `parse*`) to match `validateConfig()` in `src/core/auth.ts`, and never echo raw secrets in `KashierConfigError` or `KashierSignatureError` messages, `cause`, or `toJSON()`.
- Never commit merchant PII (`storeName`, `store`, real emails), real HMAC `hash`/`signature`, API/secret keys (`ksk_*`), UUIDs, or live MIDs in `test/contract/fixtures/*.json` (mask MIDs to `MID-TEST-REDACTED` and sensitive keys to `"[REDACTED]"`). `test/contract/sandbox-fixtures.test.ts` scans every `.json` file in `test/contract/fixtures/`.

## 5. Kashier Wire Fidelity & ADRs
- Always read `docs/decisions/adr-*.md` before designing or implementing endpoints:
  - `docs/decisions/adr-sandbox-probe-wire-contracts.md` (`OQ-1`–`OQ-5`: string `connectedAccount`, required `customer`, raw `merchantRedirect`, `VOID` → `PUT fep/v3/orders/{orderId}`, `REVERSAL` → `PUT api/v3/payment/reversal/{orderId}`, `/v3/cards/*` `Kashier-Hash` auth).
  - `docs/decisions/adr-sessions-list-wire-contract.md` (`OQ-E02-1`: live `GET /v3/payment/sessions` `{ message, data, pagination, stats }` envelope, summarized list items, optional `method`/`paymentChannel` on `CREATED` status).
  - `docs/decisions/adr-orders-live-wire-contracts.md` (`OQ-E03-1`–`OQ-E03-4`: live `GET /v3/payment/orders` 3DS pre-step `3dsecure_process_acs_result` & `"Pending"` `reconcilation`, `GET /v2/aggregator/transactions[/{id}]` top-level `pagination` & `body.amount`, `GET /v3/payment/export` HTTP `200` JSON ack, and `PUT api/v3/payment/reversal/{orderId}` `{ apiOperation: 'REVERSAL', reason }` acceptance).
  - `docs/decisions/adr-webhooks-live-wire-contracts.md` (`OQ-E04-1`–`OQ-E04-4`: live `GET /v2/webhooks` & `GET /v2/webhooks/events` `{ body, message }` transport wrappers, `Webhook.id` & mixed string + `{ event, channel }` `events`, sandbox HTTP `400` mutation kill-switch on `POST/PUT/DELETE` & `resend`, and HTTP `404` HTML on undeployed sandbox `records/{transaction,transfer}` & `/test` routes).
  - `docs/decisions/adr-tokens-live-wire-contracts.md` (`OQ-E05-1`–`OQ-E05-5` & `OQ-4`: `POST fep/v3/orders` `Kashier-Hash`-only auth & `cardToken` wire key, `CONTAUTH` empirically verified for MIT recurring while `RECURRING` fails MPGS `transaction.source = MERCHANT`, `POST`/`GET`/`DELETE fep/v3/cards/tokens*` active on sandbox, `POST api/v3/payment/sessions` extended `SessionAgreement` verified, and HTTP `404` HTML on undeployed sandbox `api/v3/payment/tokenization/tokens*` & `/export` routes).
  - `docs/decisions/adr-links-customers-reference-live-wire-contracts.md` (`OQ-E06-1`–`OQ-E06-5`: `POST /v2/payment-link` requires wire key `items` — returned as `data.invoiceItems` — and `paymentType` `'simple' | 'professional'`, `USD_VIRTUAL` account-gated, `share`/`re-share` active on sandbox, `/v2/customers/{id}*` strictly requires MongoDB `_id` with top-level `data`/`pagination`/`statistics` on payment-links and `{ status, data: { logs } }` on audit-logs, `GET /v3/payment/exchange-rate` unwrapped HTTP `200` under both `secretKey` and `auth: 'none'`, `/v2/constants/*` `auth: 'none'` live shapes, and HTTP `404` HTML on undeployed sandbox `/merchant/installments/*`).
- Follow explicit per-operation `host: 'api' | 'fep'` and `auth` metadata (`Authorization` sends raw `secretKey` with **no** `Bearer ` prefix); mutations default to `0` retries and never emit fabricated `Idempotency-Key` headers.
- Preserve exact Kashier wire keys, typos (`reconcilation`, `minimunInstallmentAmount`), and `"NA"` sentinels on raw types; expose ergonomic interpretation via explicit companion helpers (`AD-5`). Never throw on HTTP `200` business-level outcomes.

## 6. Public API & Pre-Commit Verification Gates
- Construct resources privately inside `Kashier` (`#http`, `#credentials`), freeze each resource facade (`Object.freeze`), and type it strictly as a public interface so internal classes/credentials never leak into `dist/index.d.{mts,cts}`.
- Declare all optional properties on public interfaces with explicit `| undefined` (`exactOptionalPropertyTypes: true`) and maintain `0` `any` in exported `.d.mts`/`.d.cts`.
- Run all gates before committing:
  - `npm run lint` (`biome check .`)
  - `npm run typecheck:build && npm run typecheck`
  - `npm test` (Node 20+) and `bunx --bun vitest run` (Bun)
  - `npm run build && npm run audit:dist && npm run verify:pack` (`tsdown`, `attw --pack .`, `publint`)
  - `npm run test:runtime` (Miniflare `workerd` smoke suite)
  - `npm pack --dry-run` (confirm tarball ships only `dist/` + `package.json` + `README.md`)
