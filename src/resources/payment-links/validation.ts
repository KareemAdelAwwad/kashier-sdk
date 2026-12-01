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
import {
  type CreatePaymentLinkParams,
  type ExportPaymentLinksParams,
  type ListPaymentLinksParams,
  PAYMENT_LINK_SHARE_OPERATIONS,
  type PaymentLinkCustomer,
  type PaymentLinkEventsParams,
  type PaymentLinkExtraFee,
  type PaymentLinkInvoiceItem,
  type PaymentLinkShareOperation,
  type PaymentLinkStatisticsParams,
  type ResharePaymentLinksParams,
  type SharePaymentLinkParams,
  type UpdatePaymentLinkParams,
} from './types';

const VALID_SHARE_OPERATIONS: ReadonlySet<string> = new Set<PaymentLinkShareOperation>(
  PAYMENT_LINK_SHARE_OPERATIONS,
);

const NON_NEGATIVE_DECIMAL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export function requirePaymentLinkId(value: unknown, fieldName = 'paymentLinkId'): string {
  return requirePathSegment(value, fieldName);
}

function serializeCustomer(value: unknown, requireContact: boolean): PaymentLinkCustomer {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError('Invalid customer: expected a plain object.');
  }

  const normalized: {
    name?: string;
    id?: string;
    emailAddress?: string;
    phoneNumber?: string;
  } = {};

  if (value.name !== undefined) {
    normalized.name = requireTrimmedString(value.name, 'customer.name');
  }
  if (value.id !== undefined) {
    normalized.id = requireTrimmedString(value.id, 'customer.id');
  }
  if (value.emailAddress !== undefined) {
    normalized.emailAddress = requireTrimmedString(value.emailAddress, 'customer.emailAddress');
  }
  if (value.phoneNumber !== undefined) {
    normalized.phoneNumber = requireTrimmedString(value.phoneNumber, 'customer.phoneNumber');
  }

  if (
    requireContact &&
    normalized.emailAddress === undefined &&
    normalized.phoneNumber === undefined
  ) {
    throw new KashierConfigError(
      'Invalid customer: createAndShare requires at least one of customer.emailAddress or customer.phoneNumber.',
    );
  }

  return normalized;
}

function serializeInvoiceItems(value: unknown, fieldName: string): PaymentLinkInvoiceItem[] {
  if (!Array.isArray(value)) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be an array of invoice item objects.`);
  }

  const normalized: PaymentLinkInvoiceItem[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (!isPlainRecord(entry)) {
      throw new KashierConfigError(`Invalid ${fieldName}[${i}]: must be a plain object.`);
    }
    const description = requireTrimmedString(entry.description, `${fieldName}[${i}].description`);
    const unitPrice = requireNonNegativeFiniteNumber(
      entry.unitPrice,
      `${fieldName}[${i}].unitPrice`,
    );
    const quantity = requireNonNegativeFiniteNumber(entry.quantity, `${fieldName}[${i}].quantity`);
    const subTotal = requireNonNegativeFiniteNumber(entry.subTotal, `${fieldName}[${i}].subTotal`);
    normalized.push({ description, unitPrice, quantity, subTotal });
  }
  return normalized;
}

function serializeExtraFees(value: unknown): PaymentLinkExtraFee[] {
  if (!Array.isArray(value)) {
    throw new KashierConfigError('Invalid extraFees: must be an array of fee objects.');
  }

  const normalized: PaymentLinkExtraFee[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (!isPlainRecord(entry)) {
      throw new KashierConfigError(`Invalid extraFees[${i}]: must be a plain object.`);
    }
    const fee: { name: string; flatFee?: number; rate?: number } = {
      name: requireTrimmedString(entry.name, `extraFees[${i}].name`),
    };
    if (entry.flatFee !== undefined) {
      fee.flatFee = requireNonNegativeFiniteNumber(entry.flatFee, `extraFees[${i}].flatFee`);
    }
    if (entry.rate !== undefined) {
      fee.rate = requireNonNegativeFiniteNumber(entry.rate, `extraFees[${i}].rate`);
    }
    normalized.push(fee);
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

function serializeAmountRangeBound(
  value: unknown,
  fieldName: string,
): { readonly raw: string; readonly numeric: number } {
  if (typeof value === 'number') {
    const num = requireNonNegativeFiniteNumber(value, fieldName);
    const raw = String(num);
    if (!NON_NEGATIVE_DECIMAL_PATTERN.test(raw)) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a non-negative finite number or numeric string without scientific notation.`,
      );
    }
    return { raw, numeric: num };
  }
  if (typeof value === 'string') {
    const trimmed = requireTrimmedString(value, fieldName);
    if (!NON_NEGATIVE_DECIMAL_PATTERN.test(trimmed)) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a non-negative finite number or numeric string.`,
      );
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a non-negative finite number or numeric string.`,
      );
    }
    return { raw: trimmed, numeric: num };
  }
  throw new KashierConfigError(
    `Invalid ${fieldName}: must be a non-negative finite number or numeric string.`,
  );
}

