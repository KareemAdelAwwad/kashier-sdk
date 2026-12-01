import type { KashierMode, RequestOptions } from '../../core/types';
import type {
  PaymentWebhookEvent,
  PayoutFinalityAssessment,
  PayoutFinalityInput,
  PayoutWebhookEvent,
  VerifiedWebhookEvent,
  VerifyPaymentWebhookOptions,
  VerifyPayoutWebhookOptions,
  VerifyWebhookOptions,
  WebhookSubscriptionEvent,
  WebhookVerificationInput,
} from '../../webhooks/types';

/**
 * Delivery status reported on Kashier webhook delivery log records and resend responses.
 */
export type WebhookDeliveryStatus = 'delivered' | 'failed' | 'pending' | (string & {});

/**
 * Channel-scoped event subscription entry returned inside `Webhook.events` on live
 * Kashier `GET /v2/webhooks` responses (e.g., `{ event: 'pay', channel: 'all' }`).
 */
export interface WebhookChannelEventSubscription {
  readonly event: WebhookSubscriptionEvent;
  readonly channel?: string | undefined;
}

/**
 * Raw element of `Webhook.events` as returned by Kashier (`AD-5`).
 * Transfer events appear as string literals (`'INITIATED'`, `'TRANSFERRED'`, `'FAILED'`),
 * while transaction subscriptions may appear as string literals or `{ event, channel }` objects.
 */
export type WebhookEventSubscriptionItem =
  | WebhookSubscriptionEvent
  | WebhookChannelEventSubscription;

/**
 * Configured webhook endpoint returned by Kashier's `/v2/webhooks` management API.
 *
 * @remarks
 * - Kashier enforces a maximum of **5 webhooks per mode** (5 in `'test'` + 5 in `'live'`).
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` does **NOT** deliver
 *   `'partial_refund'` (nor `'reject'`).
 * - Live `GET /v2/webhooks` responses identify webhooks via `id` (whereas OpenAPI examples
 *   show `_id`); read `webhook.id ?? webhook._id` for compatibility across both shapes.
 * - **Read-vs-write `events` asymmetry:** Live `GET /v2/webhooks` responses return a mixed
 *   `events` array of string literals and `{ event, channel }` objects
 *   (`WebhookEventSubscriptionItem`), whereas `create()` and `update()` expect string event
 *   names (`WebhookSubscriptionEvent[]`). Map `{ event }` entries to `entry.event` before
 *   passing fetched `events` back into `update()` or `create()`.
 */
export interface Webhook {
  readonly id?: string | undefined;
  readonly _id?: string | undefined;
  readonly merchantId?: string | undefined;
  readonly name: string;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly events: readonly WebhookEventSubscriptionItem[];
  readonly mode: KashierMode;
  readonly isActive?: boolean | undefined;
  readonly createdAt?: string | undefined;
  readonly updatedAt?: string | undefined;
}

/**
 * Subscribable event metadata entry returned by `GET /v2/webhooks/events`.
 */
export interface WebhookEventCatalogEntry {
  readonly value: WebhookSubscriptionEvent;
  readonly label: string;
  readonly resource: 'transaction' | 'transfer' | (string & {});
}

/**
 * Individual HTTP delivery attempt response captured in `WebhookDeliveryRecord.responses`.
 */
export interface WebhookDeliveryAttemptResponse {
  readonly status?: number | undefined;
  readonly body?: string | undefined;
  readonly date?: string | undefined;
}

/**
 * Delivery log entry returned by `GET /v2/webhooks/records/transaction/{transactionId}`
 * and `GET /v2/webhooks/records/transfer/{transferId}`.
 */
export interface WebhookDeliveryRecord {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly resourceType?: 'transaction' | 'transfer' | (string & {}) | undefined;
  readonly resourceId?: string | undefined;
  readonly webhookId?: string | null | undefined;
  readonly eventType?: string | undefined;
  readonly mode?: KashierMode | undefined;
  readonly url?: string | undefined;
  readonly status?: WebhookDeliveryStatus | undefined;
  readonly attempts?: number | undefined;
  readonly payload?: Record<string, unknown> | undefined;
  readonly responses?: readonly WebhookDeliveryAttemptResponse[] | undefined;
  readonly isServerWebhook?: boolean | undefined;
  readonly isTest?: boolean | undefined;
  readonly createdAt?: string | undefined;
  readonly updatedAt?: string | undefined;
}

/**
 * Raw response envelope returned by `GET /v2/webhooks/records/transaction/{transactionId}`
 * and `GET /v2/webhooks/records/transfer/{transferId}` (preserved per `AD-5`).
 */
export interface WebhookDeliveryRecordsResponse {
  readonly success?: boolean | undefined;
  readonly body?: readonly WebhookDeliveryRecord[] | undefined;
}

