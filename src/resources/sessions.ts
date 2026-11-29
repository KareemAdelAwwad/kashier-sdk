import { verifyHmacSha256Hex } from '../core/crypto';
import {
  KashierApiError,
  KashierConfigError,
  KashierSignatureError,
  redactObject,
} from '../core/errors';
import type { HttpClient } from '../core/http';
import type { MerchantCredentials, RequestOptions } from '../core/types';
import type { ChargeCurrency, NotApplicableSentinel } from '../types/common';

/**
 * Trusted origin for Kashier Hosted Checkout iframe `postMessage` events.
 *
 * Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before accepting
 * any iframe message.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm payment status server-side via
 * webhook verification or `client.sessions.getStatus(sessionId)`.
 */
export const KASHIER_CHECKOUT_ORIGIN = 'https://payments.kashier.io';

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
 * Minimal empirically verified billing agreement base (`OQ-3`).
 * Extended by recurring/tokens modules with full billing schedule properties.
 */
export interface SessionAgreementBase {
  type: SessionAgreementType;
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
  TAgreement extends SessionAgreementBase = SessionAgreementBase,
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
  readonly agreement?: Readonly<SessionAgreementBase & Record<string, unknown>> | undefined;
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
 * Payload parameters for the `urlRedirection` iframe `postMessage` event.
 */
export interface KashierIframeUrlRedirectionParams {
  readonly redirectUrl: string;
  readonly redirectMethod?: SessionRedirectMethod | (string & {}) | undefined;
}

/**
 * Payload parameters for the `merchantStoreRedirect` iframe `postMessage` event.
 */
export interface KashierIframeMerchantStoreRedirectParams {
  readonly redirectUrl?: string | undefined;
  readonly status?: 'SUCCESS' | 'SERVER_ERROR' | 'INVALID_REQUEST' | (string & {}) | undefined;
  readonly response?: Readonly<Record<string, unknown>> | undefined;
  readonly [key: string]: unknown;
}

/**
 * Discriminated union of raw Hosted Checkout iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm settlement server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export type KashierRawIframeMessage =
  | {
      readonly message: 'contentLoaded';
      readonly params?: null | undefined;
    }
  | {
      readonly message: 'paymentSuccess';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'urlRedirection';
      readonly params: KashierIframeUrlRedirectionParams;
    }
  | {
      readonly message: 'closeIframe';
      readonly params?: null | undefined;
    }
  | {
      readonly message: 'success';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'failure';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'merchantStoreRedirect';
      readonly params: KashierIframeMerchantStoreRedirectParams;
    };

/**
 * Discriminated union of checkout-script wrapper iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm settlement server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export type KashierScriptIframeMessage =
  | {
      readonly message: 'iframeLoaded';
      readonly params?: unknown;
    }
  | {
      readonly message: 'paymentSuccess';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'iframeHide';
      readonly params?: unknown;
    }
  | {
      readonly message: 'urlRedirection';
      readonly params: KashierIframeUrlRedirectionParams;
    };

/**
 * Combined discriminated union of all 9 Kashier Hosted Checkout iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before
 * narrowing with `isKashierIframeMessage(event.data)`. Never treat client-side
 * `paymentSuccess` `postMessage` events as authoritative settlement; confirm
 * server-side via webhook or `client.sessions.getStatus(sessionId)`.
 */
export type KashierIframeMessage = KashierRawIframeMessage | KashierScriptIframeMessage;

/**
 * Fixed non-alphabetical 10-field canonical ordering used by Kashier to sign
 * hosted-checkout redirect query parameters (`AD-18`).
 *
 * @remarks
 * Fields must never be sorted alphabetically. Absent (`undefined`/`null`) fields
 * are coerced to the literal string `'null'`, while explicit empty strings `""`
 * are preserved verbatim. `mode`, `signature`, and custom merchant query parameters
 * are excluded from the signed canonical payload.
 */
export const REDIRECT_SIGNATURE_FIELDS = Object.freeze([
  'paymentStatus',
  'cardDataToken',
  'maskedCard',
  'merchantOrderId',
  'orderId',
  'cardBrand',
  'orderReference',
  'transactionId',
  'amount',
  'currency',
] as const);

/**
 * Union of the 10 canonical query parameter names signed in a Kashier redirect callback.
 */
export type RedirectSignatureField = (typeof REDIRECT_SIGNATURE_FIELDS)[number];

/**
 * Accepted input formats for Kashier hosted-checkout redirect callback verification:
 * full URL string, relative `/path?query` string, raw query string, `URL`,
 * `URLSearchParams`, or a plain parameter record.
 */
export type RedirectCallbackInput =
  | string
  | URL
  | URLSearchParams
  | Readonly<Record<string, string | readonly string[] | null | undefined>>;

/**
 * Verified redirect callback parameters returned by `parseRedirectParams()`.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export interface VerifiedRedirectParams {
  readonly paymentStatus?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly maskedCard?: string | undefined;
  readonly merchantOrderId?: string | undefined;
  /**
   * Kashier order identifier returned on the redirect callback.
   *
   * @remarks
   * Warning (`windegp/wind-cloudflare#64`): Mobile wallet redirects may populate
   * `orderId` with Kashier's internal UUID rather than the merchant's order ID.
   * Always match callbacks on `merchantOrderId` and reconcile authoritative
   * payment state via `client.sessions.getStatus(sessionId)` or
   * `epic-03-orders-reconciliation` (`client.orders`).
   */
  readonly orderId?: string | undefined;
  readonly cardBrand?: string | undefined;
  readonly orderReference?: string | undefined;
  readonly transactionId?: string | undefined;
  readonly amount?: string | undefined;
  readonly currency?: string | undefined;
  /**
   * Optional environment mode query parameter (`'test'` | `'live'`).
   *
   * @remarks
   * Security warning: `mode` is **excluded** from Kashier's HMAC signature (`AD-18`)
   * and is attacker-controllable. Never use `mode` for environment routing, trust,
   * accounting, or fulfillment decisions.
   */
  readonly mode?: string | undefined;
  readonly signature: string;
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
  readonly create: <TAgreement extends SessionAgreementBase = SessionAgreementBase>(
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

const VALID_CHARGE_CURRENCIES: ReadonlySet<string> = new Set<ChargeCurrency>([
  'EGP',
  'USD',
  'GBP',
  'EUR',
]);

const ISO_8601_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

/**
 * Runtime type guard narrowing an untrusted `postMessage` payload to `KashierIframeMessage`.
 * Never throws and has zero DOM or Node.js dependencies.
 *
 * @remarks
 * Security warning: Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before
 * acting on any message, and never treat client-side `paymentSuccess` `postMessage`
 * events as authoritative settlement. Confirm payment state server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export function isKashierIframeMessage(data: unknown): data is KashierIframeMessage {
  if (!isPlainRecord(data)) {
    return false;
  }

  const message = data.message;
  if (typeof message !== 'string') {
    return false;
  }

  switch (message) {
    case 'contentLoaded':
    case 'closeIframe':
      return data.params === undefined || data.params === null;
    case 'paymentSuccess':
    case 'success':
    case 'failure':
      return data.params === undefined || data.params === null || isPlainRecord(data.params);
    case 'urlRedirection':
      return isPlainRecord(data.params) && typeof data.params.redirectUrl === 'string';
    case 'merchantStoreRedirect':
      return isPlainRecord(data.params);
    case 'iframeLoaded':
    case 'iframeHide':
      return true;
    default:
      return false;
  }
}

function requireTrimmedString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

function requirePositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a positive integer >= 1.`);
  }
  return value;
}

function validateHttpUrl(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new KashierConfigError(`Invalid ${fieldName}: URL protocol must be http: or https:.`);
  }
  return trimmed;
}

function serializeExpireAt(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new KashierConfigError('Invalid expireAt: Date instance is invalid.');
    }
    return value.toISOString();
  }

  const trimmed = requireTrimmedString(value, 'expireAt');
  const match = ISO_8601_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 date string or Date.');
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 calendar date.');
  }

  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      throw new KashierConfigError('Invalid expireAt: time component is out of range.');
    }
  }

  if (match[9] !== undefined && match[10] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new KashierConfigError('Invalid expireAt: timezone offset is out of range.');
    }
  }

  if (Number.isNaN(Date.parse(trimmed))) {
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 date string or Date.');
  }

  return trimmed;
}

function serializeCustomer(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError(
      'Invalid customer: must be a non-null plain object with at least email or reference.',
    );
  }

  const { email, reference } = value;
  if (email !== undefined && typeof email !== 'string') {
    throw new KashierConfigError('Invalid customer.email: must be a string when provided.');
  }
  if (reference !== undefined && typeof reference !== 'string') {
    throw new KashierConfigError('Invalid customer.reference: must be a string when provided.');
  }

  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  const trimmedReference = typeof reference === 'string' ? reference.trim() : '';

  if (trimmedEmail.length === 0 && trimmedReference.length === 0) {
    throw new KashierConfigError(
      'Invalid customer: must include at least one non-empty email or reference.',
    );
  }

  const serialized: Record<string, string> = {};
  if (trimmedEmail.length > 0) {
    serialized.email = trimmedEmail;
  }
  if (trimmedReference.length > 0) {
    serialized.reference = trimmedReference;
  }
  return serialized;
}

function serializeAllowedMethods(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (!Array.isArray(value)) {
    throw new KashierConfigError(
      'Invalid allowedMethods: must be a string or an array of non-empty strings.',
    );
  }
  const normalized: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new KashierConfigError(
        `Invalid allowedMethods[${i}]: each entry must be a non-empty string.`,
      );
    }
    normalized.push(entry.trim());
  }
  return normalized.join(',');
}

function serializeCreateSessionBody<TAgreement extends SessionAgreementBase>(
  params: CreatePaymentSessionParams<TAgreement>,
  merchantId: string,
): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid create session params: expected a plain object.');
  }

  const amount = requireTrimmedString(params.amount, 'amount');
  const order = requireTrimmedString(params.order, 'order');

  if (typeof params.currency !== 'string' || !VALID_CHARGE_CURRENCIES.has(params.currency)) {
    throw new KashierConfigError("Invalid currency: must be one of 'EGP', 'USD', 'GBP', or 'EUR'.");
  }

  const expireAt = serializeExpireAt(params.expireAt);
  const merchantRedirect = validateHttpUrl(params.merchantRedirect, 'merchantRedirect');
  const customer = serializeCustomer(params.customer);

  const type = params.type === undefined ? 'one-time' : params.type;
  if (type !== 'one-time' && type !== 'external') {
    throw new KashierConfigError("Invalid type: must be 'one-time' or 'external'.");
  }

  const display = params.display === undefined ? 'en' : params.display;
  if (display !== 'en' && display !== 'ar') {
    throw new KashierConfigError("Invalid display: must be 'en' or 'ar'.");
  }

  const body: Record<string, unknown> = {
    merchantId,
    amount,
    currency: params.currency,
    order,
    expireAt,
    merchantRedirect,
    customer,
    type,
    display,
  };

  if (params.maxFailureAttempts !== undefined) {
    body.maxFailureAttempts = requirePositiveInteger(
      params.maxFailureAttempts,
      'maxFailureAttempts',
    );
  }

  if (params.paymentType !== undefined) {
    body.paymentType = params.paymentType;
  }

  if (params.allowedMethods !== undefined) {
    body.allowedMethods = serializeAllowedMethods(params.allowedMethods);
  }

  if (params.defaultMethod !== undefined) {
    body.defaultMethod = params.defaultMethod;
  }

  if (params.serverWebhook !== undefined) {
    body.serverWebhook = validateHttpUrl(params.serverWebhook, 'serverWebhook');
  }

  if (params.redirectMethod !== undefined) {
    if (
      params.redirectMethod !== null &&
      params.redirectMethod !== 'get' &&
      params.redirectMethod !== 'post'
    ) {
      throw new KashierConfigError("Invalid redirectMethod: must be 'get', 'post', or null.");
    }
    body.redirectMethod = params.redirectMethod;
  }

  if (params.failureRedirect !== undefined) {
    body.failureRedirect = params.failureRedirect;
  }

  if (params.connectedAccount !== undefined) {
    body.connectedAccount = requireTrimmedString(params.connectedAccount, 'connectedAccount');
  }

  if (params.metaData !== undefined) {
    body.metaData = params.metaData;
  }

  if (params.description !== undefined) {
    body.description = params.description;
  }

  if (params.brandColor !== undefined) {
    body.brandColor = params.brandColor;
  }

  if (params.iframeBackgroundColor !== undefined) {
    body.iframeBackgroundColor = params.iframeBackgroundColor;
  }

  if (params.currencyConversionDefault !== undefined) {
    body.currencyConversionDefault = params.currencyConversionDefault;
  }

  if (params.manualCapture !== undefined) {
    body.manualCapture = params.manualCapture;
  }

  if (params.saveCard !== undefined) {
    body.saveCard = params.saveCard;
  }

  if (params.retrieveSavedCard !== undefined) {
    body.retrieveSavedCard = params.retrieveSavedCard;
  }

  if (params.enable3DS !== undefined) {
    body.enable3DS = params.enable3DS;
  }

  if (params.notes !== undefined) {
    body.notes = params.notes;
  }

  if (params.interactionSource !== undefined) {
    body.interactionSource = params.interactionSource;
  }

  if (params.agreement !== undefined) {
    body.agreement = params.agreement;
  }

  return body;
}

function serializeListQuery(
  params?: ListPaymentSessionsParams,
): Record<string, number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list sessions params: expected a plain object.');
  }

  const query: Record<string, number> = {};
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;

interface ExtractedRedirectParams {
  readonly fields: Partial<Record<RedirectSignatureField, string | undefined>>;
  readonly mode: string | undefined;
  readonly signature: string | undefined;
}

function isFullUrlString(input: string): boolean {
  const schemeSeparatorIndex = input.indexOf('://');
  if (schemeSeparatorIndex === -1) {
    return false;
  }
  const queryIndex = input.indexOf('?');
  const hashIndex = input.indexOf('#');
  const eqIndex = input.indexOf('=');
  if (queryIndex !== -1 && queryIndex < schemeSeparatorIndex) {
    return false;
  }
  if (hashIndex !== -1 && hashIndex < schemeSeparatorIndex) {
    return false;
  }
  if (eqIndex !== -1 && eqIndex < schemeSeparatorIndex) {
    return false;
  }
  return true;
}

function parseRedirectStringToSearchParams(input: string): URLSearchParams {
  if (isFullUrlString(input)) {
    try {
      return new URL(input).searchParams;
    } catch {
      throw new KashierSignatureError('Malformed redirect callback URL.', {
        code: 'MALFORMED_PAYLOAD',
      });
    }
  }

  const hashIndex = input.indexOf('#');
  const withoutHash = hashIndex === -1 ? input : input.slice(0, hashIndex);

  if (withoutHash.startsWith('/')) {
    const queryIndex = withoutHash.indexOf('?');
    if (queryIndex === -1) {
      return new URLSearchParams();
    }
    return new URLSearchParams(withoutHash.slice(queryIndex + 1));
  }

  const queryString = withoutHash.startsWith('?') ? withoutHash.slice(1) : withoutHash;
  return new URLSearchParams(queryString);
}

function readSingleSearchParam(searchParams: URLSearchParams, key: string): string | undefined {
  const values = searchParams.getAll(key);
  if (values.length > 1) {
    throw new KashierSignatureError(`Malformed redirect callback: duplicate "${key}" parameter.`, {
      code: 'MALFORMED_PAYLOAD',
    });
  }
  return values.length === 1 ? values[0] : undefined;
}

function readSingleRecordParam(record: Record<string, unknown>, key: string): string | undefined {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 1) {
      throw new KashierSignatureError(
        `Malformed redirect callback: duplicate "${key}" parameter.`,
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    if (value.length === 0) {
      return undefined;
    }
    if (typeof value[0] !== 'string') {
      throw new KashierSignatureError(
        `Malformed redirect callback: "${key}" parameter must be a string.`,
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    return value[0];
  }
  throw new KashierSignatureError(
    `Malformed redirect callback: "${key}" parameter must be a string.`,
    { code: 'MALFORMED_PAYLOAD' },
  );
}

function readOptionalRecordMode(record: Record<string, unknown>): string | undefined {
  if (!Object.hasOwn(record, 'mode')) {
    return undefined;
  }
  const rawMode = record.mode;
  if (typeof rawMode === 'string') {
    return rawMode;
  }
  if (Array.isArray(rawMode) && rawMode.length > 0 && typeof rawMode[0] === 'string') {
    return rawMode[0];
  }
  return undefined;
}

function extractRedirectParamsFromSearchParams(
  searchParams: URLSearchParams,
): ExtractedRedirectParams {
  const fields: Partial<Record<RedirectSignatureField, string | undefined>> = {};
  for (const field of REDIRECT_SIGNATURE_FIELDS) {
    fields[field] = readSingleSearchParam(searchParams, field);
  }
  const signature = readSingleSearchParam(searchParams, 'signature');
  const mode = searchParams.get('mode') ?? undefined;
  return { fields, mode, signature };
}

function extractRedirectParams(input: RedirectCallbackInput): ExtractedRedirectParams {
  if (typeof input === 'string') {
    return extractRedirectParamsFromSearchParams(parseRedirectStringToSearchParams(input));
  }
  if (input instanceof URL) {
    return extractRedirectParamsFromSearchParams(input.searchParams);
  }
  if (input instanceof URLSearchParams) {
    return extractRedirectParamsFromSearchParams(input);
  }
  if (isPlainRecord(input)) {
    const fields: Partial<Record<RedirectSignatureField, string | undefined>> = {};
    for (const field of REDIRECT_SIGNATURE_FIELDS) {
      fields[field] = readSingleRecordParam(input, field);
    }
    const signature = readSingleRecordParam(input, 'signature');
    const mode = readOptionalRecordMode(input);
    return { fields, mode, signature };
  }

  throw new KashierSignatureError(
    'Malformed redirect callback input: expected a URL, URLSearchParams, query string, or plain object.',
    { code: 'MALFORMED_PAYLOAD' },
  );
}

/**
 * Verifies a Kashier hosted-checkout redirect callback signature in constant time
 * via Web Crypto (`crypto.subtle.verify`) and returns the typed redirect parameters (`AD-18`).
 *
 * Canonicalizes the fixed non-alphabetical 10-field `REDIRECT_SIGNATURE_FIELDS` sequence
 * using raw decoded values (coercing absent `undefined`/`null` values to `'null'` while
 * preserving explicit `""`), excludes `mode`/`signature`/custom parameters, and rejects
 * duplicate occurrences of any signed field or `signature` fail-closed.
 *
 * Throws `KashierConfigError` if `paymentApiKey` is blank or non-string, or
 * `KashierSignatureError` with structured `code` (`'MALFORMED_PAYLOAD'`,
 * `'MISSING_SIGNATURE'`, `'INVALID_HEX'`, or `'SIGNATURE_MISMATCH'`) if verification fails.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export async function parseRedirectParams(
  input: RedirectCallbackInput,
  paymentApiKey: string,
): Promise<VerifiedRedirectParams> {
  if (typeof paymentApiKey !== 'string') {
    throw new KashierConfigError('Invalid paymentApiKey: must be a non-empty string.');
  }
  const trimmedKey = paymentApiKey.trim();
  if (trimmedKey.length === 0) {
    throw new KashierConfigError('Invalid paymentApiKey: must be a non-empty string.');
  }

  const extracted = extractRedirectParams(input);
  const { signature } = extracted;

  if (signature === undefined || signature.trim().length === 0) {
    throw new KashierSignatureError('Missing redirect callback signature parameter.', {
      code: 'MISSING_SIGNATURE',
    });
  }

  if (!HEX_64_REGEX.test(signature)) {
    throw new KashierSignatureError(
      'Invalid redirect callback signature format: expected a 64-character hex digest.',
      { code: 'INVALID_HEX' },
    );
  }

  const canonicalBody = REDIRECT_SIGNATURE_FIELDS.map(
    (field) => `${field}=${extracted.fields[field] ?? 'null'}`,
  ).join('&');

  const isValid = await verifyHmacSha256Hex(trimmedKey, canonicalBody, signature);
  if (!isValid) {
    throw new KashierSignatureError('Redirect callback signature verification failed.', {
      code: 'SIGNATURE_MISMATCH',
    });
  }

  const verified: {
    paymentStatus?: string | undefined;
    cardDataToken?: string | undefined;
    maskedCard?: string | undefined;
    merchantOrderId?: string | undefined;
    orderId?: string | undefined;
    cardBrand?: string | undefined;
    orderReference?: string | undefined;
    transactionId?: string | undefined;
    amount?: string | undefined;
    currency?: string | undefined;
    mode?: string | undefined;
    signature: string;
  } = { signature };

  for (const field of REDIRECT_SIGNATURE_FIELDS) {
    const value = extracted.fields[field];
    if (value !== undefined) {
      verified[field] = value;
    }
  }

  if (extracted.mode !== undefined) {
    verified.mode = extracted.mode;
  }

  return verified;
}

/**
 * Verifies a Kashier hosted-checkout redirect callback signature in constant time
 * via Web Crypto (`crypto.subtle.verify`) (`AD-18`).
 *
 * Resolves `false` without throwing on blank/non-string `paymentApiKey`, missing or
 * malformed signatures, unparseable URLs, duplicate signed parameters, or HMAC mismatches.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export async function verifyRedirectSignature(
  input: RedirectCallbackInput,
  paymentApiKey: string,
): Promise<boolean> {
  try {
    await parseRedirectParams(input, paymentApiKey);
    return true;
  } catch {
    return false;
  }
}

/**
 * Internal factory constructing the frozen `SessionsResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`).
 * Never re-exported from `src/index.ts`.
 */
export function createSessionsResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): SessionsResource {
  const secrets: readonly string[] =
    credentials.transferApiKey !== undefined
      ? [credentials.secretKey, credentials.paymentApiKey, credentials.transferApiKey]
      : [credentials.secretKey, credentials.paymentApiKey];

  const create = async <TAgreement extends SessionAgreementBase = SessionAgreementBase>(
    params: CreatePaymentSessionParams<TAgreement>,
    options?: RequestOptions,
  ): Promise<PaymentSession> => {
    const body = serializeCreateSessionBody(params, credentials.merchantId);
    return http.request<PaymentSession>({
      method: 'POST',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretAndApiKey',
      body,
      options,
    });
  };

  const list = async (
    params?: ListPaymentSessionsParams,
    options?: RequestOptions,
  ): Promise<PaymentSessionListResponse> => {
    const query = serializeListQuery(params);
    return http.request<PaymentSessionListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretKey',
      query,
      options,
    });
  };

  const getStatus = async (
    sessionId: string,
    options?: RequestOptions,
  ): Promise<PaymentSessionDetails> => {
    const trimmedSessionId = requireTrimmedString(sessionId, 'sessionId');
    if (trimmedSessionId === '.' || trimmedSessionId === '..') {
      throw new KashierConfigError(
        'Invalid sessionId: path traversal segments "." and ".." are not allowed.',
      );
    }
    const path = `/v3/payment/sessions/${encodeURIComponent(trimmedSessionId)}/payment`;
    const response = await http.request<unknown>({
      method: 'GET',
      host: 'api',
      path,
      auth: 'secretKey',
      options,
    });

    if (!isPlainRecord(response) || !isPlainRecord(response.data)) {
      throw new KashierApiError(
        'Malformed payment session status response: expected a JSON object with a plain object "data" property.',
        {
          httpStatus: 200,
          endpoint: `GET ${path}`,
          rawBody: redactObject(response, secrets),
        },
      );
    }

    return response.data as unknown as PaymentSessionDetails;
  };

  const verifyRedirectSignatureBound = (input: RedirectCallbackInput): Promise<boolean> =>
    verifyRedirectSignature(input, credentials.paymentApiKey);

  const parseRedirectParamsBound = (
    input: RedirectCallbackInput,
  ): Promise<VerifiedRedirectParams> => parseRedirectParams(input, credentials.paymentApiKey);

  return Object.freeze<SessionsResource>({
    create,
    list,
    getStatus,
    verifyRedirectSignature: verifyRedirectSignatureBound,
    parseRedirectParams: parseRedirectParamsBound,
  });
}