function applyOptionalItemizedFields(
  target: Record<string, unknown>,
  params: {
    readonly isSuspendedPayment?: unknown;
    readonly dueDate?: unknown;
    readonly referenceId?: unknown;
    readonly extraFees?: unknown;
    readonly invoiceItems?: unknown;
    readonly items?: unknown;
    readonly labels?: unknown;
  },
): void {
  if (params.invoiceItems !== undefined && params.items !== undefined) {
    throw new KashierConfigError(
      'Invalid payment link params: provide either invoiceItems or items, not both.',
    );
  }

  if (params.isSuspendedPayment !== undefined) {
    target.isSuspendedPayment = requireBoolean(params.isSuspendedPayment, 'isSuspendedPayment');
  }
  if (params.dueDate !== undefined) {
    target.dueDate = serializeIsoDate(params.dueDate, 'dueDate');
  }
  if (params.referenceId !== undefined) {
    target.referenceId = requireTrimmedString(params.referenceId, 'referenceId');
  }
  if (params.extraFees !== undefined) {
    target.extraFees = serializeExtraFees(params.extraFees);
  }
  if (params.invoiceItems !== undefined) {
    target.items = serializeInvoiceItems(params.invoiceItems, 'invoiceItems');
  } else if (params.items !== undefined) {
    target.items = serializeInvoiceItems(params.items, 'items');
  }
  if (params.labels !== undefined) {
    target.labels = serializeLabels(params.labels);
  }
}

export function serializeCreatePaymentLinkBody(
  params: CreatePaymentLinkParams,
  mode: 'create' | 'createAndShare',
): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError(`Invalid ${mode} payment link params: expected a plain object.`);
  }

  if (typeof params.description !== 'string') {
    throw new KashierConfigError('Invalid description: must be a string.');
  }

  const body: Record<string, unknown> = {
    totalAmount: requirePositiveFiniteNumber(params.totalAmount, 'totalAmount'),
    currency: requireTrimmedString(params.currency, 'currency'),
    customer: serializeCustomer(params.customer, mode === 'createAndShare'),
    description: params.description,
    paymentType: requireTrimmedString(params.paymentType, 'paymentType'),
    state: requireTrimmedString(params.state, 'state'),
    isManualCapture: requireBoolean(params.isManualCapture, 'isManualCapture'),
  };

  applyOptionalItemizedFields(body, params);
  return body;
}

export function serializeUpdatePaymentLinkBody(params: UpdatePaymentLinkParams): {
  readonly paymentLink: Record<string, unknown>;
} {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid update payment link params: expected a plain object.');
  }

  const paymentLink: Record<string, unknown> = {};

  if (params.totalAmount !== undefined) {
    paymentLink.totalAmount = requirePositiveFiniteNumber(params.totalAmount, 'totalAmount');
  }
  if (params.currency !== undefined) {
    paymentLink.currency = requireTrimmedString(params.currency, 'currency');
  }
  if (params.customer !== undefined) {
    paymentLink.customer = serializeCustomer(params.customer, false);
  }
  if (params.description !== undefined) {
    if (typeof params.description !== 'string') {
      throw new KashierConfigError('Invalid description: must be a string.');
    }
    paymentLink.description = params.description;
  }
  if (params.paymentType !== undefined) {
    paymentLink.paymentType = requireTrimmedString(params.paymentType, 'paymentType');
  }
  if (params.state !== undefined) {
    paymentLink.state = requireTrimmedString(params.state, 'state');
  }
  if (params.isManualCapture !== undefined) {
    paymentLink.isManualCapture = requireBoolean(params.isManualCapture, 'isManualCapture');
  }

  applyOptionalItemizedFields(paymentLink, params);

  if (Object.keys(paymentLink).length === 0) {
    throw new KashierConfigError(
      'Invalid update payment link params: at least one editable field must be provided.',
    );
  }

  return { paymentLink };
}

function applyDateRangeQuery(
  query: Record<string, string | number>,
  startValue: unknown,
  endValue: unknown,
  startField: string,
  endField: string,
): void {
  const start = startValue !== undefined ? serializeIsoDate(startValue, startField) : undefined;
  const end = endValue !== undefined ? serializeIsoDate(endValue, endField) : undefined;
  validateDateRange(start, end, startField, endField);
  if (start !== undefined) {
    query[startField] = start;
  }
  if (end !== undefined) {
    query[endField] = end;
  }
}

