import type { RequestOptions } from '../../core/types';
import type { ChargeCurrency } from '../../types/common';

/**
 * Supported payment link types across creation and list/export filters.
 * Live `POST`/`PUT /v2/payment-link` accepts `'simple'` and `'professional'` (`OQ-E06-1`);
 * `'FIXED_AMOUNT'` and `'ITEMIZED'` are preserved for OpenAPI/filter compatibility.
 */
export const PAYMENT_LINK_TYPES = Object.freeze([
  'simple',
  'professional',
  'FIXED_AMOUNT',
  'ITEMIZED',
] as const);

/**
 * Payment link type value.
 */
export type PaymentLinkType = (typeof PAYMENT_LINK_TYPES)[number];

/**
 * Supported lifecycle states when creating or filtering Kashier payment links.
 */
export const PAYMENT_LINK_STATES = Object.freeze(['submitted', 'draft'] as const);

/**
 * Payment link lifecycle state value.
 */
export type PaymentLinkState = (typeof PAYMENT_LINK_STATES)[number];

/**
 * Payment status values supported by Kashier payment link filters.
 */
export const PAYMENT_LINK_STATUSES = Object.freeze([
  'PAID',
  'UNPAID',
  'OVERDUE',
  'EXPIRED',
] as const);

/**
 * Payment link payment status value.
 */
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];

/**
 * Virtual currency codes accepted by Kashier for foreign-currency conversion links.
 */
export const PAYMENT_LINK_VIRTUAL_CURRENCIES = Object.freeze([
  'USD_VIRTUAL',
  'EUR_VIRTUAL',
  'GBP_VIRTUAL',
  'SAR_VIRTUAL',
  'AED_VIRTUAL',
] as const);

/**
 * Virtual currency code for foreign-currency conversion payment links.
 */
export type PaymentLinkVirtualCurrency = (typeof PAYMENT_LINK_VIRTUAL_CURRENCIES)[number];

/**
 * Supported delivery channels for `client.paymentLinks.share()`.
 */
export const PAYMENT_LINK_SHARE_OPERATIONS = Object.freeze(['email', 'sms'] as const);

/**
 * Delivery channel for `client.paymentLinks.share()`.
 */
export type PaymentLinkShareOperation = (typeof PAYMENT_LINK_SHARE_OPERATIONS)[number];

/**
 * Currency code accepted on Payment Links: standard chargeable currencies,
 * virtual currency codes (e.g. `'USD_VIRTUAL'`), or any extensible currency string.
 */
export type PaymentLinkCurrency = ChargeCurrency | PaymentLinkVirtualCurrency | (string & {});

/**
 * Sort direction accepted by Kashier payment link export endpoints (`1` ascending, `-1` descending).
 */
export type PaymentLinkSortType = 1 | -1;

/**
 * Additional flat or percentage fee applied on top of a payment link amount.
 */
export interface PaymentLinkExtraFee {
  readonly name: string;
  readonly flatFee?: number | undefined;
  readonly rate?: number | undefined;
}

/**
 * Single product or service line item on an itemized payment link.
 */
export interface PaymentLinkInvoiceItem {
  readonly description: string;
  readonly unitPrice: number;
  readonly quantity: number;
  readonly subTotal: number;
}

/**
 * Customer reference and contact details attached to a payment link.
 */
export interface PaymentLinkCustomer {
  readonly name?: string | undefined;
  readonly id?: string | undefined;
  /**
   * Customer email address.
   * Note (`OQ-E06-1`): live `POST /v2/payment-link` rejects `customer.emailAddress` with HTTP 400;
   * pass it on `createAndShare()` or read it from responses.
   */
  readonly emailAddress?: string | undefined;
  readonly phoneNumber?: string | undefined;
}

/**
 * Merchant store metadata returned on payment link records.
 */
export interface PaymentLinkMerchantInfo {
  readonly storeName?: string | undefined;
}

/**
 * Actor metadata recorded on a payment link history event.
 */
export interface PaymentLinkHistoryUserInfo {
  readonly name?: string | undefined;
}

