import type { RequestOptions } from '../../core/types';
import type { ChargeCurrency, NotApplicableSentinel } from '../../types/common';
import type { RedirectCallbackInput, VerifiedRedirectParams } from './redirect';

/**
 * Complete set of 14 Payment Session v3 lifecycle statuses returned by Kashier.
 */
export const SESSION_STATUSES = Object.freeze([
  'CREATED',
  'OPENED',
  'PENDING',
  'ABANDONED',
  'PAID',
  'FAILED',
  'EXPIRED',
  'AUTHORIZED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'REFUND_PENDING',
  'VOIDED',
  'REVERSED',
  'REJECTED',
] as const);

/**
 * Payment Session v3 lifecycle status.
 */
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/**
 * Payment Session v3 session type (`OQ-3` verified).
 */
export type SessionType = 'one-time' | 'external';

/**
 * Display language for Kashier Hosted Checkout.
 */
export type SessionDisplayLanguage = 'en' | 'ar';

/**
 * Redirect HTTP method configured for `merchantRedirect`.
 */
export type SessionRedirectMethod = 'get' | 'post' | null;

/**
 * Card-saving mode on Payment Session creation.
 */
export type SessionSaveCardMode = 'optional' | 'forced';

/**
 * Base interaction sources supported for non-recurring sessions.
 */
export type BaseSessionInteractionSource = 'ECOMMERCE' | 'MOTO';

/**
 * All interaction sources accepted by Payment Sessions v3, including recurring (`E05` seam).
 */
export type SessionInteractionSource = BaseSessionInteractionSource | 'RECURRING';

/**
 * Display-only ISO 4217 currency code for `currencyConversionDefault`.
 * Strictly distinct from `ChargeCurrency` and not assignable to `ChargeCurrency`.
 */
export type DisplayCurrencyCode = ChargeCurrency | (string & {});

/**
 * Top-level payment method categories accepted by Payment Sessions v3
 * (never legacy `'meeza'` or `'fawry'`).
 */
export type SessionPaymentMethodCategory = 'card' | 'wallet' | 'bank_installments' | 'bnpl';

/**
 * Supported Kashier BNPL provider identifiers for `allowedMethods`.
 */
export type SessionBnplProvider =
  | 'valu'
  | 'octo'
  | 'souhoola'
  | 'contact'
  | 'mogo'
  | 'tru'
  | 'forsa';

/**
 * Single allowed payment method entry accepted in `CreatePaymentSessionBaseParams.allowedMethods`.
 */
export type SessionAllowedMethod =
  | SessionPaymentMethodCategory
  | `bnpl[${SessionBnplProvider | (string & {})}]`
  | `bank_installments[${string}]`;

/**
 * Pre-selected default payment method on Hosted Checkout.
 */
export type SessionDefaultMethod =
  | SessionPaymentMethodCategory
  | `bank_installments,${string}`
  | `bnpl,${string}`
  | (string & {});

/**
 * Customer identity attached to a Payment Session v3 (`OQ-3` required).
 * At least one non-empty `email` or `reference` must be supplied.
 */
export interface SessionCustomer {
  email?: string | undefined;
  reference?: string | undefined;
}

/**
 * Arbitrary merchant metadata attached to a Payment Session v3.
 */
export interface SessionMetaData {
  displayNotes?: Readonly<Record<string, unknown>> | undefined;
  readonly [key: string]: unknown;
}

/**
 * Lifecycle state transition entry recorded on a Payment Session.
 */
export interface SessionHistoryEntry {
  readonly status: SessionStatus | (string & {});
  readonly date: string;
}

/**
 * Billing agreement type for recurring or unscheduled card-on-file sessions (`OQ-3` / `E05` seam).
 */
export type SessionAgreementType = 'RECURRING' | 'UNSCHEDULED';

/**
 * Amount variability mode for a recurring billing agreement (`E05`).
 */
export type SessionAgreementAmountVariability = 'FIXED' | 'VARIABLE' | (string & {});

/**
 * Billing frequency for a recurring billing agreement (`E05`).
 */
export type SessionAgreementFrequency =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'YEARLY'
  | 'AD_HOC'
  | (string & {});

/**
 * Minimal empirically verified billing agreement base (`OQ-3`).
 * Extended by `SessionAgreement` with full billing schedule properties.
 */
export interface SessionAgreementBase {
  type: SessionAgreementType;
}