/**
 * Request parameters for `client.webhooks.create()` (`POST /v2/webhooks`).
 *
 * @remarks
 * - **5-per-mode cap:** Kashier allows at most **5 webhooks per mode** (5 `'test'` + 5 `'live'`).
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` does **NOT** deliver
 *   `'partial_refund'` (nor `'reject'`).
 * - When `mode` is omitted, it defaults to `client.mode`.
 * - `url` must be a valid `https://` URL.
 * - `events` expects string event names (`WebhookSubscriptionEvent[]`); if copying from a
 *   fetched `Webhook.events` array, extract `typeof item === 'string' ? item : item.event`.
 */
export interface CreateWebhookParams {
  readonly name: string;
  readonly url: string;
  readonly events: readonly WebhookSubscriptionEvent[];
  readonly mode?: KashierMode | undefined;
  readonly headers?: Readonly<Record<string, string | undefined>> | undefined;
  readonly isActive?: boolean | undefined;
}

/**
 * Partial update parameters for `client.webhooks.update()` (`PUT /v2/webhooks/{webhookId}`).
 * At least one defined updatable field must be provided.
 *
 * @remarks
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` does **NOT** deliver
 *   `'partial_refund'` (nor `'reject'`).
 * - Pass `headers: {}` to clear custom headers; `undefined` entries inside `headers` are stripped.
 * - `events` expects string event names (`WebhookSubscriptionEvent[]`); if copying from a
 *   fetched `Webhook.events` array, extract `typeof item === 'string' ? item : item.event`.
 */
export interface UpdateWebhookParams {
  readonly name?: string | undefined;
  readonly url?: string | undefined;
  readonly events?: readonly WebhookSubscriptionEvent[] | undefined;
  readonly mode?: KashierMode | undefined;
  readonly headers?: Readonly<Record<string, string | undefined>> | undefined;
  readonly isActive?: boolean | undefined;
}

/**
 * Raw acknowledgement object returned by `DELETE /v2/webhooks/{webhookId}`.
 */
export type DeleteWebhookResponse = Record<string, unknown>;

/**
 * Response returned by `POST /v2/webhooks/records/{recordId}/resend`.
 */
export interface ResendWebhookRecordResponse {
  readonly recordId?: string | undefined;
  readonly clonedFromRecordId?: string | undefined;
  readonly status?: WebhookDeliveryStatus | undefined;
  readonly attempts?: number | undefined;
  readonly lastResponseStatus?: number | undefined;
}

/**
 * Optional override parameters for `client.webhooks.test()` (`POST /v2/webhooks/{webhookId}/test`).
 * Omit `params` (or leave all fields `undefined`) to send an empty `{}` body and test the saved webhook.
 */
export interface TestWebhookParams {
  readonly url?: string | undefined;
  readonly headers?: Readonly<Record<string, string | undefined>> | undefined;
  readonly event?: WebhookSubscriptionEvent | undefined;
}

/**
 * Response returned by `POST /v2/webhooks/{webhookId}/test`.
 */
export interface TestWebhookResponse {
  readonly success?: boolean | undefined;
  readonly statusCode?: number | undefined;
  readonly responseBody?: string | undefined;
  readonly latencyMs?: number | undefined;
}

/**
 * Public webhooks resource attached privately as `client.webhooks` on `Kashier`.
 *
 * Combines all 9 `/v2/webhooks` management routes with 8 tenant-bound webhook
 * verification and payout finality helpers.
 */
export interface WebhooksResource {
  /**
   * Lists configured webhooks for the merchant (`GET /v2/webhooks`).
   *
   * @remarks
   * **Dual-mode return warning (`OQ-E04-1`):** Kashier's unfiltered `GET /v2/webhooks`
   * endpoint returns webhooks across **both** `'live'` and `'test'` modes even when this
   * client is configured with `mode: 'test'`. Always filter on `webhook.mode === 'test'`
   * before modifying or deleting webhooks in automated test/cleanup scripts.
   */
  readonly list: (options?: RequestOptions) => Promise<readonly Webhook[]>;

  /**
   * Creates a new webhook subscription (`POST /v2/webhooks`).
   *
   * @remarks
   * - Maximum **5 webhooks per mode** (5 `'test'` + 5 `'live'`).
   * - **Exact-match event subscriptions:** `'refund'` does **NOT** deliver `'partial_refund'`.
   * - Defaults `params.mode` to `client.mode` when omitted.
   * - Non-idempotent mutation: `0` automatic retries by default unless `options.maxRetries` is explicitly set.
   */
  readonly create: (params: CreateWebhookParams, options?: RequestOptions) => Promise<Webhook>;

  /**
   * Lists the catalog of subscribable webhook events (`GET /v2/webhooks/events`).
   */
  readonly listEvents: (options?: RequestOptions) => Promise<readonly WebhookEventCatalogEntry[]>;

