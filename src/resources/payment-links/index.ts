import type { HttpClient } from '../../core/http';
import type { RequestOptions } from '../../core/types';
import type {
  CreatePaymentLinkParams,
  ExportPaymentLinksParams,
  ListPaymentLinksParams,
  PaymentLinkDetailResponse,
  PaymentLinkEventsParams,
  PaymentLinkEventsResponse,
  PaymentLinkListResponse,
  PaymentLinkMessageResponse,
  PaymentLinkResponse,
  PaymentLinkStatisticsParams,
  PaymentLinkStatisticsResponse,
  PaymentLinksResource,
  ResharePaymentLinksParams,
  SharePaymentLinkParams,
  UpdatePaymentLinkParams,
} from './types';
import {
  requirePaymentLinkId,
  serializeCreatePaymentLinkBody,
  serializeExportPaymentLinksQuery,
  serializeListPaymentLinksQuery,
  serializePaymentLinkEventsQuery,
  serializePaymentLinkStatisticsQuery,
  serializeResharePaymentLinksBody,
  serializeSharePaymentLinkBody,
  serializeUpdatePaymentLinkBody,
} from './validation';

export type {
  CreatePaymentLinkParams,
  ExportPaymentLinksParams,
  ListPaymentLinksParams,
  PaymentLinkCurrency,
  PaymentLinkCustomer,
  PaymentLinkDetailResponse,
  PaymentLinkDetails,
  PaymentLinkEventsParams,
  PaymentLinkEventsResponse,
  PaymentLinkExtraFee,
  PaymentLinkHistoryEnvelope,
  PaymentLinkHistoryRecord,
  PaymentLinkHistoryStateChanges,
  PaymentLinkHistoryUserInfo,
  PaymentLinkInvoiceItem,
  PaymentLinkListResponse,
  PaymentLinkMerchantInfo,
  PaymentLinkMessageResponse,
  PaymentLinkPagination,
  PaymentLinkResponse,
  PaymentLinkShareOperation,
  PaymentLinkSortType,
  PaymentLinkState,
  PaymentLinkStatisticsCounters,
  PaymentLinkStatisticsParams,
  PaymentLinkStatisticsResponse,
  PaymentLinkStatus,
  PaymentLinkSummary,
  PaymentLinksResource,
  PaymentLinkType,
  PaymentLinkVirtualCurrency,
  ResharePaymentLinksParams,
  SharePaymentLinkParams,
  UpdatePaymentLinkParams,
} from './types';
export {
  PAYMENT_LINK_SHARE_OPERATIONS,
  PAYMENT_LINK_STATES,
  PAYMENT_LINK_STATUSES,
  PAYMENT_LINK_TYPES,
  PAYMENT_LINK_VIRTUAL_CURRENCIES,
} from './types';

/**
 * Internal factory constructing the frozen `PaymentLinksResource` bound to a single
 * `Kashier` instance's private `HttpClient` (`AD-16`, `AD-36`).
 * Never re-exported from `src/index.ts`.
 */
export function createPaymentLinksResource(http: HttpClient): PaymentLinksResource {
  const create = async (
    params: CreatePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkResponse> => {
    const body = serializeCreatePaymentLinkBody(params, 'create');
    return http.request<PaymentLinkResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/payment-link',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const createAndShare = async (
    params: CreatePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkResponse> => {
    const body = serializeCreatePaymentLinkBody(params, 'createAndShare');
    return http.request<PaymentLinkResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/payment-link/create-and-share',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const list = async (
    params?: ListPaymentLinksParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkListResponse> => {
    const query = serializeListPaymentLinksQuery(params);
    return http.request<PaymentLinkListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/payment-link',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const get = async (
    paymentLinkId: string,
    options?: RequestOptions,
  ): Promise<PaymentLinkDetailResponse> => {
    const trimmedId = requirePaymentLinkId(paymentLinkId, 'paymentLinkId');
    return http.request<PaymentLinkDetailResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/payment-link/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const update = async (
    paymentLinkId: string,
    params: UpdatePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkResponse> => {
    const trimmedId = requirePaymentLinkId(paymentLinkId, 'paymentLinkId');
    const body = serializeUpdatePaymentLinkBody(params);
    return http.request<PaymentLinkResponse>({
      method: 'PUT',
      host: 'api',
      path: `/v2/payment-link/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const deletePaymentLink = async (
    paymentLinkId: string,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse> => {
    const trimmedId = requirePaymentLinkId(paymentLinkId, 'paymentLinkId');
    const response = await http.request<PaymentLinkMessageResponse | undefined>({
      method: 'DELETE',
      host: 'api',
      path: `/v2/payment-link/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
    return response ?? {};
  };

  const share = async (
    params: SharePaymentLinkParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse> => {
    const body = serializeSharePaymentLinkBody(params);
    return http.request<PaymentLinkMessageResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/payment-link/share',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const reshare = async (
    params: ResharePaymentLinksParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse> => {
    const body = serializeResharePaymentLinksBody(params);
    return http.request<PaymentLinkMessageResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/payment-link/re-share',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const getStatistics = async (
    params?: PaymentLinkStatisticsParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkStatisticsResponse> => {
    const query = serializePaymentLinkStatisticsQuery(params);
    return http.request<PaymentLinkStatisticsResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/payment-link/statistics',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const listEvents = async (
    paymentLinkId: string,
    params?: PaymentLinkEventsParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkEventsResponse> => {
    const trimmedId = requirePaymentLinkId(paymentLinkId, 'paymentLinkId');
    const query = serializePaymentLinkEventsQuery(params);
    return http.request<PaymentLinkEventsResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/payment-link/${encodeURIComponent(trimmedId)}/events`,
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const exportPaymentLinks = async (
    params?: ExportPaymentLinksParams,
    options?: RequestOptions,
  ): Promise<PaymentLinkMessageResponse> => {
    const query = serializeExportPaymentLinksQuery(params);
    return http.request<PaymentLinkMessageResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/payment-link/export',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  return Object.freeze<PaymentLinksResource>({
    create,
    createAndShare,
    list,
    get,
    update,
    delete: deletePaymentLink,
    share,
    reshare,
    getStatistics,
    listEvents,
    export: exportPaymentLinks,
  });
}
