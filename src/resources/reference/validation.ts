import { isPlainRecord, KashierConfigError } from '../../core/errors';
import { requirePositiveFiniteNumber, requireTrimmedString } from '../../core/validation';
import {
  type CalculatePaymentFeesParams,
  type ExchangeRateParams,
  FEE_INTERACTION_SOURCES,
  type FeeInteractionSource,
  type InstallmentBanksParams,
  type InstallmentPlansParams,
} from './types';

const POSITIVE_DECIMAL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const ISO_4217_PATTERN = /^[A-Za-z]{3}$/;
const VALID_FEE_INTERACTION_SOURCES: ReadonlySet<string> = new Set<FeeInteractionSource>(
  FEE_INTERACTION_SOURCES,
);

/**
 * Validates a positive finite number or positive decimal string and serializes it
 * as a trimmed string query parameter without echoing raw inputs in error messages.
 */
function serializePositiveAmount(value: unknown, fieldName: string): string {
  if (typeof value === 'number') {
    const valid = requirePositiveFiniteNumber(value, fieldName);
    const serialized = String(valid);
    if (!POSITIVE_DECIMAL_PATTERN.test(serialized)) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a positive finite number or positive decimal string without scientific notation.`,
      );
    }
    return serialized;
  }
  if (typeof value === 'string') {
    const trimmed = requireTrimmedString(value, fieldName);
    if (!POSITIVE_DECIMAL_PATTERN.test(trimmed)) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a positive finite number or positive decimal string.`,
      );
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: must be a positive finite number or positive decimal string.`,
      );
    }
    return trimmed;
  }
  throw new KashierConfigError(
    `Invalid ${fieldName}: must be a positive finite number or positive decimal string.`,
  );
}

function requireIso4217Currency(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (!ISO_4217_PATTERN.test(trimmed)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a 3-letter ISO 4217 currency code.`,
    );
  }
  return trimmed.toUpperCase();
}

/**
 * Validates and serializes query parameters for `GET /v2/payment-fees/calculate`.
 */
export function serializeCalculateFeesQuery(
  params: CalculatePaymentFeesParams,
): Record<string, string> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid calculateFees params: expected an object.');
  }

  const amount = serializePositiveAmount(params.amount, 'amount');
  if (
    typeof params.interactionSource !== 'string' ||
    !VALID_FEE_INTERACTION_SOURCES.has(params.interactionSource)
  ) {
    throw new KashierConfigError("Invalid interactionSource: must be one of 'POS' or 'ECOMMERCE'.");
  }

  const query: Record<string, string> = {
    amount,
    interactionSource: params.interactionSource,
  };

  if (params.apiVersion !== undefined) {
    query.apiVersion = requireTrimmedString(params.apiVersion, 'apiVersion');
  }

  return query;
}

/**
 * Validates and serializes optional currency pair query parameters for `GET /v3/payment/exchange-rate`.
 */
export function serializeExchangeRateQuery(
  params?: ExchangeRateParams,
): Record<string, string> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid exchange-rate params: expected an object.');
  }

  const query: Record<string, string> = {};
  if (params.from !== undefined) {
    query.from = requireIso4217Currency(params.from, 'from');
  }
  if (params.to !== undefined) {
    query.to = requireIso4217Currency(params.to, 'to');
  }

  return Object.keys(query).length > 0 ? query : undefined;
}

/**
 * Validates and serializes query parameters for `GET /merchant/installments/banks/plans`,
 * auto-injecting `mid` from the authenticated client's `merchantId` when omitted.
 */
export function serializeInstallmentBanksQuery(
  params: InstallmentBanksParams,
  defaultMerchantId: string,
): Record<string, string> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid installment banks params: expected an object.');
  }

  const amount = serializePositiveAmount(params.amount, 'amount');
  const mid =
    params.mid !== undefined ? requireTrimmedString(params.mid, 'mid') : defaultMerchantId;

  const query: Record<string, string> = {
    mid,
    amount,
  };

  if (params.clientType !== undefined) {
    query.clientType = requireTrimmedString(params.clientType, 'clientType');
  }

  return query;
}

/**
 * Validates and serializes query parameters for `GET /merchant/installments/plans`,
 * auto-injecting `mid` when omitted, defaulting `currency` to `'EGP'` (rejecting non-`'EGP'`),
 * and enforcing mutually exclusive `fiId` vs `cardBin`.
 */
export function serializeInstallmentPlansQuery(
  params: InstallmentPlansParams,
  defaultMerchantId: string,
): Record<string, string> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid installment plans params: expected an object.');
  }

  const amount = serializePositiveAmount(params.amount, 'amount');
  const mid =
    params.mid !== undefined ? requireTrimmedString(params.mid, 'mid') : defaultMerchantId;

  const currency = params.currency === undefined ? 'EGP' : params.currency;
  if (currency !== 'EGP') {
    throw new KashierConfigError("Invalid currency: installment plans only support 'EGP'.");
  }

  const hasFiId = params.fiId !== undefined;
  const hasCardBin = params.cardBin !== undefined;
  if (hasFiId === hasCardBin) {
    throw new KashierConfigError(
      "Invalid installment plans params: provide exactly one of 'fiId' or 'cardBin'.",
    );
  }

  const query: Record<string, string> = {
    mid,
    amount,
    currency,
  };

  if (hasFiId) {
    query.fiId = requireTrimmedString(params.fiId, 'fiId');
  } else {
    query.cardBin = requireTrimmedString(params.cardBin, 'cardBin');
  }

  if (params.clientType !== undefined) {
    query.clientType = requireTrimmedString(params.clientType, 'clientType');
  }

  return query;
}