  /**
   * Updates an existing webhook (`PUT /v2/webhooks/{webhookId}`).
   *
   * @remarks
   * - **Exact-match event subscriptions:** `'refund'` does **NOT** deliver `'partial_refund'`.
   * - Non-idempotent mutation: `0` automatic retries by default unless `options.maxRetries` is explicitly set.
   */
  readonly update: (
    webhookId: string,
    params: UpdateWebhookParams,
    options?: RequestOptions,
  ) => Promise<Webhook>;

  /**
   * Deletes a webhook (`DELETE /v2/webhooks/{webhookId}`).
   *
   * @remarks
   * Non-idempotent mutation: `0` automatic retries by default unless `options.maxRetries` is explicitly set.
   */
  readonly delete: (webhookId: string, options?: RequestOptions) => Promise<DeleteWebhookResponse>;

  /**
   * Lists webhook delivery records for a transaction (`GET /v2/webhooks/records/transaction/{transactionId}`).
   */
  readonly listTransactionRecords: (
    transactionId: string,
    options?: RequestOptions,
  ) => Promise<WebhookDeliveryRecordsResponse>;

  /**
   * Lists webhook delivery records for a transfer (`GET /v2/webhooks/records/transfer/{transferId}`).
   */
  readonly listTransferRecords: (
    transferId: string,
    options?: RequestOptions,
  ) => Promise<WebhookDeliveryRecordsResponse>;

  /**
   * Resends a previous webhook delivery record (`POST /v2/webhooks/records/{recordId}/resend`).
   *
   * @remarks
   * - Subject to rate limiting; HTTP `429` throws `KashierRateLimitError` (preserving `retryAfterMs`
   *   when `Retry-After` is present) after `1` attempt unless `options.maxRetries > 0`.
   */
  readonly resendRecord: (
    recordId: string,
    options?: RequestOptions,
  ) => Promise<ResendWebhookRecordResponse>;

  /**
   * Sends a test webhook delivery (`POST /v2/webhooks/{webhookId}/test`).
   *
   * @remarks
   * Non-idempotent mutation: `0` automatic retries by default unless `options.maxRetries` is explicitly set.
   */
  readonly test: (
    webhookId: string,
    params?: TestWebhookParams,
    options?: RequestOptions,
  ) => Promise<TestWebhookResponse>;

  /**
   * Verifies a payment webhook in constant time using this client's `paymentApiKey`.
   * Resolves `false` on any verification or input failure without throwing.
   */
  readonly verifyPayment: (
    input: WebhookVerificationInput,
    options?: VerifyPaymentWebhookOptions,
  ) => Promise<boolean>;

  /**
   * Verifies and parses a payment webhook using this client's `paymentApiKey`.
   * Throws `KashierSignatureError` on verification failure or `KashierConfigError` on invalid options.
   */
  readonly parsePayment: (
    input: WebhookVerificationInput,
    options?: VerifyPaymentWebhookOptions,
  ) => Promise<PaymentWebhookEvent>;

  /**
   * Verifies a payout webhook in constant time using this client's `transferApiKey`.
   * Resolves `false` when `transferApiKey` is not configured or verification fails.
   */
  readonly verifyPayout: (
    input: WebhookVerificationInput,
    options?: VerifyPayoutWebhookOptions,
  ) => Promise<boolean>;

  /**
   * Verifies and parses a payout webhook using this client's `transferApiKey`.
   * Throws `KashierConfigError` when `transferApiKey` is not configured on this client,
   * or `KashierSignatureError` on verification failure.
   */
  readonly parsePayout: (
    input: WebhookVerificationInput,
    options?: VerifyPayoutWebhookOptions,
  ) => Promise<PayoutWebhookEvent>;

  /**
   * Discriminates and verifies a mixed-endpoint payment or payout webhook using this client's
   * `paymentApiKey` and (optional) `transferApiKey`. Resolves `false` on any failure without throwing.
   */
  readonly verify: (
    input: WebhookVerificationInput,
    options?: VerifyWebhookOptions,
  ) => Promise<boolean>;

  /**
   * Discriminates, verifies, and parses a mixed-endpoint payment or payout webhook using this
   * client's `paymentApiKey` and (optional) `transferApiKey`.
   */
  readonly verifyAndParse: (
    input: WebhookVerificationInput,
    options?: VerifyWebhookOptions,
  ) => Promise<VerifiedWebhookEvent>;

  /**
   * Pure, synchronous, fail-closed payout finality evaluator (`openForReturn` guard).
   */
  readonly getPayoutFinalityStatus: (input: PayoutFinalityInput) => PayoutFinalityAssessment;

  /**
   * Pure, synchronous, fail-closed payout finality predicate.
   * Strictly equivalent to `getPayoutFinalityStatus(input).isFinal`.
   */
  readonly isPayoutFinal: (input: PayoutFinalityInput) => boolean;
}
