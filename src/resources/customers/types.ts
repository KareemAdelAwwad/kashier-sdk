import type { RequestOptions } from '../../core/types';

/**
 * Supported preferred communication channels for Kashier customer profiles.
 */
export const CUSTOMER_COMMUNICATION_CHANNELS = Object.freeze(['sms', 'email'] as const);

/**
 * Preferred communication channel for a Kashier customer profile.
 */
export type CustomerCommunicationChannel = (typeof CUSTOMER_COMMUNICATION_CHANNELS)[number];

/**
 * Sort direction accepted by Kashier customer list and export endpoints (`1` ascending, `-1` descending).
 */
export type CustomerSortType = 1 | -1;

/**
 * Merchant-defined key/value custom field stored on a Kashier customer profile.
 */
export interface CustomerCustomField {
  readonly name: string;
  readonly value: string;
}

/**
 * Stored Kashier customer profile (`C-...`).
 */
export interface CustomerProfile {
  readonly _id: string;
  readonly id?: string | undefined;
  readonly customerId: string;
  readonly merchantId?: string | undefined;
  readonly name: string;
  readonly phoneNumber?: string | undefined;
  readonly emailAddress?: string | undefined;
  readonly countryCode?: string | undefined;
  readonly preferredCommunicationChannel?: CustomerCommunicationChannel | (string & {}) | undefined;
  readonly customFields?: readonly CustomerCustomField[] | undefined;
  readonly labels?: readonly string[] | undefined;
  readonly createdByUserId?: string | undefined;
  readonly createdAt?: string | undefined;
  readonly updatedAt?: string | undefined;
}

/**
 * Dashboard actor recorded on a customer audit timeline entry.
 */
export interface CustomerTimelineActor {
  readonly userId?: string | undefined;
  readonly email?: string | undefined;
  readonly fullName?: string | undefined;
}

/**
 * Single audit timeline entry returned on customer detail and audit-log endpoints.
 */
export interface CustomerTimelineEntry {
  readonly _id?: string | undefined;
  readonly customerId?: string | undefined;
  readonly operation?: string | undefined;
  readonly actionBy?: CustomerTimelineActor | undefined;
  readonly updatedFields?: readonly Record<string, unknown>[] | undefined;
  readonly createdAt?: string | undefined;
  readonly updatedAt?: string | undefined;
}

/**
 * Customer profile with audit history timeline returned by `GET /v2/customers/{id}`.
 */
export interface CustomerDetails extends CustomerProfile {
  readonly timeLine?: readonly CustomerTimelineEntry[] | undefined;
}

/**
 * Paginated customer listing payload returned by `GET /v2/customers`.
 */
export interface CustomerListPage {
  readonly customers: readonly CustomerProfile[];
  readonly totalCustomers?: number | undefined;
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly totalPages?: number | undefined;
  readonly pagingCounter?: number | undefined;
  readonly hasPrevPage?: boolean | undefined;
  readonly hasNextPage?: boolean | undefined;
  readonly prevPage?: number | null | undefined;
  readonly nextPage?: number | null | undefined;
}

/**
 * Self-contained summary of a payment link returned by `GET /v2/customers/{id}/payment-links`.
 */
export interface CustomerPaymentLinkRecord {
  readonly _id?: string | undefined;
  readonly paymentLinkId?: string | undefined;
  readonly merchantId?: string | undefined;
  readonly totalAmount?: number | undefined;
  readonly currency?: string | undefined;
  readonly description?: string | undefined;
  readonly paymentType?: string | undefined;
  readonly state?: string | undefined;
  readonly paymentStatus?: string | undefined;
  readonly dueDate?: string | undefined;
  readonly urlIdentifier?: string | undefined;
  readonly isManualCapture?: boolean | undefined;
  readonly isDeleted?: boolean | undefined;
  readonly createdAt?: string | undefined;
  readonly updatedAt?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Paginated customer payment-links payload returned by `GET /v2/customers/{id}/payment-links`.
 */
export interface CustomerPaymentLinksPage {
  readonly paymentLinks?: readonly CustomerPaymentLinkRecord[] | undefined;
  readonly data?: readonly CustomerPaymentLinkRecord[] | undefined;
  readonly total?: number | undefined;
  readonly totalDocs?: number | undefined;
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly totalPages?: number | undefined;
  readonly hasPrevPage?: boolean | undefined;
  readonly hasNextPage?: boolean | undefined;
  readonly prevPage?: number | null | undefined;
  readonly nextPage?: number | null | undefined;
  readonly [key: string]: unknown;
}

/**
 * Parameters for `client.customers.create()` (`POST /v2/customers`).
 */
export interface CreateCustomerParams {
  readonly name: string;
  readonly phoneNumber?: string | undefined;
  readonly emailAddress?: string | undefined;
  readonly countryCode?: string | undefined;
  readonly customFields?: readonly CustomerCustomField[] | undefined;
  readonly preferredCommunicationChannel?: CustomerCommunicationChannel | undefined;
  readonly labels?: readonly string[] | undefined;
}

/**
 * Parameters for `client.customers.update()` (`PUT /v2/customers/{id}`).
 * Note: Kashier replaces the existing `customFields` array rather than merging into it.
 */
export interface UpdateCustomerParams extends CreateCustomerParams {}

/**
 * Query parameters for `client.customers.list()` (`GET /v2/customers`).
 */
export interface ListCustomersParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly search?: string | undefined;
  readonly sortBy?: string | undefined;
  readonly sortType?: CustomerSortType | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
}