/**
 * Typed billing agreement schedule for recurring or unscheduled Payment Sessions v3 (`E05`).
 */
export interface SessionAgreement extends SessionAgreementBase {
  amountVariability?: SessionAgreementAmountVariability | undefined;
  paymentFrequency?: SessionAgreementFrequency | undefined;
  expiryDate?: string | Date | undefined;
  minimumDaysBetweenPayments?: number | undefined;
  maximumAmountPerPayment?: number | string | undefined;
  numberOfPayments?: number | undefined;
  id?: string | undefined;
}

/**
 * Base parameters for creating a Payment Session v3 via `client.sessions.create()`.
 * `merchantId` is omitted because it is always injected from the owning `Kashier` instance.
 */
export interface CreatePaymentSessionBaseParams {
  amount: string;
  currency: ChargeCurrency;
  order: string;
  expireAt: string | Date;
  merchantRedirect: string;
  customer: SessionCustomer;
  type?: SessionType | undefined;
  display?: SessionDisplayLanguage | undefined;
  maxFailureAttempts?: number | undefined;
  paymentType?: string | undefined;
  allowedMethods?: string | readonly SessionAllowedMethod[] | undefined;
  defaultMethod?: SessionDefaultMethod | undefined;
  serverWebhook?: string | undefined;
  redirectMethod?: SessionRedirectMethod | undefined;
  failureRedirect?: boolean | undefined;
  connectedAccount?: string | undefined;
  metaData?: SessionMetaData | undefined;
  description?: string | undefined;
  brandColor?: string | undefined;
  iframeBackgroundColor?: string | undefined;
  currencyConversionDefault?: DisplayCurrencyCode | undefined;
  manualCapture?: boolean | undefined;
  saveCard?: SessionSaveCardMode | undefined;
  retrieveSavedCard?: boolean | undefined;
  enable3DS?: boolean | undefined;
  notes?: string | undefined;
}

/**
 * Parameters for `client.sessions.create()`, generic over `TAgreement` for recurring consent extensions.
 */
export interface CreatePaymentSessionParams<
  TAgreement extends SessionAgreementBase = SessionAgreement,
> extends CreatePaymentSessionBaseParams {
  interactionSource?: SessionInteractionSource | undefined;
  agreement?: TAgreement | undefined;
}

/**
 * Echoed `paymentParams` block returned on `PaymentSession`.
 *
 * @remarks
 * Empirical `OQ-1`/`OQ-3` sandbox fixtures confirm Kashier returns `amount` and
 * `originalAmount` as `number` (e.g. `10`) even when sent as a string (`"10"`),
 * while OpenAPI examples show strings (`"100.00"`). Both are modeled as `number | string`.
 */
