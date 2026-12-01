import type { ChargeCurrency } from '../types/common';

/**
 * Default mandatory fields that must be covered by `data.signatureKeys` when
 * verifying a Kashier payment webhook (`AD-25`).
 *
 * Prevents signature-downgrade attacks where an attacker submits an altered
 * `signatureKeys` subset omitting critical settlement fields. Override via
 * `VerifyPaymentWebhookOptions.requiredSignedFields` (pass `[]` to disable).
 */
export const DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS = Object.freeze([
  'status',
  'amount',
  'currency',
  'merchantOrderId',
] as const);

/**
 * All 8 transaction webhook event names emitted by Kashier on `PaymentWebhookEvent.event`.
 *
 * @remarks
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` via `/v2/webhooks`
 *   does **NOT** deliver `'partial_refund'` (nor `'reject'`). Only 6 of these 8 values
 *   (excluding `'partial_refund'` and `'reject'`) are subscribable via `/v2/webhooks`.
 * - **Outcome branching:** Failed payments still emit `event: 'pay'` with
 *   `data.status: 'FAILURE'` — always branch on `data.status`, never `event` alone.
 * - **Delivery ACK & idempotency:** Both HTTP `200` and HTTP `409` acknowledge webhook
 *   delivery; deduplicate consumers on `(data.transactionId, data.status)`.
 */
export const PAYMENT_WEBHOOK_EVENTS = Object.freeze([
  'pay',
  'authorize',
  'capture',
  'refund',
  'partial_refund',
  'void',
  'reject',
  'reversal',
] as const);

/**
 * Known transaction event types emitted by Kashier payment webhooks.
 */
export type PaymentWebhookEventType = (typeof PAYMENT_WEBHOOK_EVENTS)[number];

/**
 * All emitted single and batch transfer statuses carried on `PayoutWebhookEvent.status`.
 *
 * @remarks
 * - Only `'INITIATED'`, `'IN_TRANSIT'`, `'TRANSFERRED'`, and `'FAILED'` are subscribable
 *   via `/v2/webhooks`.
 * - **Payout finality (`openForReturn`):** `status === 'TRANSFERRED'` is **NOT** final
 *   while `openForReturn` is `true` (or omitted/unknown). Always use `isPayoutFinal()`
 *   or `getPayoutFinalityStatus()` before treating a transfer as irrevocably settled.
 */
export const PAYOUT_WEBHOOK_STATUSES = Object.freeze([
  'PENDING',
  'INITIATED',
  'IN_TRANSIT',
  'TRANSFERRED',
  'FAILED',
  'PARTIALLY_TRANSFERRED',
] as const);

/**
 * Known payout transfer statuses emitted by Kashier payout webhooks.
 */
export type PayoutWebhookStatus = (typeof PAYOUT_WEBHOOK_STATUSES)[number];

/**
 * The 10 OpenAPI `WebhookEvent` values subscribable via Kashier's `/v2/webhooks` management API.
 *
 * @remarks
 * Exact-match event subscriptions: subscribing to `'refund'` does **NOT** deliver
 * `'partial_refund'` (nor `'reject'`). Use `WebhookSubscriptionEvent` for forward
 * compatibility with newly added values returned by `GET /v2/webhooks/events`.
 */
export const WEBHOOK_SUBSCRIBABLE_EVENTS = Object.freeze([
  'pay',
  'authorize',
  'capture',
  'refund',
  'void',
  'reversal',
  'INITIATED',
  'IN_TRANSIT',
  'TRANSFERRED',
  'FAILED',
] as const);

/**
 * Subscribable webhook event name, widened with `(string & {})` for forward
 * compatibility with `GET /v2/webhooks/events`.
 */
export type WebhookSubscriptionEvent = (typeof WEBHOOK_SUBSCRIBABLE_EVENTS)[number] | (string & {});

/**
 * Raw HTTP webhook request input accepted by standalone and client-bound verifiers.
 */