/**
 * Query parameters for `client.customers.listPaymentLinks()` (`GET /v2/customers/{id}/payment-links`).
 */
export interface CustomerPaymentLinksParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

/**
 * Query parameters for `client.customers.listAuditLogs()` (`GET /v2/customers/audit-logs/{id}`).
 */
export interface CustomerAuditLogsParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
}

/**
 * Query parameters for `client.customers.export()` (`GET /v2/customers/export-async`).
 */
export interface ExportCustomersParams {
  readonly search?: string | undefined;
  readonly sortBy?: string | undefined;
  readonly sortType?: CustomerSortType | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
}

/**
 * Request body parameters for `client.customers.exportBatch()` (`POST /v2/customers/export-batch-async`).
 */
export interface ExportCustomerBatchParams {
  readonly customerIds?: readonly string[] | undefined;
  readonly startDate?: string | Date | undefined;
  readonly endDate?: string | Date | undefined;
  readonly search?: string | undefined;
}

/**
 * Response envelope returned by `client.customers.create()` and `client.customers.update()`.
 */
export interface CustomerResponse {
  readonly body: CustomerProfile;
  readonly message?: string | undefined;
}

/**
 * Response envelope returned by `client.customers.list()`.
 */
export interface CustomerListResponse {
  readonly body: CustomerListPage;
  readonly message?: string | undefined;
}

/**
 * Response envelope returned by `client.customers.get()`.
 */
export interface CustomerDetailResponse {
  readonly body: CustomerDetails;
  readonly message?: string | undefined;
}

/**
 * Acknowledgement response envelope returned by `delete`, `export`, and `exportBatch`.
 */
export interface CustomerMessageResponse {
  readonly message?: string | undefined;
}

/**
 * Response envelope returned by `client.customers.listPaymentLinks()`.
 * Live `GET /v2/customers/{id}/payment-links` returns top-level `{ message, data, pagination, statistics }` (`OQ-E06-3`);
 * optional `body` is preserved for OpenAPI backward compatibility.
 */
export interface CustomerPaymentLinksResponse {
  readonly message?: string | undefined;
  readonly data?: readonly CustomerPaymentLinkRecord[] | undefined;
  readonly pagination?:
    | {
        readonly page?: number | undefined;
        readonly limit?: number | undefined;
        readonly total?: number | undefined;
        readonly totalPages?: number | undefined;
      }
    | undefined;
  readonly statistics?: Readonly<Record<string, unknown>> | undefined;
  readonly body?: CustomerPaymentLinksPage | undefined;
}

/**
 * Response envelope returned by `client.customers.listAuditLogs()`.
 * Live `GET /v2/customers/audit-logs/{id}` returns `{ status, data: { success, pagination, logs } }` (`OQ-E06-3`);
 * optional `body` is preserved for OpenAPI backward compatibility.
 */
export interface CustomerAuditLogsResponse {
  readonly status?: number | undefined;
  readonly data?:
    | {
        readonly success?: boolean | undefined;
        readonly pagination?:
          | {
              readonly page?: number | undefined;
              readonly limit?: number | undefined;
              readonly total?: number | undefined;
              readonly pages?: number | undefined;
            }
          | undefined;
        readonly logs?: readonly CustomerTimelineEntry[] | undefined;
      }
    | undefined;
  readonly body?: readonly CustomerTimelineEntry[] | undefined;
  readonly message?: string | undefined;
}

/**
 * Public `client.customers` resource interface for managing reusable Kashier customer profiles.
 */
export interface CustomersResource {
  create(params: CreateCustomerParams, options?: RequestOptions): Promise<CustomerResponse>;
  list(params?: ListCustomersParams, options?: RequestOptions): Promise<CustomerListResponse>;
  /**
   * Retrieves a customer profile by MongoDB `_id`.
   * Note (`OQ-E06-3`): Kashier rejects `customerId` (`C-...`) on `/v2/customers/{id}` with HTTP 400.
   */
  get(id: string, options?: RequestOptions): Promise<CustomerDetailResponse>;
  /**
   * Replaces customer fields by MongoDB `_id` (passing `C-...` fails with HTTP 400; `OQ-E06-3`).
   * Note: providing `customFields` replaces the stored array on Kashier.
   */
  update(
    id: string,
    params: UpdateCustomerParams,
    options?: RequestOptions,
  ): Promise<CustomerResponse>;
  /**
   * Deletes a customer profile by MongoDB `_id` (passing `C-...` fails with HTTP 400; `OQ-E06-3`).
   */
  delete(id: string, options?: RequestOptions): Promise<CustomerMessageResponse>;
  /**
   * Lists payment links for a customer by MongoDB `_id` (passing `C-...` fails with HTTP 400; `OQ-E06-3`).
   */
  listPaymentLinks(
    id: string,
    params?: CustomerPaymentLinksParams,
    options?: RequestOptions,
  ): Promise<CustomerPaymentLinksResponse>;
  /**
   * Lists audit logs for a customer by MongoDB `_id` (passing `C-...` fails with HTTP 400; `OQ-E06-3`).
   */
  listAuditLogs(
    id: string,
    params?: CustomerAuditLogsParams,
    options?: RequestOptions,
  ): Promise<CustomerAuditLogsResponse>;
  export(
    params?: ExportCustomersParams,
    options?: RequestOptions,
  ): Promise<CustomerMessageResponse>;
  exportBatch(
    params?: ExportCustomerBatchParams,
    options?: RequestOptions,
  ): Promise<CustomerMessageResponse>;
}