/**
 * Field-level diff recorded on a payment link history event.
 */
export interface PaymentLinkHistoryStateChanges {
  readonly added?: Readonly<Record<string, unknown>> | undefined;
  readonly updated?: Readonly<Record<string, unknown>> | undefined;
  readonly removed?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Single audit/history event entry for a payment link.
 */
export interface PaymentLinkHistoryRecord {
  readonly event?: string | undefined;
  readonly userInfo?: PaymentLinkHistoryUserInfo | undefined;
  readonly metadata?: Readonly<Record<string, unknown>> | undefined;
  readonly stateChanges?: PaymentLinkHistoryStateChanges | undefined;
  readonly formattedData?: Readonly<Record<string, unknown>> | undefined;
  readonly [key: string]: unknown;
}

/**
 * Pagination metadata returned by `GET /v2/payment-link`.
 */
export interface PaymentLinkPagination {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly total?: number | undefined;
  readonly totalPages?: number | undefined;
}

/**
 * Payment link summary returned by list, create, createAndShare, and update endpoints.
 */
export interface PaymentLinkSummary {
  readonly _id?: string | undefined;
  readonly paymentLinkId?: string | undefined;
  readonly paymentRequestId?: string | undefined;
  readonly merchantId?: string | undefined;
  readonly merchantInfo?: PaymentLinkMerchantInfo | undefined;
  readonly storeName?: string | undefined;
  readonly description?: string | undefined;
  readonly customerName?: string | undefined;
  readonly customer?: PaymentLinkCustomer | string | null | undefined;
  readonly currency?: PaymentLinkCurrency | undefined;
  readonly totalAmount?: number | undefined;
  readonly totalAmountWithoutFees?: number | undefined;
  readonly availableAmountForRefund?: number | undefined;
  readonly paymentType?: PaymentLinkType | (string & {}) | undefined;
  readonly paymentStatus?: PaymentLinkStatus | (string & {}) | undefined;
  readonly state?: PaymentLinkState | (string & {}) | undefined;
  readonly dueDate?: string | null | undefined;
  readonly creationDate?: string | undefined;
  readonly referenceId?: string | undefined;
  readonly invoiceReferenceId?: string | undefined;
  readonly isSuspendedPayment?: boolean | undefined;
  readonly isManualCapture?: boolean | undefined;
  readonly isDeleted?: boolean | undefined;
  readonly isPaymentLink?: boolean | undefined;
  readonly isBulkCreated?: boolean | undefined;
  readonly extraFees?: readonly PaymentLinkExtraFee[] | undefined;
  readonly invoiceItems?: readonly PaymentLinkInvoiceItem[] | undefined;
  readonly labels?: readonly string[] | undefined;
  readonly transactions?: readonly Readonly<Record<string, unknown>>[] | undefined;
  readonly virtualAmount?: number | null | undefined;
  readonly virtualCurrency?: PaymentLinkVirtualCurrency | (string & {}) | null | undefined;
  readonly virtualExchangeRate?: number | null | undefined;
  readonly virtualRateRecordedAt?: string | null | undefined;
  readonly [key: string]: unknown;
}

/**
 * Full payment link details returned by `GET /v2/payment-link/{paymentLinkId}`.
 */
export interface PaymentLinkDetails extends PaymentLinkSummary {
  readonly createdByUserId?: string | undefined;
}

/**
 * Parameters for `client.paymentLinks.create()` and `client.paymentLinks.createAndShare()`.
 */
export interface CreatePaymentLinkParams {
  readonly totalAmount: number;
  readonly currency: PaymentLinkCurrency;
  readonly customer: PaymentLinkCustomer;
  readonly description: string;
  readonly paymentType: PaymentLinkType | (string & {});
  readonly state: PaymentLinkState | (string & {});
  readonly isManualCapture: boolean;
  readonly isSuspendedPayment?: boolean | undefined;
  readonly dueDate?: string | Date | undefined;
  readonly referenceId?: string | undefined;
  readonly extraFees?: readonly PaymentLinkExtraFee[] | undefined;
  /**
   * Preferred SDK property for itemized line items. Mutually exclusive with legacy `items`.
   */
  readonly invoiceItems?: readonly PaymentLinkInvoiceItem[] | undefined;
  /**
   * Optional legacy alias for `invoiceItems`. Passing both `invoiceItems` and `items` throws `KashierConfigError`.
   */
  readonly items?: readonly PaymentLinkInvoiceItem[] | undefined;
  readonly labels?: readonly string[] | undefined;
}

/**
 * Editable fields for `client.paymentLinks.update()` (`PUT /v2/payment-link/{paymentLinkId}`).
 * At least one editable field must be provided; the SDK wraps validated fields in `{ paymentLink: { ... } }`.
 */
export interface UpdatePaymentLinkParams {
  readonly totalAmount?: number | undefined;
  /**
   * @deprecated Live `PUT /v2/payment-link/{paymentLinkId}` rejects `paymentLink.currency` with HTTP 400 (`OQ-E06-2`).
   * Omit `currency` when updating an existing payment link.
   */
  readonly currency?: PaymentLinkCurrency | undefined;
  readonly customer?: PaymentLinkCustomer | undefined;
  readonly description?: string | undefined;
  readonly paymentType?: (PaymentLinkType | (string & {})) | undefined;
  readonly state?: (PaymentLinkState | (string & {})) | undefined;
  readonly isManualCapture?: boolean | undefined;
  readonly isSuspendedPayment?: boolean | undefined;
  readonly dueDate?: string | Date | undefined;
  readonly referenceId?: string | undefined;
  readonly extraFees?: readonly PaymentLinkExtraFee[] | undefined;
  /**
   * Preferred SDK property for itemized line items. Mutually exclusive with legacy `items`.
   */
  readonly invoiceItems?: readonly PaymentLinkInvoiceItem[] | undefined;
  /**
   * Optional legacy alias for `invoiceItems`. Passing both `invoiceItems` and `items` throws `KashierConfigError`.
   */
  readonly items?: readonly PaymentLinkInvoiceItem[] | undefined;
  readonly labels?: readonly string[] | undefined;
}

/**
 * Query parameters for `client.paymentLinks.list()` (`GET /v2/payment-link`).
 */
export interface ListPaymentLinksParams {
  readonly currency?: PaymentLinkCurrency | undefined;
  readonly state?: (PaymentLinkState | (string & {})) | undefined;
  readonly paymentStatus?: (PaymentLinkStatus | (string & {})) | undefined;
  readonly paymentType?: (PaymentLinkType | (string & {})) | undefined;
  readonly startDueDate?: string | Date | undefined;
  readonly endDueDate?: string | Date | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
  readonly startAmountRange?: number | string | undefined;
  readonly endAmountRange?: number | string | undefined;
  readonly search?: string | undefined;
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

/**
 * Request body parameters for `client.paymentLinks.share()` (`POST /v2/payment-link/share`).
 */
export interface SharePaymentLinkParams {
  readonly operation: PaymentLinkShareOperation;
  readonly urlIdentifier: string;
  readonly key: string;
}

/**
 * Request body parameters for `client.paymentLinks.reshare()` (`POST /v2/payment-link/re-share`).
 */
export interface ResharePaymentLinksParams {
  readonly paymentLinkIds: readonly string[];
}

/**
 * Query parameters for `client.paymentLinks.getStatistics()` (`GET /v2/payment-link/statistics`).
 */
export interface PaymentLinkStatisticsParams {
  readonly currency?: PaymentLinkCurrency | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
  readonly search?: string | undefined;
}

/**
 * Query parameters for `client.paymentLinks.listEvents()` (`GET /v2/payment-link/{paymentLinkId}/events`).
 */
export interface PaymentLinkEventsParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

/**
 * Query parameters for `client.paymentLinks.export()` (`POST /v2/payment-link/export`).
 */
export interface ExportPaymentLinksParams {
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly sortBy?: string | undefined;
  readonly sortType?: PaymentLinkSortType | undefined;
  readonly paymentType?: (PaymentLinkType | (string & {})) | undefined;
  readonly paymentStatus?: (PaymentLinkStatus | (string & {})) | undefined;
  readonly currency?: PaymentLinkCurrency | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
  readonly endDueDate?: string | Date | undefined;
  readonly startAmountRange?: number | string | undefined;
  readonly endAmountRange?: number | string | undefined;
  readonly search?: string | undefined;
}

/**
 * Response envelope returned by `create`, `createAndShare`, and `update`.
 */
export interface PaymentLinkResponse {
  readonly message?: string | undefined;
  readonly data: PaymentLinkSummary;
}

/**
 * Response envelope returned by `client.paymentLinks.list()`.
 */
export interface PaymentLinkListResponse {
  readonly envMode?: string | undefined;
  readonly message?: string | undefined;
  readonly data: readonly PaymentLinkSummary[];
  readonly pagination?: PaymentLinkPagination | undefined;
  readonly exchangeRateServiceAvailable?: boolean | undefined;
}

/**
 * History wrapper shape returned on `GET /v2/payment-link/{paymentLinkId}`.
 */
export interface PaymentLinkHistoryEnvelope {
  readonly records?: readonly PaymentLinkHistoryRecord[] | undefined;
}

/**
 * Response envelope returned by `client.paymentLinks.get()`.
 */
export interface PaymentLinkDetailResponse {
  readonly envMode?: string | undefined;
  readonly message?: string | undefined;
  readonly data: PaymentLinkDetails;
  readonly exchangeRateServiceAvailable?: boolean | undefined;
  readonly history?: readonly PaymentLinkHistoryRecord[] | PaymentLinkHistoryEnvelope | undefined;
}

/**
 * Acknowledgement response envelope returned by `delete`, `share`, `reshare`, and `export`.
 */
export interface PaymentLinkMessageResponse {
  readonly message?: string | undefined;
  readonly data?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Live aggregate counter fields returned inside `PaymentLinkStatisticsResponse.statistics` (`OQ-E06-2`).
 */
export interface PaymentLinkStatisticsCounters {
  readonly totalPaymentLinks?: number | undefined;
  readonly paidCount?: number | undefined;
  readonly unpaidCount?: number | undefined;
  readonly overdueCount?: number | undefined;
  readonly expiredCount?: number | undefined;
  readonly cancelledCount?: number | undefined;
  readonly outstandingCount?: number | undefined;
  readonly totalPaidAmount?: number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Aggregate counters returned by `client.paymentLinks.getStatistics()` (`OQ-E06-2`).
 */
export interface PaymentLinkStatisticsResponse {
  readonly message?: string | undefined;
  readonly statistics?: PaymentLinkStatisticsCounters | undefined;
  readonly [key: string]: unknown;
}

/**
 * Response envelope returned by `client.paymentLinks.listEvents()`.
 */
export interface PaymentLinkEventsResponse {
  readonly message?: string | undefined;
  readonly records: readonly PaymentLinkHistoryRecord[];
  readonly pagination?: PaymentLinkPagination | undefined;
}

/**
 * Public `client.paymentLinks` resource interface covering fixed and itemized Payment Links.
 */
export interface PaymentLinksResource {
  create(params: CreatePaymentLinkParams, options?: RequestOptions): Promise<PaymentLinkResponse>;
  createAndShare(
    params: CreatePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkResponse>;
  list(params?: ListPaymentLinksParams, options?: RequestOptions): Promise<PaymentLinkListResponse>;
  get(paymentLinkId: string, options?: RequestOptions): Promise<PaymentLinkDetailResponse>;
  update(
    paymentLinkId: string,
    params: UpdatePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkResponse>;
  delete(paymentLinkId: string, options?: RequestOptions): Promise<PaymentLinkMessageResponse>;
  share(
    params: SharePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse>;
  reshare(
    params: ResharePaymentLinksParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse>;
  getStatistics(
    params?: PaymentLinkStatisticsParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkStatisticsResponse>;
  listEvents(
    paymentLinkId: string,
    params?: PaymentLinkEventsParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkEventsResponse>;
  export(
    params?: ExportPaymentLinksParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse>;
}
