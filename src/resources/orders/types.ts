import type { RequestOptions } from '../../core/types';
import type {
  ChargeCurrency,
  NotApplicableSentinel,
  OrderStatus,
  ReconciliationStatus,
  TransactionStatus,
} from '../../types/common';

/**
 * Complete set of order-level lifecycle statuses returned by Kashier Orders v3,
 * extending `OrderStatus` additively without altering `src/types/common.ts`.
 */
export const RECONCILED_ORDER_STATUSES = Object.freeze([
  'INITIATED',
  'PENDING',
  'CAPTURED',
  'AUTHORIZED',
  'FAILED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'VOIDED',
  'CANCELLED',
  'REVERSED',
  'EXPIRED',
  'REJECTED',
] as const);

/**
 * Order-level lifecycle status returned by Kashier Orders v3.
 */
export type ReconciledOrderStatus = OrderStatus | 'CANCELLED' | 'EXPIRED' | 'REJECTED';

/**
 * Complete set of transaction-level statuses returned by Kashier Orders v3 / Transactions v2,
 * extending `TransactionStatus` additively without altering `src/types/common.ts`.
 */
export const RECONCILED_TRANSACTION_STATUSES = Object.freeze([
  'SUCCESS',
  'FAILURE',
  'PENDING',
  'UNKNOWN',
  'INITIATED',
  'EXPIRED',
  'CANCEL',
  'REVOKED',
] as const);

/**
 * Transaction-level lifecycle status returned by Kashier endpoints.
 */
export type ReconciledTransactionStatus =
  | TransactionStatus
  | 'INITIATED'
  | 'EXPIRED'
  | 'CANCEL'
  | 'REVOKED';

/**
 * Reconciliation status values returned on Kashier orders and transactions
 * under the literal single-`i` wire key `reconcilation`.
 */
export const RECONCILIATION_STATUSES = Object.freeze(['OK', 'NA', 'Failed', 'Not_Exists'] as const);

/**
 * Canonical `apiOperation` values injected by Kashier order lifecycle mutations (`AD-21`, `OQ-5`).
 */
export const ORDER_MUTATION_OPERATIONS = Object.freeze([
  'REFUND',
  'VOID',
  'CAPTURE',
  'REVERSAL',
] as const);

/**
 * Order lifecycle mutation operation discriminator.
 */
export type OrderMutationOperation = 'REFUND' | 'VOID' | 'CAPTURE' | 'REVERSAL';

/**
 * Bilingual message object returned across Kashier v2/v3 endpoints.
 */
