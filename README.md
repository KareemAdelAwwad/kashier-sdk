# kashier-sdk

[![npm version](https://img.shields.io/npm/v/kashier-sdk?style=flat-square)](https://www.npmjs.com/package/kashier-sdk)
[![CI](https://img.shields.io/github/actions/workflow/status/KareemAdelAwwad/kashier-sdk/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/KareemAdelAwwad/kashier-sdk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen?style=flat-square)](./package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](./tsconfig.build.json)
[![Runtimes](https://img.shields.io/badge/runtimes-Node%2020%2B%20%7C%20Bun%20%7C%20Cloudflare%20Workers-orange?style=flat-square)](#runtime-compatibility)

> **Disclaimer:** This is an **unofficial, community-maintained** TypeScript SDK for the [Kashier](https://kashier.io) Payment Gateway. It is **not** affiliated with, endorsed by, or officially supported by Kashier.

A zero-dependency, cross-runtime TypeScript SDK for the Kashier Payment Gateway — built on Web Standards (`fetch`, `crypto.subtle`) for **Node.js 20+**, **Bun**, and **Cloudflare Workers**.

---

## Why use this SDK instead of the raw API?

Every resource, wire payload, and edge case in `kashier-sdk` has been empirically verified against the live Kashier sandbox and documented in [`docs/decisions/`](./docs/decisions/).

- **Solves live wire discrepancies vs. official docs** — Handles real Kashier API behaviors that break naive integrations:
  - **MIT Recurring Billing (`CONTAUTH` vs. `RECURRING`)**: Uses empirically verified `CONTAUTH` for Merchant-Initiated recurring charges (where `RECURRING` fails MPGS `transaction.source = MERCHANT` validation).
  - **Payment Link line items (`items` vs. `invoiceItems`)**: Accepts ergonomic `invoiceItems` on `POST /v2/payment-link` and serializes to the required wire key `items` (which Kashier echoes back as `data.invoiceItems`).
  - **Envelope & typo normalization**: Transparently unwraps `{ body, message }` webhook management envelopes, handles unwrapped `/v3/payment/exchange-rate` payloads, and provides typed companion helpers like `getMinimumInstallmentAmount()` / `normalizeInstallmentBank()` for wire typos such as `minimunInstallmentAmount` and `reconcilation`.
- **Constant-time Edge-ready webhook verification (`kashier-sdk/webhooks`)** — Verifies HMAC-SHA256 signatures for both **Payment** and **Payout** webhooks using Web Crypto (`crypto.subtle`) in constant time, with fail-closed payout finality helpers (`getPayoutFinalityStatus()`, `isPayoutFinal()` checking `openForReturn`). Ships as an isolated, zero-HTTP subpath ideal for Cloudflare Workers and Edge Functions.
- **Multi-tenant safe & safe by default** — Instantiable `new Kashier(config)` client with ES private fields (`#credentials`) and **zero** `process.env` globals. Write/payment mutations default to **0 retries** (preventing duplicate charges), and PAN, CVV, `ksk_*` keys, and HMAC secrets are automatically redacted across all errors and telemetry hooks.
- **Strict TypeScript, zero dependencies, dual ESM/CJS** — `0` runtime dependencies, `0` `any` in exported `.d.mts` / `.d.cts` declarations, `exactOptionalPropertyTypes: true`, and verified with `attw` and `publint`.

---

## Feature Coverage

| Resource / Subpath | Capabilities |
| :--- | :--- |
| **`client.sessions`** | Payment Sessions v3 (`create`, `get`, `list`), Hosted Checkout redirect verification (`verifyRedirectSignature`, `parseRedirectParams`), and iframe message guards (`isKashierIframeMessage`). |
| **`client.orders`** | Order lifecycle mutations (`capture`, `refund`, `void`, `reverse`), order reconciliation (`search`, `getReconciliationStatus`, `isSafeToRetry`), and aggregator transactions (`listTransactions`, `getTransaction`, `exportTransactions`). |
| **`client.webhooks`** | Webhook endpoint CRUD (`create`, `list`, `get`, `update`, `delete`), event catalog (`listEvents`), delivery records (`listDeliveryRecords`, `getDeliveryAttempt`, `resend`), and test delivery (`test`). |
| **`kashier-sdk/webhooks`** | Standalone, zero-HTTP Web Crypto HMAC-SHA256 verification (`parseWebhook`, `verifyWebhook`, `parsePaymentWebhook`, `verifyPaymentWebhook`, `parsePayoutWebhook`, `verifyPayoutWebhook`) and fail-closed payout finality helpers (`getPayoutFinalityStatus`, `isPayoutFinal`). |
| **`client.tokens`** | Card tokenization (`create`, `listCustomerCards`, `get`, `delete`, `list`, `deleteMerchantToken`, `export`), CIT / MIT / MOTO Pay-with-Token (`charge`), and outcome classification (`getTokenChargeOutcome`, `isMeezaNotAllowed`). |
| **`client.paymentLinks`** | Payment Links v2 (`create`, `createAndShare`, `list`, `get`, `update`, `cancel`, `share`, `reshare`, `getEvents`, `getStatistics`, `export`). |
| **`client.customers`** | Customer profiles (`create`, `list`, `get`, `update`, `delete`), payment links (`listPaymentLinks`), audit logs (`getAuditLogs`), and exports (`export`, `exportBatch`). |
| **`client.reference`** | Exchange rates (`getExchangeRate`), fee calculation (`calculateFees`), discounts (`listDiscounts`), installment banks & plans (`listInstallmentBanks`, `listInstallmentPlans`, `normalizeInstallmentBank`), and static constants (`getCountries`, `getCities`, `getBanks`, `getIndustries`, `getPaymentMethods`). |

---

## Installation

```bash
npm install kashier-sdk
# or
bun add kashier-sdk
# or
pnpm add kashier-sdk
```

---

## Quickstart

### 1. Initialize a Client (Multi-Tenant Safe)

`Kashier` never reads `process.env` implicitly — instantiate one client per merchant or request context safely:

```ts
import { Kashier } from 'kashier-sdk';

const kashier = new Kashier({
  merchantId: process.env.KASHIER_MERCHANT_ID!,
  secretKey: process.env.KASHIER_SECRET_KEY!,
  paymentApiKey: process.env.KASHIER_PAYMENT_API_KEY!,
  transferApiKey: process.env.KASHIER_TRANSFER_API_KEY, // optional, for payout webhooks
  mode: 'test', // 'test' | 'live'
});
```

### 2. Create a Payment Session

```ts
const session = await kashier.sessions.create({
  amount: '250.00',
  currency: 'EGP',
  order: 'ORD-2026-0001',
  expireAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes
  merchantRedirect: 'https://example.com/checkout/return',
  serverWebhook: 'https://example.com/api/webhooks/kashier',
  customer: {
    email: 'customer@example.com',
    reference: 'CUST-42',
  },
  allowedMethods: ['card', 'wallet'],
  display: 'en',
});

console.log(session.sessionUrl); // Redirect customer to Kashier Hosted Checkout
```

### 3. Verify Webhooks on the Edge (`kashier-sdk/webhooks`)

Import from `kashier-sdk/webhooks` to keep your Edge / Cloudflare Worker bundle minimal (zero HTTP client code, pure Web Crypto):

```ts
import {
  isPayoutFinal,
  KashierSignatureError,
  parseWebhook,
} from 'kashier-sdk/webhooks';

export default {
  async fetch(request: Request, env: { KASHIER_PAYMENT_API_KEY: string; KASHIER_TRANSFER_API_KEY: string }) {
    const rawBody = await request.text();
    const signature = request.headers.get('x-kashier-signature');

    try {
      const verified = await parseWebhook(
        { rawBody, signature },
        {
          paymentApiKey: env.KASHIER_PAYMENT_API_KEY,
          transferApiKey: env.KASHIER_TRANSFER_API_KEY,
        },
      );

      if (verified.kind === 'payment') {
        console.log('Payment event:', verified.event.event, verified.event.data.merchantOrderId);
      } else if (verified.kind === 'payout') {
        const final = isPayoutFinal(verified.event);
        console.log('Payout event:', verified.event.status, { final });
      }

      return new Response('ok', { status: 200 });
    } catch (err) {
      if (err instanceof KashierSignatureError) {
        return new Response(`Invalid signature: ${err.code}`, { status: 400 });
      }
      throw err;
    }
  },
};
```

### 4. Charge a Saved Card (CIT & MIT)

```ts
import { getTokenChargeOutcome } from 'kashier-sdk';

// Customer-Initiated Transaction (CIT) — requires CVV, defaults enable3DS: true
const citResult = await kashier.tokens.charge({
  interactionSource: 'ECOMMERCE',
  cardToken: 'tok_saved_card_123',
  securityCode: '123',
  order: {
    reference: 'ORD-CIT-001',
    amount: '150.00',
    currency: 'EGP',
  },
  customer: { reference: 'CUST-42' },
});

const outcome = getTokenChargeOutcome(citResult);
if (outcome.outcome === 'authentication_required') {
  // Render citResult.response.authentication.redirectHtml for 3DS challenge
}

// Merchant-Initiated Recurring Transaction (MIT) — uses verified 'CONTAUTH'
const mitResult = await kashier.tokens.charge({
  interactionSource: 'CONTAUTH',
  cardToken: 'tok_saved_card_123',
  agreement: { id: 'agr_subscription_001' },
  order: {
    reference: 'ORD-MIT-002',
    amount: '150.00',
    currency: 'EGP',
  },
  customer: { reference: 'CUST-42' },
});
```

### 5. Create a Payment Link

```ts
const link = await kashier.paymentLinks.create({
  totalAmount: 500,
  currency: 'EGP',
  paymentType: 'professional',
  state: 'submitted',
  isManualCapture: false,
  description: 'Annual Pro Subscription',
  customer: {
    name: 'Nadia Hassan',
    phoneNumber: '+201000000000',
  },
  invoiceItems: [
    {
      description: 'Pro Plan (12 months)',
      unitPrice: 500,
      quantity: 1,
      subTotal: 500,
    },
  ],
});

console.log(link.data.paymentLinkUrl);
```

### 6. Typed Error Handling

All SDK errors extend `KashierError` and automatically redact secrets, PANs, CVVs, and API keys from messages and `.toJSON()` snapshots:

```ts
import {
  KashierApiError,
  KashierAuthError,
  KashierRateLimitError,
  KashierTimeoutError,
  KashierValidationError,
} from 'kashier-sdk';

try {
  await kashier.orders.refund('ORD-2026-0001', { amount: 50 });
} catch (err) {
  if (err instanceof KashierValidationError) {
    console.error('Invalid request:', err.messages?.en, err.moreInfo);
  } else if (err instanceof KashierAuthError) {
    console.error('Check merchant credentials:', err.httpStatus);
  } else if (err instanceof KashierRateLimitError) {
    console.error('Rate limited. Retry after (ms):', err.retryAfterMs);
  } else if (err instanceof KashierTimeoutError) {
    console.error('Request timed out after (ms):', err.timeoutMs);
  } else if (err instanceof KashierApiError) {
    console.error('Kashier API error:', err.httpStatus, err.toJSON());
  }
}
```

---

## Runtime Compatibility

`kashier-sdk` uses Web Standards only (`fetch`, `crypto.subtle`, `TextEncoder`, `AbortSignal`, `URL`, `URLSearchParams`) with zero `node:*` imports:

- **Node.js** `>= 20` (ESM & CJS)
- **Bun** `>= 1.0`
- **Cloudflare Workers** (`workerd`, verified in CI via Miniflare)
- **Deno** / **Vercel Edge Runtime** / modern browsers

---

## Empirical Wire Behavior ADRs

All observed differences between Kashier's published documentation and live sandbox behavior are documented in [`docs/decisions/`](./docs/decisions/):

- [`adr-sandbox-probe-wire-contracts.md`](./docs/decisions/adr-sandbox-probe-wire-contracts.md) — Core auth, `connectedAccount`, `VOID` vs. `REVERSAL`, and `/v3/cards/*` contracts.
- [`adr-sessions-list-wire-contract.md`](./docs/decisions/adr-sessions-list-wire-contract.md) — `GET /v3/payment/sessions` envelope and `CREATED` session fields.
- [`adr-orders-live-wire-contracts.md`](./docs/decisions/adr-orders-live-wire-contracts.md) — Orders, 3DS pre-steps, aggregator transactions, export, and reversals.
- [`adr-webhooks-live-wire-contracts.md`](./docs/decisions/adr-webhooks-live-wire-contracts.md) — `{ body, message }` wrappers, mixed event arrays, and sandbox route behavior.
- [`adr-tokens-live-wire-contracts.md`](./docs/decisions/adr-tokens-live-wire-contracts.md) — `CONTAUTH` vs. `RECURRING` MIT billing, `cardToken` wire key, and tokenization routes.
- [`adr-links-customers-reference-live-wire-contracts.md`](./docs/decisions/adr-links-customers-reference-live-wire-contracts.md) — Payment Links `items` vs. `invoiceItems`, customer `_id` requirements, exchange rates, and constants.

---

## Contributing & Security

- See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup, testing, and PR guidelines.
- See [SECURITY.md](./SECURITY.md) for responsible vulnerability disclosure.
- See [CHANGELOG.md](./CHANGELOG.md) for release history.

## License

[MIT](./LICENSE) © 2026 Kareem Adel Awwad