export interface WebhookVerificationInput {
  /**
   * Unmodified raw request body received from Kashier (UTF-8 string or raw bytes).
   */
  readonly rawBody: string | Uint8Array;
  /**
   * Value of the `x-kashier-signature` HTTP request header.
   * Any `hash` field inside the JSON body is strictly ignored.
   */
  readonly signature: string | null | undefined;
}

/**
 * Options for `verifyPaymentWebhook()` and `parsePaymentWebhook()`.
 */
export interface VerifyPaymentWebhookOptions {
  /**
   * Fields that must be present in `data.signatureKeys` and exist as own non-nullish
   * primitive properties on `data`. Defaults to `DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`.
   * Pass an explicit empty array `[]` to disable the signed-field presence guard.
   */
  readonly requiredSignedFields?: readonly string[] | undefined;
}

/**
 * Options for `verifyPayoutWebhook()` and `parsePayoutWebhook()`.
 */
export interface VerifyPayoutWebhookOptions {
  /**
   * Fields that must be present in `signatureKeys` and exist as own non-nullish
   * primitive properties on the payout payload. Defaults to `['status', 'amount', 'merchantId']`.
   * Pass an explicit empty array `[]` to disable the signed-field presence guard.
   */
  readonly requiredSignedFields?: readonly string[] | undefined;
}

/**
 * Merchant API keys supplied to unified mixed-endpoint webhook verifiers
 * (`verifyWebhook()` and `parseWebhook()`).
 */
export interface VerifyWebhookKeys {
  /**
   * Payment API key used to verify `{ event, data }` payment webhooks.
   */
  readonly paymentApiKey?: string | undefined;
  /**
   * Transfer API key (literally named `'transfer'` in Kashier) used to verify
   * flat payout webhooks.
   */
  readonly transferApiKey?: string | undefined;
}

/**
 * Per-kind options forwarded by `verifyWebhook()` and `parseWebhook()`.
 */
export interface VerifyWebhookOptions {
  /**
   * Overrides `requiredSignedFields` when a payment webhook payload is verified.
   */
  readonly paymentRequiredSignedFields?: readonly string[] | undefined;
  /**
   * Overrides `requiredSignedFields` when a payout webhook payload is verified.
   */
  readonly payoutRequiredSignedFields?: readonly string[] | undefined;
}

/**
 * Optional card details nested on `PaymentWebhookData.card` (used by tokenization/recurring flows).
 */
