import { isPlainRecord, KashierConfigError } from '../../core/errors';
import type { ChargeCurrency } from '../../types/common';
import type {
  CreatePaymentSessionParams,
  ListPaymentSessionsParams,
  SessionAgreementBase,
} from './types';

const VALID_CHARGE_CURRENCIES: ReadonlySet<string> = new Set<ChargeCurrency>([
  'EGP',
  'USD',
  'GBP',
  'EUR',
]);

const VALID_SAVE_CARD_MODES: ReadonlySet<string> = new Set(['optional', 'forced']);
const VALID_INTERACTION_SOURCES: ReadonlySet<string> = new Set(['ECOMMERCE', 'MOTO', 'RECURRING']);
const VALID_AGREEMENT_TYPES: ReadonlySet<string> = new Set(['RECURRING', 'UNSCHEDULED']);

const POSITIVE_NUMERIC_STRING_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

const ISO_8601_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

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

function requirePositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a positive integer >= 1.`);
  }
  return value;
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function validateHttpUrl(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (
    /\s/.test(trimmed) ||
    hasControlChars(trimmed) ||
    !/^https?:\/\//i.test(trimmed) ||
    /^https?:\/\/[/\\]/i.test(trimmed)
  ) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0
  ) {
    throw new KashierConfigError(`Invalid ${fieldName}: URL protocol must be http: or https:.`);
  }
  return trimmed;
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

function serializeCustomer(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError(
      'Invalid customer: must be a non-null plain object with at least email or reference.',
    );
  }

  const { email, reference } = value;
  if (email !== undefined && typeof email !== 'string') {
    throw new KashierConfigError('Invalid customer.email: must be a string when provided.');
  }
  if (reference !== undefined && typeof reference !== 'string') {
    throw new KashierConfigError('Invalid customer.reference: must be a string when provided.');
  }

  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  const trimmedReference = typeof reference === 'string' ? reference.trim() : '';

  if (trimmedEmail.length === 0 && trimmedReference.length === 0) {
    throw new KashierConfigError(
      'Invalid customer: must include at least one non-empty email or reference.',
    );
  }

  const serialized: Record<string, string> = {};
  if (trimmedEmail.length > 0) {
    serialized.email = trimmedEmail;
  }
  if (trimmedReference.length > 0) {
    serialized.reference = trimmedReference;
  }
  return serialized;
}

function serializeAllowedMethods(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (!Array.isArray(value)) {
    throw new KashierConfigError(
      'Invalid allowedMethods: must be a string or an array of non-empty strings.',
    );
  }
  const normalized: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const entry = value[i];
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new KashierConfigError(
        `Invalid allowedMethods[${i}]: each entry must be a non-empty string.`,
      );
    }
    normalized.push(entry.trim());
  }
  return normalized.join(',');
}

function validateMaximumAmountPerPayment(value: unknown): number | string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new KashierConfigError(
        'Invalid agreement.maximumAmountPerPayment: must be a positive finite number or positive numeric string.',
      );
    }
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!POSITIVE_NUMERIC_STRING_PATTERN.test(trimmed)) {
      throw new KashierConfigError(
        'Invalid agreement.maximumAmountPerPayment: must be a positive finite number or positive numeric string.',
      );
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new KashierConfigError(
        'Invalid agreement.maximumAmountPerPayment: must be a positive finite number or positive numeric string.',
      );
    }
    return trimmed;
  }
  throw new KashierConfigError(
    'Invalid agreement.maximumAmountPerPayment: must be a positive finite number or positive numeric string.',
  );
}

function serializeAgreement(value: unknown): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError('Invalid agreement: must be a non-null plain object.');
  }

  if (typeof value.type !== 'string' || !VALID_AGREEMENT_TYPES.has(value.type)) {
    throw new KashierConfigError("Invalid agreement.type: must be 'RECURRING' or 'UNSCHEDULED'.");
  }

  const serialized: Record<string, unknown> = {
    type: value.type,
  };

  for (const [key, entryValue] of Object.entries(value)) {
    if (key === 'type' || entryValue === undefined) {
      continue;
    }

    switch (key) {
      case 'amountVariability':
        serialized.amountVariability = requireTrimmedString(
          entryValue,
          'agreement.amountVariability',
        );
        break;
      case 'paymentFrequency':
        serialized.paymentFrequency = requireTrimmedString(
          entryValue,
          'agreement.paymentFrequency',
        );
        break;
      case 'expiryDate':
        serialized.expiryDate = serializeIsoDate(entryValue, 'agreement.expiryDate');
        break;
      case 'minimumDaysBetweenPayments':
        serialized.minimumDaysBetweenPayments = requirePositiveInteger(
          entryValue,
          'agreement.minimumDaysBetweenPayments',
        );
        break;
      case 'maximumAmountPerPayment':
        serialized.maximumAmountPerPayment = validateMaximumAmountPerPayment(entryValue);
        break;
      case 'numberOfPayments':
        serialized.numberOfPayments = requirePositiveInteger(
          entryValue,
          'agreement.numberOfPayments',
        );
        break;
      case 'id':
        serialized.id = requireTrimmedString(entryValue, 'agreement.id');
        break;
      default:
        // Preserve caller-extended custom <TAgreement> properties.
        serialized[key] = entryValue;
        break;
    }
  }

  return serialized;
}

export function serializeCreateSessionBody<TAgreement extends SessionAgreementBase>(
  params: CreatePaymentSessionParams<TAgreement>,
  merchantId: string,
): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid create session params: expected a plain object.');
  }

  const amount = requireTrimmedString(params.amount, 'amount');
  const order = requireTrimmedString(params.order, 'order');

  if (typeof params.currency !== 'string' || !VALID_CHARGE_CURRENCIES.has(params.currency)) {
    throw new KashierConfigError("Invalid currency: must be one of 'EGP', 'USD', 'GBP', or 'EUR'.");
  }

  const expireAt = serializeIsoDate(params.expireAt, 'expireAt');
  const merchantRedirect = validateHttpUrl(params.merchantRedirect, 'merchantRedirect');
  const customer = serializeCustomer(params.customer);

  const type = params.type === undefined ? 'one-time' : params.type;
  if (type !== 'one-time' && type !== 'external') {
    throw new KashierConfigError("Invalid type: must be 'one-time' or 'external'.");
  }

  const display = params.display === undefined ? 'en' : params.display;
  if (display !== 'en' && display !== 'ar') {
    throw new KashierConfigError("Invalid display: must be 'en' or 'ar'.");
  }

  if (
    params.saveCard !== undefined &&
    (typeof params.saveCard !== 'string' || !VALID_SAVE_CARD_MODES.has(params.saveCard))
  ) {
    throw new KashierConfigError("Invalid saveCard: must be 'optional' or 'forced'.");
  }

  if (params.retrieveSavedCard !== undefined && typeof params.retrieveSavedCard !== 'boolean') {
    throw new KashierConfigError('Invalid retrieveSavedCard: must be a boolean when provided.');
  }

  if (
    params.interactionSource !== undefined &&
    (typeof params.interactionSource !== 'string' ||
      !VALID_INTERACTION_SOURCES.has(params.interactionSource))
  ) {
    throw new KashierConfigError(
      "Invalid interactionSource: must be 'ECOMMERCE', 'MOTO', or 'RECURRING'.",
    );
  }

  const serializedAgreement =
    params.agreement !== undefined ? serializeAgreement(params.agreement) : undefined;

  const requiresCustomerReference =
    params.saveCard !== undefined ||
    params.retrieveSavedCard === true ||
    params.interactionSource === 'RECURRING' ||
    serializedAgreement !== undefined;

  if (requiresCustomerReference && customer.reference === undefined) {
    throw new KashierConfigError(
      'Invalid customer.reference: required (non-empty string) when saveCard, retrieveSavedCard, interactionSource="RECURRING", or agreement is set.',
    );
  }

  const body: Record<string, unknown> = {
    merchantId,
    amount,
    currency: params.currency,
    order,
    expireAt,
    merchantRedirect,
    customer,
    type,
    display,
  };

  if (params.maxFailureAttempts !== undefined) {
    body.maxFailureAttempts = requirePositiveInteger(
      params.maxFailureAttempts,
      'maxFailureAttempts',
    );
  }

  if (params.paymentType !== undefined) {
    body.paymentType = params.paymentType;
  }

  if (params.allowedMethods !== undefined) {
    body.allowedMethods = serializeAllowedMethods(params.allowedMethods);
  }

  if (params.defaultMethod !== undefined) {
    body.defaultMethod = params.defaultMethod;
  }

  if (params.serverWebhook !== undefined) {
    body.serverWebhook = validateHttpUrl(params.serverWebhook, 'serverWebhook');
  }

  if (params.redirectMethod !== undefined) {
    if (
      params.redirectMethod !== null &&
      params.redirectMethod !== 'get' &&
      params.redirectMethod !== 'post'
    ) {
      throw new KashierConfigError("Invalid redirectMethod: must be 'get', 'post', or null.");
    }
    body.redirectMethod = params.redirectMethod;
  }

  if (params.failureRedirect !== undefined) {
    body.failureRedirect = params.failureRedirect;
  }

  if (params.connectedAccount !== undefined) {
    body.connectedAccount = requireTrimmedString(params.connectedAccount, 'connectedAccount');
  }

  if (params.metaData !== undefined) {
    body.metaData = params.metaData;
  }

  if (params.description !== undefined) {
    body.description = params.description;
  }

  if (params.brandColor !== undefined) {
    body.brandColor = params.brandColor;
  }

  if (params.iframeBackgroundColor !== undefined) {
    body.iframeBackgroundColor = params.iframeBackgroundColor;
  }

  if (params.currencyConversionDefault !== undefined) {
    body.currencyConversionDefault = params.currencyConversionDefault;
  }

  if (params.manualCapture !== undefined) {
    body.manualCapture = params.manualCapture;
  }

  if (params.saveCard !== undefined) {
    body.saveCard = params.saveCard;
  }

  if (params.retrieveSavedCard !== undefined) {
    body.retrieveSavedCard = params.retrieveSavedCard;
  }

  if (params.enable3DS !== undefined) {
    body.enable3DS = params.enable3DS;
  }

  if (params.notes !== undefined) {
    body.notes = params.notes;
  }

  if (params.interactionSource !== undefined) {
    body.interactionSource = params.interactionSource;
  }

  if (serializedAgreement !== undefined) {
    body.agreement = serializedAgreement;
  }

  return body;
}

export function serializeListQuery(
  params?: ListPaymentSessionsParams,
): Record<string, number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list sessions params: expected a plain object.');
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
