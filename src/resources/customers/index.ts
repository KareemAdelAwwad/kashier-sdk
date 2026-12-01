import { isPlainRecord } from '../../core/errors';
import type { HttpClient } from '../../core/http';
import type { RequestOptions } from '../../core/types';
import type {
  CreateCustomerParams,
  CustomerAuditLogsParams,
  CustomerAuditLogsResponse,
  CustomerDetailResponse,
  CustomerListResponse,
  CustomerMessageResponse,
  CustomerPaymentLinksParams,
  CustomerPaymentLinksResponse,
  CustomerProfile,
  CustomerResponse,
  CustomersResource,
  ExportCustomerBatchParams,
  ExportCustomersParams,
  ListCustomersParams,
  UpdateCustomerParams,
} from './types';
import {
  requireCustomerId,
  serializeCustomerPaginationQuery,
  serializeCustomerWriteBody,
  serializeExportCustomerBatchBody,
  serializeExportCustomersQuery,
  serializeListCustomersQuery,
} from './validation';

export type {
  CreateCustomerParams,
  CustomerAuditLogsParams,
  CustomerAuditLogsResponse,
  CustomerCommunicationChannel,
  CustomerCustomField,
  CustomerDetailResponse,
  CustomerDetails,
  CustomerListPage,
  CustomerListResponse,
  CustomerMessageResponse,
  CustomerPaymentLinkRecord,
  CustomerPaymentLinksPage,
  CustomerPaymentLinksParams,
  CustomerPaymentLinksResponse,
  CustomerProfile,
  CustomerResponse,
  CustomerSortType,
  CustomersResource,
  CustomerTimelineActor,
  CustomerTimelineEntry,
  ExportCustomerBatchParams,
  ExportCustomersParams,
  ListCustomersParams,
  UpdateCustomerParams,
} from './types';
export { CUSTOMER_COMMUNICATION_CHANNELS } from './types';

function normalizeUpdateCustomerResponse(response: unknown): CustomerResponse {
  if (
    isPlainRecord(response) &&
    isPlainRecord(response.body) &&
    isPlainRecord(response.body.body) &&
    response.body._id === undefined &&
    response.body.customerId === undefined
  ) {
    const message =
      typeof response.body.message === 'string'
        ? response.body.message
        : typeof response.message === 'string'
          ? response.message
          : undefined;
    return {
      body: response.body.body as unknown as CustomerProfile,
      ...(message !== undefined ? { message } : {}),
    };
  }
  return response as CustomerResponse;
}

/**
 * Internal factory constructing the frozen `CustomersResource` bound to a single
 * `Kashier` instance's private `HttpClient` (`AD-16`, `AD-37`).
 * Never re-exported from `src/index.ts`.
 */
export function createCustomersResource(http: HttpClient): CustomersResource {
  const create = async (
    params: CreateCustomerParams,
    options?: RequestOptions,
  ): Promise<CustomerResponse> => {
    const body = serializeCustomerWriteBody(params, 'create');
    return http.request<CustomerResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/customers',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const list = async (
    params?: ListCustomersParams,
    options?: RequestOptions,
  ): Promise<CustomerListResponse> => {
    const query = serializeListCustomersQuery(params);
    return http.request<CustomerListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/customers',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const get = async (id: string, options?: RequestOptions): Promise<CustomerDetailResponse> => {
    const trimmedId = requireCustomerId(id, 'id');
    return http.request<CustomerDetailResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/customers/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const update = async (
    id: string,
    params: UpdateCustomerParams,
    options?: RequestOptions,
  ): Promise<CustomerResponse> => {
    const trimmedId = requireCustomerId(id, 'id');
    const body = serializeCustomerWriteBody(params, 'update');
    const response = await http.request<unknown>({
      method: 'PUT',
      host: 'api',
      path: `/v2/customers/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
    return normalizeUpdateCustomerResponse(response);
  };

  const deleteCustomer = async (
    id: string,
    options?: RequestOptions,
  ): Promise<CustomerMessageResponse> => {
    const trimmedId = requireCustomerId(id, 'id');
    const response = await http.request<CustomerMessageResponse | undefined>({
      method: 'DELETE',
      host: 'api',
      path: `/v2/customers/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
    return response ?? {};
  };

  const listPaymentLinks = async (
    id: string,
    params?: CustomerPaymentLinksParams,
    options?: RequestOptions,
  ): Promise<CustomerPaymentLinksResponse> => {
    const trimmedId = requireCustomerId(id, 'id');
    const query = serializeCustomerPaginationQuery(params, 'customer payment links');
    return http.request<CustomerPaymentLinksResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/customers/${encodeURIComponent(trimmedId)}/payment-links`,
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const listAuditLogs = async (
    id: string,
    params?: CustomerAuditLogsParams,
    options?: RequestOptions,
  ): Promise<CustomerAuditLogsResponse> => {
    const trimmedId = requireCustomerId(id, 'id');
    const query = serializeCustomerPaginationQuery(params, 'customer audit logs');
    return http.request<CustomerAuditLogsResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/customers/audit-logs/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const exportCustomers = async (
    params?: ExportCustomersParams,
    options?: RequestOptions,
  ): Promise<CustomerMessageResponse> => {
    const query = serializeExportCustomersQuery(params);
    return http.request<CustomerMessageResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/customers/export-async',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const exportBatch = async (
    params?: ExportCustomerBatchParams,
    options?: RequestOptions,
  ): Promise<CustomerMessageResponse> => {
    const body = serializeExportCustomerBatchBody(params);
    return http.request<CustomerMessageResponse>({
      method: 'POST',
      host: 'api',
      path: '/v2/customers/export-batch-async',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  return Object.freeze<CustomersResource>({
    create,
    list,
    get,
    update,
    delete: deleteCustomer,
    listPaymentLinks,
    listAuditLogs,
    export: exportCustomers,
    exportBatch,
  });
}
