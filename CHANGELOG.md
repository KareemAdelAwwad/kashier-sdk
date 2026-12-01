# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-01

### Added

- **Core Client & Transport (`kashier-sdk`)**
  - Instantiable, multi-tenant-safe `Kashier` client with ES private credential fields (`#credentials`) and zero `process.env` globals.
  - Zero runtime dependencies and Web Standards-only implementation (`fetch`, `crypto.subtle`) supporting Node.js 20+, Bun, and Cloudflare Workers (`workerd`).
  - Dual ESM/CJS build with strict TypeScript declarations (`0` exported `any`, `exactOptionalPropertyTypes: true`).
  - Safe-by-default retry policy (`0` default retries on write/payment mutations) and automatic secret/PAN/CVV redaction across all `KashierError` subclasses and telemetry hooks.
  - Instance-bound and standalone `Kashier-Hash` cryptographic helpers (`createOrderHash`, `create3dsResumeHash`, `createTokenizationHash`, `hmacSha256Hex`, `verifyHmacSha256Hex`).
- **Payment Sessions (`client.sessions`)**
  - Payment Sessions v3 (`create`, `get`, `list`), Hosted Checkout redirect verification (`verifyRedirectSignature`, `parseRedirectParams`), and iframe message guards (`isKashierIframeMessage`).
- **Orders & Aggregator Transactions (`client.orders`)**
  - Order mutations (`capture`, `refund`, `void`, `reverse`), reconciliation helpers (`search`, `getReconciliationStatus`, `isSafeToRetry`), and aggregator transactions (`listTransactions`, `getTransaction`, `exportTransactions`).
- **Webhooks Management & Standalone Edge Verification (`client.webhooks` & `kashier-sdk/webhooks`)**
  - Webhook CRUD, event catalog, delivery records, resend, and test delivery.
  - Isolated, zero-HTTP `kashier-sdk/webhooks` subpath with constant-time Web Crypto HMAC-SHA256 verification for both Payment and Payout webhooks (`parseWebhook`, `verifyWebhook`, `parsePaymentWebhook`, `verifyPaymentWebhook`, `parsePayoutWebhook`, `verifyPayoutWebhook`) and fail-closed payout finality helpers (`getPayoutFinalityStatus`, `isPayoutFinal`).
- **Card Tokenization & Pay-with-Token (`client.tokens`)**
  - Customer & merchant token management (`create`, `listCustomerCards`, `get`, `delete`, `list`, `deleteMerchantToken`, `export`).
  - Discriminated CIT (`ECOMMERCE`), MIT recurring (`CONTAUTH` / `RECURRING`), and MOTO (`MOTO`) token charges (`charge`) with fail-closed outcome classification (`getTokenChargeOutcome`, `isMeezaNotAllowed`).
- **Payment Links (`client.paymentLinks`)**
  - Full Payment Links v2 lifecycle (`create`, `createAndShare`, `list`, `get`, `update`, `cancel`, `share`, `reshare`, `getEvents`, `getStatistics`, `export`) with automatic `invoiceItems` → `items` wire mapping.
- **Customers (`client.customers`)**
  - Customer CRUD (`create`, `list`, `get`, `update`, `delete`), payment links (`listPaymentLinks`), audit logs (`getAuditLogs`), and exports (`export`, `exportBatch`).
- **Reference Data (`client.reference`)**
  - Exchange rates, fee calculation, discounts, installment banks & plans (with `getMinimumInstallmentAmount` / `normalizeInstallmentBank` typo helpers), and static constants (`getCountries`, `getCities`, `getBanks`, `getIndustries`, `getPaymentMethods`).
- **Empirical Wire Contract ADRs**
  - Six Architecture Decision Records under `docs/decisions/` documenting live Kashier sandbox wire behavior.
