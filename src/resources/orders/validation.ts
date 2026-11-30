import { isPlainRecord, KashierConfigError } from '../../core/errors';
import type {
  CaptureOrderParams,
  ExportTransactionsParams,
  ListTransactionsParams,
  RefundOrderParams,
  ReverseOrderParams,
  SearchOrdersParams,
  VoidOrderParams,
} from './types';

const ISO_8601_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

const HAS_TIMEZONE_PATTERN = /(?:[Zz]|[+-]\d{2}:?\d{2})$/;

const MAX_SEARCH_LENGTH = 100;

export function requireTrimmedString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

export function requirePathId(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (trimmed === '.' || trimmed === '..') {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path traversal segments "." and ".." are not allowed.`,
    );
  }
  return trimmed;
}

function requirePositiveFiniteAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new KashierConfigError('Invalid amount: must be a finite number > 0.');
  }
  return value;
}

function requirePositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a positive integer >= 1.`);
  }
  return value;
}

function serializeIsoDate(value: unknown, fieldName: string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new KashierConfigError(`Invalid ${fieldName}: Date instance is invalid.`);
    }
    return value.toISOString();
  }

  const trimmed = requireTrimmedString(value, fieldName);
  const match = ISO_8601_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a valid ISO 8601 date string or Date.`,
    );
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
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid ISO 8601 calendar date.`);
  }

  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      throw new KashierConfigError(`Invalid ${fieldName}: time component is out of range.`);
    }
  }

  if (match[9] !== undefined && match[10] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new KashierConfigError(`Invalid ${fieldName}: timezone offset is out of range.`);
    }
  }

  if (Number.isNaN(Date.parse(trimmed))) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a valid ISO 8601 date string or Date.`,
    );
  }

  return trimmed;
}

function parseIsoForRangeComparison(iso: string): number {
  const hasTime = iso.includes('T') || iso.includes('t');
  const normalized = hasTime && !HAS_TIMEZONE_PATTERN.test(iso) ? `${iso}Z` : iso;
  return Date.parse(normalized);
}

function validateDateRange(startDate: string | undefined, endDate: string | undefined): void {
  if (startDate === undefined || endDate === undefined) {
    return;
  }
  const startMs = parseIsoForRangeComparison(startDate);
  const endMs = parseIsoForRangeComparison(endDate);
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs > endMs) {
    throw new KashierConfigError('Invalid date range: startDate must not be after endDate.');
  }
}

function serializeAmountFilter(
  value: unknown,
  fieldName: string,
): { readonly raw: string; readonly numeric: number } {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new KashierConfigError(`Invalid ${fieldName}: must be a finite number >= 0.`);
    }
    return { raw: String(value), numeric: value };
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
    if (params.sortType !== 1 && params.sortType !== -1) {
      throw new KashierConfigError('Invalid sortType: must be 1 or -1.');
    }
    query.sortType = params.sortType;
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
    transaction.amount = requirePositiveFiniteAmount(params.amount);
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
    transaction.amount = requirePositiveFiniteAmount(params.amount);
  }

  const body: Record<string, unknown> = { apiOperation: 'CAPTURE', transaction };
  if (params?.autoVoid !== undefined) {
    if (typeof params.autoVoid !== 'boolean') {
      throw new KashierConfigError('Invalid autoVoid: must be a boolean.');
    }
    body.autoVoid = params.autoVoid;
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