function applyAmountRangeQuery(
  query: Record<string, string | number>,
  startValue: unknown,
  endValue: unknown,
): void {
  const startAmount =
    startValue !== undefined
      ? serializeAmountRangeBound(startValue, 'startAmountRange')
      : undefined;
  const endAmount =
    endValue !== undefined ? serializeAmountRangeBound(endValue, 'endAmountRange') : undefined;
  if (
    startAmount !== undefined &&
    endAmount !== undefined &&
    startAmount.numeric > endAmount.numeric
  ) {
    throw new KashierConfigError(
      'Invalid amount range: startAmountRange must not be greater than endAmountRange.',
    );
  }
  if (startAmount !== undefined) {
    query.startAmountRange = startAmount.raw;
  }
  if (endAmount !== undefined) {
    query.endAmountRange = endAmount.raw;
  }
}

export function serializeListPaymentLinksQuery(
  params?: ListPaymentLinksParams,
): Record<string, string | number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list payment links params: expected a plain object.');
  }

  const query: Record<string, string | number> = {};

  if (params.currency !== undefined) {
    query.currency = requireTrimmedString(params.currency, 'currency');
  }
  if (params.state !== undefined) {
    query.state = requireTrimmedString(params.state, 'state');
  }
  if (params.paymentStatus !== undefined) {
    query.paymentStatus = requireTrimmedString(params.paymentStatus, 'paymentStatus');
  }
  if (params.paymentType !== undefined) {
    query.paymentType = requireTrimmedString(params.paymentType, 'paymentType');
  }

  applyDateRangeQuery(query, params.startDueDate, params.endDueDate, 'startDueDate', 'endDueDate');
  applyDateRangeQuery(query, params.startDate, params.endDate, 'startDate', 'endDate');
  applyAmountRangeQuery(query, params.startAmountRange, params.endAmountRange);

  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

export function serializeSharePaymentLinkBody(
  params: SharePaymentLinkParams,
): Record<string, string> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid share payment link params: expected a plain object.');
  }
  if (typeof params.operation !== 'string' || !VALID_SHARE_OPERATIONS.has(params.operation)) {
    throw new KashierConfigError("Invalid operation: must be 'email' or 'sms'.");
  }
  return {
    operation: params.operation,
    urlIdentifier: requireTrimmedString(params.urlIdentifier, 'urlIdentifier'),
    key: requireTrimmedString(params.key, 'key'),
  };
}

export function serializeResharePaymentLinksBody(params: ResharePaymentLinksParams): {
  readonly paymentLinkIds: string[];
} {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid reshare payment links params: expected a plain object.');
  }
  if (!Array.isArray(params.paymentLinkIds) || params.paymentLinkIds.length === 0) {
    throw new KashierConfigError(
      'Invalid paymentLinkIds: must be a non-empty array of non-empty strings.',
    );
  }
  const normalizedIds: string[] = [];
  for (let i = 0; i < params.paymentLinkIds.length; i++) {
    normalizedIds.push(requireTrimmedString(params.paymentLinkIds[i], `paymentLinkIds[${i}]`));
  }
  return { paymentLinkIds: normalizedIds };
}

export function serializePaymentLinkStatisticsQuery(
  params?: PaymentLinkStatisticsParams,
): Record<string, string> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError(
      'Invalid payment link statistics params: expected a plain object.',
    );
  }

  const query: Record<string, string> = {};

  if (params.currency !== undefined) {
    query.currency = requireTrimmedString(params.currency, 'currency');
  }

  applyDateRangeQuery(query, params.startDate, params.endDate, 'startDate', 'endDate');

  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

export function serializePaymentLinkEventsQuery(
  params?: PaymentLinkEventsParams,
): Record<string, number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid payment link events params: expected a plain object.');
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

export function serializeExportPaymentLinksQuery(
  params?: ExportPaymentLinksParams,
): Record<string, string | number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid export payment links params: expected a plain object.');
  }

  const query: Record<string, string | number> = {};

  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.sortBy !== undefined) {
    query.sortBy = requireTrimmedString(params.sortBy, 'sortBy');
  }
  if (params.sortType !== undefined) {
    query.sortType = requireSortType(params.sortType, 'sortType');
  }
  if (params.paymentType !== undefined) {
    query.paymentType = requireTrimmedString(params.paymentType, 'paymentType');
  }
  if (params.paymentStatus !== undefined) {
    query.paymentStatus = requireTrimmedString(params.paymentStatus, 'paymentStatus');
  }
  if (params.currency !== undefined) {
    query.currency = requireTrimmedString(params.currency, 'currency');
  }

  applyDateRangeQuery(query, params.startDate, params.endDate, 'startDate', 'endDate');

  if (params.endDueDate !== undefined) {
    query.endDueDate = serializeIsoDate(params.endDueDate, 'endDueDate');
  }

  applyAmountRangeQuery(query, params.startAmountRange, params.endAmountRange);

  if (params.search !== undefined) {
    query.search = requireTrimmedString(params.search, 'search');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}