export interface PaymentWebhookCard {
  readonly cardToken?: string | undefined;
  readonly maskedCard?: string | undefined;
  readonly cardBrand?: string | undefined;
  readonly expiryMonth?: string | undefined;
  readonly expiryYear?: string | undefined;
  readonly cardHolderName?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Optional recurring agreement details nested on `PaymentWebhookData.agreement`.
 */
export interface PaymentWebhookAgreement {
  readonly id?: string | undefined;
  readonly type?: string | undefined;
  readonly status?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Verified `data` object carried inside a `PaymentWebhookEvent`.
 *
 * Exposes optional tokenization and recurring fields (`cardToken`, `cardDataToken`,
 * `agreementId`, `customerReference`, `card`, `agreement`) alongside raw-faithful
 * passthrough of additional Kashier wire keys.
 */
export interface PaymentWebhookData {
  readonly signatureKeys: readonly string[];
  readonly status?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly merchantOrderId?: string | undefined;
  readonly kashierOrderId?: string | undefined;
  readonly orderReference?: string | undefined;
  readonly transactionId?: string | undefined;
  readonly transactionResponseCode?: string | undefined;
  readonly transactionResponseMessage?:
    | {
        readonly en?: string | undefined;
        readonly ar?: string | undefined;
      }
    | undefined;
  readonly method?: string | undefined;
  readonly channel?: string | undefined;
  readonly sourceOfCardType?: string | undefined;
  readonly creationDate?: string | undefined;
  readonly cardToken?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly agreementId?: string | undefined;
  readonly customerReference?: string | undefined;
  readonly card?: PaymentWebhookCard | undefined;
  readonly agreement?: PaymentWebhookAgreement | undefined;
  readonly metaData?: Record<string, unknown> | undefined;
  /**
   * Optional body `hash` echoed by Kashier on some deliveries.
   * Strictly ignored during webhook signature verification (only `x-kashier-signature` is trusted).
   */
  readonly hash?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Verified Kashier payment webhook envelope (`{ event, data }`).
 *
 * @remarks
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` does **NOT** deliver
 *   `'partial_refund'` (nor `'reject'`).
 * - **Outcome branching:** Failed payments still emit `event: 'pay'` with
 *   `data.status: 'FAILURE'` — always branch on `data.status`, never `event` alone.
 * - **Delivery ACK & idempotency:** Both HTTP `200` and HTTP `409` acknowledge delivery;
 *   deduplicate consumers on `(data.transactionId, data.status)`.
 */
export interface PaymentWebhookEvent {
  readonly event: PaymentWebhookEventType | (string & {});
  readonly data: PaymentWebhookData;
  /**
   * Optional top-level `hash` echoed by Kashier on some deliveries.
   * Strictly ignored during webhook signature verification (only `x-kashier-signature` is trusted).
   */
  readonly hash?: string | undefined;
}

/**
 * Verified flat single-transfer payout webhook payload (`merchantTransferId` / `transferId`).
 *
 * @remarks
 * `status === 'TRANSFERRED'` is **NOT** final while `openForReturn` is `true` or omitted.
 * Always check `isPayoutFinal(event)` or `getPayoutFinalityStatus(event)` before settling.
 */
export interface SinglePayoutWebhookEvent {
  readonly signatureKeys: readonly string[];
  readonly merchantTransferId?: string | undefined;
  readonly transferId?: string | undefined;
  readonly method?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly merchantId?: string | undefined;
  readonly status: PayoutWebhookStatus | (string & {});
  readonly openForReturn?: boolean | undefined;
  readonly reason?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Verified flat batch-transfer payout webhook payload (`merchantBatchId` / `batchId`).
 *
 * @remarks
 * `status === 'TRANSFERRED'` is **NOT** final while `openForReturn` is `true` or omitted.
 * Always check `isPayoutFinal(event)` or `getPayoutFinalityStatus(event)` before settling.
 */
export interface BatchPayoutWebhookEvent {
  readonly signatureKeys: readonly string[];
  readonly merchantBatchId?: string | undefined;
  readonly batchId?: string | undefined;
  readonly method?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly merchantId?: string | undefined;
  readonly status: PayoutWebhookStatus | (string & {});
  readonly openForReturn?: boolean | undefined;
  readonly [key: string]: unknown;
}

/**
 * Verified flat Kashier payout webhook payload (single transfer or batch transfer).
 */
export type PayoutWebhookEvent = SinglePayoutWebhookEvent | BatchPayoutWebhookEvent;

/**
 * Discriminated union returned by `parseWebhook()` and `client.webhooks.verifyAndParse()`.
 */
export type VerifiedWebhookEvent =
  | {
      readonly kind: 'payment';
      readonly event: PaymentWebhookEvent;
    }
  | {
      readonly kind: 'payout';
      readonly event: PayoutWebhookEvent;
    };

/**
 * Fail-closed finality classification returned by `getPayoutFinalityStatus()`.
 */
export type PayoutFinalityOutcome =
  | 'final_transferred'
  | 'returnable_transferred'
  | 'final_failed'
  | 'in_progress'
  | 'unknown';

/**
 * Structural input accepted by `getPayoutFinalityStatus()` and `isPayoutFinal()`.
 * Accepts a `PayoutWebhookEvent` or any structural subset containing `status` and `openForReturn`.
 */
export interface PayoutFinalityInput {
  readonly status?: string | undefined;
  readonly openForReturn?: boolean | null | undefined;
}

/**
 * Fail-closed payout finality assessment returned by `getPayoutFinalityStatus()`.
 */
export interface PayoutFinalityAssessment {
  readonly outcome: PayoutFinalityOutcome;
  readonly isFinal: boolean;
  readonly isSettledFinal: boolean;
  readonly isReturnable: boolean;
  readonly status: string | undefined;
  readonly openForReturn: boolean | undefined;
  readonly reason: string;
}
