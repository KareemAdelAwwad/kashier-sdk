import { isPlainRecord, KashierConfigError } from '../../core/errors';
import {
  requirePathSegment,
  requirePositiveInteger,
  requireSortType,
  requireTrimmedString,
  serializeIsoDate,
  validateDateRange,
} from '../../core/validation';
import {
  type CreateCustomerParams,
  CUSTOMER_COMMUNICATION_CHANNELS,
  type CustomerAuditLogsParams,
  type CustomerCommunicationChannel,
  type CustomerCustomField,
  type CustomerPaymentLinksParams,
  type ExportCustomerBatchParams,
  type ExportCustomersParams,
  type ListCustomersParams,
  type UpdateCustomerParams,
} from './types';

const VALID_COMMUNICATION_CHANNELS: ReadonlySet<string> = new Set<CustomerCommunicationChannel>(
  CUSTOMER_COMMUNICATION_CHANNELS,
);

export function requireCustomerId(value: unknown, fieldName = 'id'): string {
  return requirePathSegment(value, fieldName);
}

function serializeCustomFields(value: unknown): CustomerCustomField[] {
  if (!Array.isArray(value)) {
    throw new KashierConfigError(
      'Invalid customFields: must be an array of { name, value } objects.',
    );
  }
  const normalized: CustomerCustomField[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (!isPlainRecord(entry)) {
      throw new KashierConfigError(
        `Invalid customFields[${i}]: must be a plain object with name and value strings.`,
      );
    }
    const name = requireTrimmedString(entry.name, `customFields[${i}].name`);
    if (typeof entry.value !== 'string') {
      throw new KashierConfigError(`Invalid customFields[${i}].value: must be a string.`);
    }
    normalized.push({ name, value: entry.value });
  }
  return normalized;
}

function serializeLabels(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new KashierConfigError('Invalid labels: must be an array of non-empty strings.');
  }
  const normalized: string[] = [];
  for (let i = 0; i < value.length; i++) {
    normalized.push(requireTrimmedString(value[i], `labels[${i}]`));
  }
  return normalized;
}

function requireCommunicationChannel(value: unknown): CustomerCommunicationChannel {
  if (typeof value !== 'string' || !VALID_COMMUNICATION_CHANNELS.has(value)) {
    throw new KashierConfigError(
      "Invalid preferredCommunicationChannel: must be 'sms' or 'email'.",
    );
  }
  return value as CustomerCommunicationChannel;
}

export function serializeCustomerWriteBody(
  params: CreateCustomerParams | UpdateCustomerParams,
  label: 'create' | 'update',
): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError(`Invalid ${label} customer params: expected a plain object.`);
  }

  const body: Record<string, unknown> = {
    name: requireTrimmedString(params.name, 'name'),
  };

  if (params.phoneNumber !== undefined) {
    body.phoneNumber = requireTrimmedString(params.phoneNumber, 'phoneNumber');
  }
  if (params.emailAddress !== undefined) {
    body.emailAddress = requireTrimmedString(params.emailAddress, 'emailAddress');
  }
  if (params.countryCode !== undefined) {
    body.countryCode = requireTrimmedString(params.countryCode, 'countryCode');
  }
  if (params.preferredCommunicationChannel !== undefined) {
    body.preferredCommunicationChannel = requireCommunicationChannel(
      params.preferredCommunicationChannel,
    );
  }
  if (params.customFields !== undefined) {
    body.customFields = serializeCustomFields(params.customFields);
  }
  if (params.labels !== undefined) {
    body.labels = serializeLabels(params.labels);
  }

  return body;
}

export function serializeListCustomersQuery(
  params?: ListCustomersParams,
): Record<string, string | number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list customers params: expected a plain object.');
  }

  const query: Record<string, string | number> = {};

  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }
  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }
  if (params.sortBy !== undefined) {
    query.sortBy = requireTrimmedString(params.sortBy, 'sortBy');
  }
  if (params.sortType !== undefined) {
    query.sortType = requireSortType(params.sortType, 'sortType');
  }

  const startDate =
    params.startDate !== undefined ? serializeIsoDate(params.startDate, 'startDate') : undefined;
  const endDate =
    params.endDate !== undefined ? serializeIsoDate(params.endDate, 'endDate') : undefined;

  validateDateRange(startDate, endDate);

  if (startDate !== undefined) {
    query.startDate = startDate;
  }
  if (endDate !== undefined) {
    query.endDate = endDate;
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

export function serializeCustomerPaginationQuery(
  params: CustomerPaymentLinksParams | CustomerAuditLogsParams | undefined,
  label: string,
): Record<string, number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError(`Invalid ${label} params: expected a plain object.`);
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

export function serializeExportCustomersQuery(
  params?: ExportCustomersParams,
): Record<string, string | number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid export customers params: expected a plain object.');
  }

  const query: Record<string, string | number> = {};

  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }
  if (params.sortBy !== undefined) {
    query.sortBy = requireTrimmedString(params.sortBy, 'sortBy');
  }
  if (params.sortType !== undefined) {
    query.sortType = requireSortType(params.sortType, 'sortType');
  }

  const startDate =
    params.startDate !== undefined ? serializeIsoDate(params.startDate, 'startDate') : undefined;
  const endDate =
    params.endDate !== undefined ? serializeIsoDate(params.endDate, 'endDate') : undefined;

  validateDateRange(startDate, endDate);

  if (startDate !== undefined) {
    query.startDate = startDate;
  }
  if (endDate !== undefined) {
    query.endDate = endDate;
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

export function serializeExportCustomerBatchBody(
  params?: ExportCustomerBatchParams,
): Record<string, unknown> {
  if (params === undefined) {
    return {};
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid export customer batch params: expected a plain object.');
  }

  const body: Record<string, unknown> = {};

  if (params.customerIds !== undefined) {
    if (!Array.isArray(params.customerIds)) {
      throw new KashierConfigError('Invalid customerIds: must be an array of non-empty strings.');
    }
    const normalizedIds: string[] = [];
    for (let i = 0; i < params.customerIds.length; i++) {
      normalizedIds.push(requireTrimmedString(params.customerIds[i], `customerIds[${i}]`));
    }
    body.customerIds = normalizedIds;
  }

  const startDate =
    params.startDate !== undefined ? serializeIsoDate(params.startDate, 'startDate') : undefined;
  const endDate =
    params.endDate !== undefined ? serializeIsoDate(params.endDate, 'endDate') : undefined;

  validateDateRange(startDate, endDate);

  if (startDate !== undefined) {
    body.startDate = startDate;
  }
  if (endDate !== undefined) {
    body.endDate = endDate;
  }
  if (params.search !== undefined) {
    body.search = requireTrimmedString(params.search, 'search');
  }

  return body;
}
