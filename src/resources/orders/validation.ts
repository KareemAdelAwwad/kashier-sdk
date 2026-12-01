import { isPlainRecord, KashierConfigError } from '../../core/errors';
import {
  requireBoolean,
  requireNonNegativeFiniteNumber,
  requirePathSegment,
  requirePositiveFiniteNumber,
  requirePositiveInteger,
  requireSortType,
  requireTrimmedString,
  serializeIsoDate,
  validateDateRange,
} from '../../core/validation';
import type {
  CaptureOrderParams,
  ExportTransactionsParams,
  ListTransactionsParams,
  RefundOrderParams,
  ReverseOrderParams,
  SearchOrdersParams,
  VoidOrderParams,
} from './types';

export { requireTrimmedString };

const MAX_SEARCH_LENGTH = 100;

export function requirePathId(value: unknown, fieldName: string): string {
  return requirePathSegment(value, fieldName, { allowSlashes: true });
}

function serializeAmountFilter(
  value: unknown,
  fieldName: string,
): { readonly raw: string; readonly numeric: number } {
  if (typeof value === 'number') {
    const numeric = requireNonNegativeFiniteNumber(value, fieldName);
    return { raw: String(numeric), numeric };
  }
  if (typeof value === 'string') {
    const trimmed = requireTrimmedString(value, fieldName);
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a non-negative finite numeric string.`,
      );
    }
    return { raw: trimmed, numeric: parsed };
  }
  throw new KashierConfigError(
    `Invalid ${fieldName}: must be a non-empty numeric string or finite number >= 0.`,
  );
}

export function serializeSearchOrdersQuery(
  params: SearchOrdersParams,
): Record<string, string | number> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid search orders params: expected a plain object.');
  }

  const search = requireTrimmedString(params.search, 'search');
  if (search.length > MAX_SEARCH_LENGTH) {
    throw new KashierConfigError(
      `Invalid search: must be at most ${MAX_SEARCH_LENGTH} characters after trimming.`,
    );
  }

  const query: Record<string, string | number> = { search };

  if (params.status !== undefined) {
    query.status = requireTrimmedString(params.status, 'status');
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
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }

  return query;
}

export function serializeListTransactionsQuery(
  params?: ListTransactionsParams,
): Record<string, string | number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list transactions params: expected a plain object.');
  }

  const query: Record<string, string | number> = {};

  if (params.currency !== undefined) {
    query.currency = requireTrimmedString(params.currency, 'currency');
  }
  if (params.sortBy !== undefined) {
    query.sortBy = requireTrimmedString(params.sortBy, 'sortBy');
  }
  if (params.sortType !== undefined) {
    query.sortType = requireSortType(params.sortType, 'sortType');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.status !== undefined) {
    query.status = requireTrimmedString(params.status, 'status');
  }
  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }

  const amountFrom =
    params.amountFrom !== undefined
      ? serializeAmountFilter(params.amountFrom, 'amountFrom')
      : undefined;
  const amountTo =
    params.amountTo !== undefined ? serializeAmountFilter(params.amountTo, 'amountTo') : undefined;

  if (amountFrom !== undefined && amountTo !== undefined && amountFrom.numeric > amountTo.numeric) {
    throw new KashierConfigError('Invalid amount range: amountFrom must not exceed amountTo.');
  }

  if (amountFrom !== undefined) {
    query.amountFrom = amountFrom.raw;
  }
  if (amountTo !== undefined) {
    query.amountTo = amountTo.raw;
  }
  if (params.channel !== undefined) {
    query.channel = requireTrimmedString(params.channel, 'channel');
  }
  if (params.type !== undefined) {
    query.type = requireTrimmedString(params.type, 'type');
  }
  if (params.method !== undefined) {
    query.method = requireTrimmedString(params.method, 'method');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

export function serializeExportTransactionsQuery(
  params?: ExportTransactionsParams,
): Record<string, string> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid export transactions params: expected a plain object.');
  }

  const query: Record<string, string> = {};

  if (params.status !== undefined) {
    query.status = requireTrimmedString(params.status, 'status');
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

export function serializeFepTransactionBody(
  apiOperation: 'REFUND' | 'VOID',
  params?: RefundOrderParams | VoidOrderParams,
): Record<string, unknown> {
  if (params !== undefined && !isPlainRecord(params)) {
    throw new KashierConfigError(
      `Invalid ${apiOperation.toLowerCase()} order params: expected a plain object.`,
    );
  }

  const transaction: Record<string, unknown> = {};
  if (params?.amount !== undefined) {
    transaction.amount = requirePositiveFiniteNumber(params.amount, 'amount');
  }
  if (params?.targetTransactionId !== undefined) {
    transaction.targetTransactionId = requireTrimmedString(
      params.targetTransactionId,
      'targetTransactionId',
    );
  }

  const body: Record<string, unknown> = { apiOperation };
  if (params?.reason !== undefined) {
    body.reason = requireTrimmedString(params.reason, 'reason');
  }
  body.transaction = transaction;
  return body;
}

export function serializeCaptureBody(params?: CaptureOrderParams): Record<string, unknown> {
  if (params !== undefined && !isPlainRecord(params)) {
    throw new KashierConfigError('Invalid capture order params: expected a plain object.');
  }

  const transaction: Record<string, unknown> = {};
  if (params?.amount !== undefined) {
    transaction.amount = requirePositiveFiniteNumber(params.amount, 'amount');
  }

  const body: Record<string, unknown> = { apiOperation: 'CAPTURE', transaction };
  if (params?.autoVoid !== undefined) {
    body.autoVoid = requireBoolean(params.autoVoid, 'autoVoid');
  }
  return body;
}

export function serializeReverseBody(params?: ReverseOrderParams): Record<string, unknown> {
  if (params !== undefined && !isPlainRecord(params)) {
    throw new KashierConfigError('Invalid reverse order params: expected a plain object.');
  }

  const body: Record<string, unknown> = { apiOperation: 'REVERSAL' };
  if (params?.reason !== undefined) {
    body.reason = requireTrimmedString(params.reason, 'reason');
  }
  return body;
}