export interface PaymentSessionParamsEcho {
  readonly amount: number | string;
  readonly originalAmount?: number | string | undefined;
  readonly currency: ChargeCurrency | (string & {});
  readonly order: string;
  readonly merchantRedirect: string;
  readonly immediateRedirect?: boolean | undefined;
  readonly display?: SessionDisplayLanguage | (string & {}) | undefined;
  readonly hash?: string | undefined;
  readonly storeName?: string | undefined;
  readonly store?: string | undefined;
  readonly type?: SessionType | (string & {}) | undefined;
  readonly allowedMethods?: string | undefined;
  readonly defaultMethod?: string | undefined;
  readonly paymentType?: string | undefined;
  readonly redirectMethod?: SessionRedirectMethod | (string & {}) | undefined;
  readonly failureRedirect?: boolean | undefined;
  readonly connectedAccount?: string | undefined;
  readonly customer?: SessionCustomer | undefined;
  readonly metaData?: SessionMetaData | undefined;
  readonly description?: string | undefined;
  readonly brandColor?: string | undefined;
  readonly iframeBackgroundColor?: string | undefined;
  readonly currencyConversionDefault?: string | undefined;
  readonly manualCapture?: boolean | undefined;
  readonly saveCard?: SessionSaveCardMode | (string & {}) | undefined;
  readonly retrieveSavedCard?: boolean | undefined;
  readonly interactionSource?: SessionInteractionSource | (string & {}) | undefined;
  readonly agreement?: Readonly<SessionAgreement & Record<string, unknown>> | undefined;
  readonly enable3DS?: boolean | undefined;
  readonly serverWebhook?: string | undefined;
  readonly notes?: string | undefined;
  readonly disableDiscount?: boolean | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful Payment Session v3 object returned by `POST /v3/payment/sessions`.
 *
 * @remarks
 * Security warning: Do not log unredacted `PaymentSession` objects. Kashier echoes
 * the merchant's `apiKey` (and `paymentParams.hash`) directly in the raw response.
 */
export interface PaymentSession {
  readonly _id: string;
  readonly sessionUrl: string;
  readonly status: SessionStatus;
  readonly merchantId: string;
  readonly expireAt: string;
  readonly failureAttempts: number;
  readonly capturedAmount: number;
  readonly refundedAmount: number;
  readonly paymentParams: PaymentSessionParamsEcho;
  readonly history: readonly SessionHistoryEntry[];
  readonly webhookNotifications: readonly unknown[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly maxFailureAttempts?: number | undefined;
  /**
   * Raw `apiKey` echoed by Kashier.
   * Warning: Do not log unredacted `PaymentSession` objects.
   */
  readonly apiKey?: string | undefined;
  readonly apmTraceId?: string | undefined;
  readonly createdBySystem?: boolean | undefined;
  readonly __v?: number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful Payment Session status details returned by `client.sessions.getStatus()`.
 *
 * @remarks
 * Kashier uses the literal `"NA"` sentinel for absent values on `orderId`,
 * `rfsDate`, `lastTransactionType`, `issuerAuthorizationCode`, `method`, and
 * `paymentChannel` (with `method` empirically omitted on freshly `CREATED`
 * sessions on `test-api.kashier.io`). Use `isNotApplicableSentinel()` or
 * `normalizeSentinel()` to handle these fields safely.
 */
export interface PaymentSessionDetails {
  readonly sessionId: string;
  readonly status: SessionStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly merchantId: string;
  readonly merchantOrderId: string;
  readonly amount: string | number;
  readonly currency: ChargeCurrency | (string & {});
  readonly method?: string | NotApplicableSentinel | undefined;
  readonly orderId: string | NotApplicableSentinel;
  readonly paymentChannel?: string | NotApplicableSentinel | undefined;
  readonly rfsDate: string | NotApplicableSentinel;
  readonly lastTransactionType: string | NotApplicableSentinel;
  readonly issuerAuthorizationCode: string | NotApplicableSentinel;
  readonly metaData?: SessionMetaData | undefined;
  readonly customer?: SessionCustomer | undefined;
  readonly history: readonly SessionHistoryEntry[];
}

/**
 * Whitelisted pagination query parameters for `client.sessions.list()`.
 */
export interface ListPaymentSessionsParams {
  page?: number | undefined;
  limit?: number | undefined;
}

/**
 * Pagination metadata returned by Kashier session listing endpoints.
 *
 * @remarks
 * Empirically confirmed (`OQ-E02-1`) against `test-api.kashier.io`:
 * `GET /v3/payment/sessions` returns `{ total, limit, page, pages }`.
 */
export interface SessionPagination {
  readonly total?: number | undefined;
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly pages?: number | undefined;
  readonly totalPages?: number | undefined;
  readonly lastPage?: number | undefined;
}

/**
 * Raw paginated response envelope returned by `GET /v3/payment/sessions`.
 *
 * @remarks
 * Empirically confirmed (`OQ-E02-1`) against `test-api.kashier.io`:
 * returns `{ message, data, pagination: { total, limit, page, pages }, stats }`
 * without double-nesting `.data.data`. List items in `data` are summarized session
 * records that omit create-only fields (`sessionUrl`, `expireAt`, `failureAttempts`,
 * `history`, `webhookNotifications`, `paymentParams.merchantRedirect`) and may
 * include settlement fields on attempted/paid sessions.
 */
export interface PaymentSessionListResponse {
  readonly data?:
    | readonly {
        readonly _id: string;
        readonly merchantId: string;
        readonly status: SessionStatus;
        readonly capturedAmount: number;
        readonly refundedAmount: number;
        readonly paymentParams: {
          readonly amount: number | string;
          readonly originalAmount?: number | string | undefined;
          readonly currency: ChargeCurrency | (string & {});
          readonly order: string;
          readonly merchantRedirect?: string | undefined;
          readonly storeName?: string | undefined;
          readonly store?: string | undefined;
          readonly customer?: SessionCustomer | undefined;
          readonly interactionSource?: SessionInteractionSource | (string & {}) | undefined;
          readonly [key: string]: unknown;
        };
        readonly createdAt: string;
        readonly updatedAt: string;
        readonly sessionUrl?: string | undefined;
        readonly expireAt?: string | undefined;
        readonly failureAttempts?: number | undefined;
        readonly history?: readonly SessionHistoryEntry[] | undefined;
        readonly webhookNotifications?: readonly unknown[] | undefined;
        readonly maxFailureAttempts?: number | undefined;
        readonly apiKey?: string | undefined;
        readonly apmTraceId?: string | undefined;
        readonly createdBySystem?: boolean | undefined;
        readonly __v?: number | undefined;
        readonly method?: string | undefined;
        readonly orderId?: string | undefined;
        readonly acquirer?: string | undefined;
        readonly provider?: string | undefined;
        readonly cardBin?: string | undefined;
        readonly cardLast4?: string | undefined;
        readonly lastTransactionId?: string | undefined;
        readonly targetTransactionId?: string | undefined;
        readonly payRfsDate?: string | undefined;
        readonly settlementBatchId?: string | undefined;
        readonly settlementWindowId?: string | undefined;
        readonly [key: string]: unknown;
      }[]
    | undefined;
  readonly pagination?: SessionPagination | undefined;
  readonly stats?:
    | {
        readonly paidOrders?:
          | {
              readonly count?: number | undefined;
              readonly amount?: number | undefined;
              readonly topMethod?: string | undefined;
              readonly [key: string]: unknown;
            }
          | undefined;
        readonly unpaidOrders?:
          | {
              readonly count?: number | undefined;
              readonly amount?: number | undefined;
              readonly [key: string]: unknown;
            }
          | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly message?: string | undefined;
  readonly status?: string | undefined;
  readonly total?: number | undefined;
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Public Payment Sessions v3 resource interface exposed as `client.sessions`.
 */
export interface SessionsResource {
  /**
   * Creates a Payment Session v3 (`POST /v3/payment/sessions`).
   *
   * @remarks
   * Warning: Do not log unredacted `PaymentSession` responses (`apiKey` echo).
   */
  readonly create: <TAgreement extends SessionAgreementBase = SessionAgreement>(
    params: CreatePaymentSessionParams<TAgreement>,
    options?: RequestOptions,
  ) => Promise<PaymentSession>;

  /**
   * Lists Payment Sessions v3 (`GET /v3/payment/sessions`).
   *
   * @remarks
   * Empirically confirmed (`OQ-E02-1`): accepts optional positive integers `page` and `limit`
   * (enforcing page size when provided) and returns `{ message, data, pagination, stats }`.
   */
  readonly list: (
    params?: ListPaymentSessionsParams,
    options?: RequestOptions,
  ) => Promise<PaymentSessionListResponse>;

  /**
   * Fetches Payment Session status details (`GET /v3/payment/sessions/{sessionId}/payment`).
   */
  readonly getStatus: (
    sessionId: string,
    options?: RequestOptions,
  ) => Promise<PaymentSessionDetails>;

  /**
   * Verifies a Kashier hosted-checkout redirect callback signature in constant time
   * using this client's `paymentApiKey` (`AD-18`). Resolves `false` without throwing
   * on missing/malformed signatures, unparseable URLs, duplicate signed keys, or
   * HMAC mismatches.
   *
   * @remarks
   * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
   * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Match
   * callbacks on `merchantOrderId` and reconcile authoritative state via
   * `client.sessions.getStatus(sessionId)` or `epic-03-orders-reconciliation`
   * (`client.orders`).
   */
  readonly verifyRedirectSignature: (input: RedirectCallbackInput) => Promise<boolean>;

  /**
   * Verifies a Kashier hosted-checkout redirect callback signature in constant time
   * using this client's `paymentApiKey` and returns the typed redirect parameters (`AD-18`).
   * Throws `KashierSignatureError` on invalid signatures or malformed input.
   *
   * @remarks
   * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
   * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Match
   * callbacks on `merchantOrderId` and reconcile authoritative state via
   * `client.sessions.getStatus(sessionId)` or `epic-03-orders-reconciliation`
   * (`client.orders`).
   */
  readonly parseRedirectParams: (input: RedirectCallbackInput) => Promise<VerifiedRedirectParams>;
}