export interface LocalizedMessage {
  readonly en?: string | undefined;
  readonly ar?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Pagination metadata returned by Kashier order and transaction list endpoints.
 */
export interface OrderPagination {
  readonly total?: number | undefined;
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly pages?: number | undefined;
  readonly lastPage?: number | string | null | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful transaction entry nested inside a `ReconciledOrder`.
 * Preserves Kashier's literal single-`i` wire key `reconcilation` alongside
 * two-`i` `merchantWebhookReconciliation` and `"NA"` sentinels (`AD-5`).
 */
export interface ReconciledOrderTransaction {
  readonly operation?: string | undefined;
  readonly status?: ReconciledTransactionStatus | (string & {}) | undefined;
  readonly transactionId?: string | NotApplicableSentinel | undefined;
  readonly transactionResponseCode?: string | NotApplicableSentinel | undefined;
  readonly transactionResponseMessage?: LocalizedMessage | undefined;
  /**
   * Kashier's literal single-`i` wire reconciliation key (`reconcilation`).
   * Note: `"OK"` confirms gateway/processor reconciliation even on declined (`FAILURE`) transactions.
   */
  readonly reconcilation?: ReconciliationStatus | (string & {}) | undefined;
  /**
   * Kashier's two-`i` merchant webhook reconciliation status (`merchantWebhookReconciliation`).
   */
  readonly merchantWebhookReconciliation?: ReconciliationStatus | (string & {}) | undefined;
  readonly isSettled?: boolean | undefined;
  readonly settlementDate?: string | NotApplicableSentinel | undefined;
  readonly settlementWindowId?: string | NotApplicableSentinel | undefined;
  readonly settlementBatchId?: string | NotApplicableSentinel | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful order record returned by `GET /v3/payment/orders`.
 * Preserves literal single-`i` `reconcilation` and `"NA"` sentinels (`AD-5`).
 */
export interface ReconciledOrder {
  readonly merchantOrderId: string;
  readonly orderId: string | NotApplicableSentinel;
  readonly orderReference?: string | NotApplicableSentinel | undefined;
  readonly status: ReconciledOrderStatus | (string & {});
  /**
   * Kashier's literal single-`i` wire reconciliation key (`reconcilation`).
   */
  readonly reconcilation?: ReconciliationStatus | (string & {}) | undefined;
  readonly transactions: readonly ReconciledOrderTransaction[];
  readonly [key: string]: unknown;
}

/**
 * Query parameters for `GET /v3/payment/orders`.
 */
export interface SearchOrdersParams {
  /**
   * Required partial case-insensitive match on `merchantOrderId` (1..100 characters after trim).
   */
  readonly search: string;
  readonly status?: ReconciledOrderStatus | (string & {}) | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

/**
 * Raw paginated response envelope returned by `GET /v3/payment/orders`.
 */
export interface SearchOrdersResponse {
  readonly status?: string | undefined;
  readonly message?: string | undefined;
  readonly data: readonly ReconciledOrder[];
  readonly pagination?: OrderPagination | undefined;
  readonly [key: string]: unknown;
}

/**
 * Status filter values accepted by `GET /v2/aggregator/transactions`.
 */
export type TransactionListStatusFilter = 'approved' | 'rejected' | 'unknown' | (string & {});

/**
 * Channel filter values accepted by `GET /v2/aggregator/transactions`.
 */
export type TransactionChannelFilter = 'online' | 'pos' | (string & {});

/**
 * Transaction type filter values accepted by `GET /v2/aggregator/transactions`.
 */
export type TransactionTypeFilter = 'payment' | 'refund' | (string & {});

/**
 * Payment method filter values accepted by `GET /v2/aggregator/transactions`.
 */
export type TransactionMethodFilter =
  | 'card'
  | 'wallet'
  | 'valu'
  | 'octo'
  | 'souhoola'
  | (string & {});

/**
 * Query parameters for `GET /v2/aggregator/transactions`.
 */
export interface ListTransactionsParams {
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly sortBy?: string | undefined;
  readonly sortType?: 1 | -1 | undefined;
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly status?: TransactionListStatusFilter | undefined;
  readonly search?: string | undefined;
  readonly amountFrom?: string | number | undefined;
  readonly amountTo?: string | number | undefined;
  readonly channel?: TransactionChannelFilter | undefined;
  readonly type?: TransactionTypeFilter | undefined;
  readonly method?: TransactionMethodFilter | undefined;
}

/**
 * Card details nested under `TransactionSourceOfFunds.cardInfo`.
 */
export interface TransactionCardInfo {
  readonly maskedCard?: string | undefined;
  readonly cardBrand?: string | undefined;
  readonly cardHolderName?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly agreement?: unknown;
  readonly [key: string]: unknown;
}

/**
 * Source of funds wrapper on list transaction records.
 */
export interface TransactionSourceOfFunds {
  readonly cardInfo?: TransactionCardInfo | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful transaction record returned in `GET /v2/aggregator/transactions` `body[]`.
 */
export interface TransactionRecord {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly transactionId?: string | undefined;
  readonly createdAt?: string | undefined;
  readonly merchantId?: string | undefined;
  readonly storeName?: string | undefined;
  readonly orderReference?: string | undefined;
  readonly merchantOrderId?: string | number | undefined;
  readonly amount?: number | string | undefined;
  readonly totalCapturedAmount?: number | string | undefined;
  readonly totalRefundedAmount?: number | string | undefined;
  readonly totalAuthorizedAmount?: string | number | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly method?: string | undefined;
  readonly channel?: string | undefined;
  readonly type?: string | undefined;
  readonly status?: string | undefined;
  readonly lastStatus?: string | undefined;
  readonly paymentAgreement?: string | undefined;
  readonly sourceOfFunds?: TransactionSourceOfFunds | undefined;
  readonly targetedTransaction?: string | undefined;
  readonly targetedTransactionOperation?: string | undefined;
  readonly isVoided?: boolean | undefined;
  readonly isCancelled?: boolean | undefined;
  readonly date?: string | undefined;
  readonly responseDate?: string | undefined;
  readonly settlementDate?: string | NotApplicableSentinel | undefined;
  readonly bankValueDate?: string | NotApplicableSentinel | undefined;
  readonly bankSettlementDate?: string | NotApplicableSentinel | undefined;
  readonly formattedDate?: string | undefined;
  readonly dateTime?: string | undefined;
  readonly lastModifiedDate?: string | undefined;
  readonly issuer?: string | undefined;
  readonly issuerAuthorizationCode?: string | NotApplicableSentinel | undefined;
  readonly transactionResponseCode?: string | undefined;
  readonly transactionResponseMessage?: LocalizedMessage | undefined;
  readonly transactions?: readonly Record<string, unknown>[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw paginated response envelope returned by `GET /v2/aggregator/transactions`.
 */
export interface TransactionListResponse {
  readonly body: readonly TransactionRecord[];
  readonly pagination?: OrderPagination | undefined;
  readonly message?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Order summary nested inside `TransactionDetails.order`.
 */
export interface TransactionOrderSummary {
  readonly orderReference?: string | undefined;
  readonly orderId?: string | undefined;
  readonly feeTrxAmount?: string | number | undefined;
  readonly feeVatAmount?: string | number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Detailed source of funds returned on `TransactionDetails.sourceOfFunds`.
 */
export interface TransactionDetailSourceOfFunds {
  readonly maskedCard?: string | undefined;
  readonly cardBrand?: string | undefined;
  readonly cardHolderName?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly expiryYear?: string | undefined;
  readonly expiryMonth?: string | undefined;
  readonly storedOnFile?: string | undefined;
  readonly save?: boolean | null | undefined;
  readonly agreement?: unknown;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful transaction details unwrapped from `GET /v2/aggregator/transactions/{transactionId}`.
 */
export interface TransactionDetails {
  readonly transactionId?: string | undefined;
  readonly method?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly paymentChannel?: string | undefined;
  readonly status?: string | undefined;
  readonly paymentStatus?: string | undefined;
  readonly date?: string | undefined;
  readonly trxType?: string | undefined;
  readonly merchantOrderId?: string | number | undefined;
  readonly metaData?: Readonly<Record<string, unknown>> | undefined;
  readonly transactionResponseCode?: string | undefined;
  readonly transactionResponseMessage?: LocalizedMessage | undefined;
  readonly isReversed?: boolean | undefined;
  readonly isVoided?: boolean | undefined;
  readonly order?: TransactionOrderSummary | undefined;
  readonly sourceOfFunds?: TransactionDetailSourceOfFunds | undefined;
  readonly transactions?: readonly Record<string, unknown>[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Query parameters for `GET /v3/payment/export`.
 */
export interface ExportTransactionsParams {
  readonly status?: string | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
}

/**
 * Asynchronous JSON email export acknowledgement returned by `GET /v3/payment/export`.
 */
export interface ExportTransactionsResponse {
  readonly messages?: LocalizedMessage | undefined;
  readonly message?: string | undefined;
  readonly status?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Normalized fail-closed reconciliation classification for an order or transaction.
 */
export type OrderReconciliationOutcome =
  | 'confirmed_paid'
  | 'confirmed_failed'
  | 'terminal_other'
  | 'ambiguous';

/**
 * Structural input accepted by `getReconciliationStatus()` and `isSafeToRetry()`.
 * Accepts a `ReconciledOrder`, a `ReconciledOrderTransaction`, or any structural subset.
 */
export interface OrderReconciliationInput {
  readonly status?: string | undefined;
  /**
   * Kashier's literal single-`i` wire reconciliation key (`reconcilation`).
   */
  readonly reconcilation?: ReconciliationStatus | (string & {}) | null | undefined;
  readonly transactions?: readonly ReconciledOrderTransaction[] | undefined;
}

/**
 * Fail-closed reconciliation assessment returned by `getReconciliationStatus()`.
 */
export interface OrderReconciliationAssessment {
  readonly outcome: OrderReconciliationOutcome;
  readonly safeToRetry: boolean;
  readonly isPaid: boolean;
  readonly isTerminal: boolean;
  readonly isReconciled: boolean;
  readonly status: string | undefined;
  /**
   * Effective single-`i` wire reconciliation status resolved from the order/transactions.
   */
  readonly reconcilation: ReconciliationStatus | (string & {}) | undefined;
  readonly reason: string;
}

/**
 * Parameters for `client.orders.refund()` (`PUT fep/v3/orders/{orderId}`).
 * Omit `amount` for a full refund; supply `amount` for a partial refund.
 */
export interface RefundOrderParams {
  readonly amount?: number | undefined;
  readonly targetTransactionId?: string | undefined;
  readonly reason?: string | undefined;
}

/**
 * Parameters for `client.orders.void()` (`PUT fep/v3/orders/{orderId}`).
 * Covers both pre-settlement cancellation and authorization hold release.
 */
export interface VoidOrderParams {
  readonly amount?: number | undefined;
  readonly targetTransactionId?: string | undefined;
  readonly reason?: string | undefined;
}

/**
 * Parameters for `client.orders.capture()` (`PUT fep/v3/orders/{orderId}`).
 * Set `autoVoid: true` on partial captures to release the remaining authorization hold.
 */
export interface CaptureOrderParams {
  readonly amount?: number | undefined;
  readonly autoVoid?: boolean | undefined;
}

/**
 * Parameters for `client.orders.reverse()` (`PUT api/v3/payment/reversal/{orderId}`).
 * Applicable strictly to POS (card-present) and BNPL transactions.
 */
export interface ReverseOrderParams {
  readonly reason?: string | undefined;
}

/**
 * Nested response payload returned inside `OrderOperationResult.response`.
 */
export interface OrderOperationResponsePayload {
  readonly status?: string | undefined;
  readonly result?: string | undefined;
  readonly apiOperation?: OrderMutationOperation | (string & {}) | undefined;
  readonly operation?: string | undefined;
  readonly gatewayCode?: string | undefined;
  readonly gatewayMessage?: string | undefined;
  readonly transactionResponseCode?: string | undefined;
  readonly transactionResponseMessage?: LocalizedMessage | undefined;
  readonly transactionId?: string | undefined;
  readonly orderId?: string | undefined;
  readonly merchantOrderId?: string | number | undefined;
  readonly orderReference?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly transactionDate?: string | undefined;
  readonly settlementDate?: string | NotApplicableSentinel | undefined;
  readonly creationDate?: string | undefined;
  readonly totalAuthorizedAmount?: number | string | undefined;
  readonly totalCapturedAmount?: number | string | undefined;
  readonly totalRefundedAmount?: number | string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful response returned by order lifecycle mutations (`refund`, `void`, `capture`, `reverse`).
 * HTTP `200` business outcomes (including `FAILURE` or `PENDING`) return without throwing (`AD-4`).
 */
export interface OrderOperationResult {
  readonly response?: OrderOperationResponsePayload | undefined;
  readonly transactionId?: string | undefined;
  readonly messages?: LocalizedMessage | undefined;
  readonly status?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Public Orders & Reconciliation resource facade attached to `Kashier.orders`.
 */
export interface OrdersResource {
  search(params: SearchOrdersParams, options?: RequestOptions): Promise<SearchOrdersResponse>;
  listTransactions(
    params?: ListTransactionsParams,
    options?: RequestOptions,
  ): Promise<TransactionListResponse>;
  getTransaction(transactionId: string, options?: RequestOptions): Promise<TransactionDetails>;
  exportTransactions(
    params?: ExportTransactionsParams,
    options?: RequestOptions,
  ): Promise<ExportTransactionsResponse>;
  /**
   * Executes a post-settlement full or partial refund via `PUT fep/v3/orders/{orderId}` (`AD-21`, `OQ-5`).
   * Debited strictly from available Kashier balance (pending balance is excluded).
   * Defaults to `0` automatic retries (`INV-4`); HTTP `200` outcomes (`SUCCESS`/`FAILURE`/`PENDING`) return without throwing.
   */
  refund(
    orderId: string,
    params?: RefundOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult>;
  /**
   * Executes a pre-settlement cancellation or authorization hold release via `PUT fep/v3/orders/{orderId}` (`AD-21`, `OQ-5`).
   * No separate hold-release endpoint exists — void the authorize `targetTransactionId` to release a hold.
   * Defaults to `0` automatic retries (`INV-4`); successful voids leave the order in `CANCELLED`/`VOIDED` state.
   */
  void(
    orderId: string,
    params?: VoidOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult>;
  /**
   * Captures a `manualCapture: true` authorized hold via `PUT fep/v3/orders/{orderId}` (`AD-21`, `OQ-5`).
   * Hold windows expire in 7 or 30 days depending on merchant configuration; pass `autoVoid: true` on partial captures
   * to release the remaining uncaptured hold. Defaults to `0` automatic retries (`INV-4`).
   */
  capture(
    orderId: string,
    params?: CaptureOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult>;
  /**
   * Executes a rail-level reversal via `PUT api/v3/payment/reversal/{orderId}` (`AD-21`, `OQ-5`).
   * Strictly for POS (card-present) and BNPL transactions; online card sales must use `void()` (pre-settlement)
   * or `refund()` (post-settlement). Defaults to `0` automatic retries (`INV-4`).
   */
  reverse(
    orderId: string,
    params?: ReverseOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult>;
  getReconciliationStatus(input: OrderReconciliationInput): OrderReconciliationAssessment;
  isSafeToRetry(input: OrderReconciliationInput): boolean;
}
