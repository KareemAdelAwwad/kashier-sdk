import { isPlainRecord, KashierApiError, redactObject } from '../../core/errors';
import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import { getReconciliationStatus, isSafeToRetry } from './reconciliation';
import type {
  CaptureOrderParams,
  ExportTransactionsParams,
  ExportTransactionsResponse,
  ListTransactionsParams,
  OrderOperationResult,
  OrdersResource,
  RefundOrderParams,
  ReverseOrderParams,
  SearchOrdersParams,
  SearchOrdersResponse,
  TransactionDetails,
  TransactionListResponse,
  VoidOrderParams,
} from './types';
import {
  requirePathId,
  serializeCaptureBody,
  serializeExportTransactionsQuery,
  serializeFepTransactionBody,
  serializeListTransactionsQuery,
  serializeReverseBody,
  serializeSearchOrdersQuery,
} from './validation';

export { getReconciliationStatus, isSafeToRetry } from './reconciliation';
export type {
  CaptureOrderParams,
  ExportTransactionsParams,
  ExportTransactionsResponse,
  ListTransactionsParams,
  LocalizedMessage,
  OrderMutationOperation,
  OrderOperationResponsePayload,
  OrderOperationResult,
  OrderPagination,
  OrderReconciliationAssessment,
  OrderReconciliationInput,
  OrderReconciliationOutcome,
  OrdersResource,
  ReconciledOrder,
  ReconciledOrderStatus,
  ReconciledOrderTransaction,
  ReconciledTransactionStatus,
  RefundOrderParams,
  ReverseOrderParams,
  SearchOrdersParams,
  SearchOrdersResponse,
  TransactionCardInfo,
  TransactionChannelFilter,
  TransactionDetailSourceOfFunds,
  TransactionDetails,
  TransactionListResponse,
  TransactionListStatusFilter,
  TransactionMethodFilter,
  TransactionOrderSummary,
  TransactionRecord,
  TransactionSourceOfFunds,
  TransactionTypeFilter,
  VoidOrderParams,
} from './types';
export {
  ORDER_MUTATION_OPERATIONS,
  RECONCILED_ORDER_STATUSES,
  RECONCILED_TRANSACTION_STATUSES,
  RECONCILIATION_STATUSES,
} from './types';

/**
 * Internal factory constructing the frozen `OrdersResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`, `AD-20`).
 * Never re-exported from `src/index.ts`.
 */
export function createOrdersResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): OrdersResource {
  const secrets: readonly string[] =
    credentials.transferApiKey !== undefined
      ? [credentials.secretKey, credentials.paymentApiKey, credentials.transferApiKey]
      : [credentials.secretKey, credentials.paymentApiKey];

  const search = async (
    params: SearchOrdersParams,
    options?: RequestOptions,
  ): Promise<SearchOrdersResponse> => {
    const query = serializeSearchOrdersQuery(params);
    return http.request<SearchOrdersResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/orders',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const listTransactions = async (
    params?: ListTransactionsParams,
    options?: RequestOptions,
  ): Promise<TransactionListResponse> => {
    const query = serializeListTransactionsQuery(params);
    return http.request<TransactionListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/aggregator/transactions',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const getTransaction = async (
    transactionId: string,
    options?: RequestOptions,
  ): Promise<TransactionDetails> => {
    const trimmedId = requirePathId(transactionId, 'transactionId');
    const path = `/v2/aggregator/transactions/${encodeURIComponent(trimmedId)}`;
    const response = await http.request<unknown>({
      method: 'GET',
      host: 'api',
      path,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });

    if (!isPlainRecord(response) || !isPlainRecord(response.body)) {
      throw new KashierApiError(
        'Malformed transaction details response: expected a JSON object with a plain object "body" property.',
        {
          httpStatus: 200,
          endpoint: `GET ${path}`,
          rawBody: redactObject(response, secrets),
        },
      );
    }

    return response.body as unknown as TransactionDetails;
  };

  const exportTransactions = async (
    params?: ExportTransactionsParams,
    options?: RequestOptions,
  ): Promise<ExportTransactionsResponse> => {
    const query = serializeExportTransactionsQuery(params);
    return http.request<ExportTransactionsResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/export',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const putFepOrderMutation = async (
    trimmedOrderId: string,
    body: Record<string, unknown>,
    options?: RequestOptions,
  ): Promise<OrderOperationResult> => {
    return http.request<OrderOperationResult>({
      method: 'PUT',
      host: 'fep',
      path: `/v3/orders/${encodeURIComponent(trimmedOrderId)}`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const refund = async (
    orderId: string,
    params?: RefundOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult> => {
    const trimmedOrderId = requirePathId(orderId, 'orderId');
    return putFepOrderMutation(
      trimmedOrderId,
      serializeFepTransactionBody('REFUND', params),
      options,
    );
  };

  const voidOrder = async (
    orderId: string,
    params?: VoidOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult> => {
    const trimmedOrderId = requirePathId(orderId, 'orderId');
    return putFepOrderMutation(
      trimmedOrderId,
      serializeFepTransactionBody('VOID', params),
      options,
    );
  };

  const capture = async (
    orderId: string,
    params?: CaptureOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult> => {
    const trimmedOrderId = requirePathId(orderId, 'orderId');
    return putFepOrderMutation(trimmedOrderId, serializeCaptureBody(params), options);
  };

  const reverse = async (
    orderId: string,
    params?: ReverseOrderParams,
    options?: RequestOptions,
  ): Promise<OrderOperationResult> => {
    const trimmedOrderId = requirePathId(orderId, 'orderId');
    const body = serializeReverseBody(params);
    return http.request<OrderOperationResult>({
      method: 'PUT',
      host: 'api',
      path: `/v3/payment/reversal/${encodeURIComponent(trimmedOrderId)}`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  return Object.freeze<OrdersResource>({
    search,
    listTransactions,
    getTransaction,
    exportTransactions,
    refund,
    void: voidOrder,
    capture,
    reverse,
    getReconciliationStatus,
    isSafeToRetry,
  });
}
