import { isPlainRecord, KashierConfigError } from '../../core/errors';
import type { ListMerchantTokensParams } from './types';

export {
  type SerializedPayWithTokenRequest,
  serializePayWithTokenRequest,
} from './pay-validation';

const PAN_DIGITS_REGEX = /^\d{13,19}$/;
const EXPIRY_MONTH_REGEX = /^(0[1-9]|1[0-2])$/;
const EXPIRY_YEAR_REGEX = /^\d{2}(\d{2})?$/;
const SECURITY_CODE_REGEX = /^\d{3,4}$/;

export function validateCustomerReference(value: unknown, fieldName = 'customerReference'): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

export function validateTokenPathSegment(value: unknown, fieldName = 'token'): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  if (trimmed === '.' || trimmed === '..') {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path traversal segments "." and ".." are not allowed.`,
    );
  }
  return trimmed;
}

export function validateGetCustomerTokenParams(params: unknown): {
  readonly customerReference: string;
} {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError(
      'Invalid get token params: expected a plain object with customerReference.',
    );
  }
  const customerReference = validateCustomerReference(
    params.customerReference,
    'params.customerReference',
  );
  return { customerReference };
}

export interface SerializedCreateCardTokenRequest {
  readonly customerReference: string;
  readonly body: Record<string, unknown>;
  readonly extraSecrets: readonly string[];
}

export function serializeCreateCardTokenRequest(
  params: unknown,
  merchantId: string,
): SerializedCreateCardTokenRequest {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid create card token params: expected a plain object.');
  }

  const customerReference = validateCustomerReference(
    params.customerReference,
    'customerReference',
  );

  if (!isPlainRecord(params.card)) {
    throw new KashierConfigError('Invalid card: expected a non-null plain object.');
  }

  const rawNumber = params.card.number;
  if (typeof rawNumber !== 'string') {
    throw new KashierConfigError('Invalid card.number: must be a string of 13-19 digits.');
  }
  const trimmedNumber = rawNumber.trim();
  const normalizedNumber = trimmedNumber.replace(/[ -]/g, '');
  if (!PAN_DIGITS_REGEX.test(normalizedNumber)) {
    throw new KashierConfigError('Invalid card.number: must be a string of 13-19 digits.');
  }

  if (!isPlainRecord(params.card.expiry)) {
    throw new KashierConfigError(
      'Invalid card.expiry: expected a plain object with month and year.',
    );
  }

  const rawMonth = params.card.expiry.month;
  if (typeof rawMonth !== 'string' || !EXPIRY_MONTH_REGEX.test(rawMonth.trim())) {
    throw new KashierConfigError("Invalid card.expiry.month: must be a two-digit month '01'-'12'.");
  }
  const month = rawMonth.trim();

  const rawYear = params.card.expiry.year;
  if (typeof rawYear !== 'string' || !EXPIRY_YEAR_REGEX.test(rawYear.trim())) {
    throw new KashierConfigError(
      'Invalid card.expiry.year: must be a two- or four-digit year string.',
    );
  }
  const year = rawYear.trim();

  let nameOnCard: string | undefined;
  if (params.card.nameOnCard !== undefined) {
    if (typeof params.card.nameOnCard !== 'string' || params.card.nameOnCard.trim().length === 0) {
      throw new KashierConfigError(
        'Invalid card.nameOnCard: must be a non-empty string when provided.',
      );
    }
    nameOnCard = params.card.nameOnCard.trim();
  }

  let securityCode: string | undefined;
  if (params.card.securityCode !== undefined) {
    if (
      typeof params.card.securityCode !== 'string' ||
      !SECURITY_CODE_REGEX.test(params.card.securityCode)
    ) {
      throw new KashierConfigError(
        'Invalid card.securityCode: must be a 3- or 4-digit string when provided.',
      );
    }
    securityCode = params.card.securityCode;
  }

  const cardBody: Record<string, unknown> = {
    number: normalizedNumber,
    expiry: { month, year },
  };
  if (nameOnCard !== undefined) {
    cardBody.nameOnCard = nameOnCard;
  }
  if (securityCode !== undefined) {
    cardBody.securityCode = securityCode;
  }

  const body: Record<string, unknown> = {
    merchantId,
    customerReference,
    paymentMethod: {
      type: 'CARD',
      card: cardBody,
    },
    customer: {
      reference: customerReference,
    },
  };

  // Scrub both normalized digits and raw trimmed PAN if formatting differed.
  // Never include short 3-4 digit securityCode in literal substring scrubbing.
  const extraSecrets: string[] = [normalizedNumber];
  if (trimmedNumber !== normalizedNumber) {
    extraSecrets.push(trimmedNumber);
  }

  return {
    customerReference,
    body,
    extraSecrets,
  };
}

function requirePositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a positive integer >= 1.`);
  }
  return value;
}

export function serializeListMerchantTokensQuery(
  params?: ListMerchantTokensParams,
): Record<string, number> | undefined {
  if (params === undefined) {
    return undefined;
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid list tokens params: expected a plain object.');
  }

  const query: Record<string, number> = {};
  if (params.page !== undefined) {
    query.page = requirePositiveInteger(params.page, 'page');
  }
  if (params.limit !== undefined) {
    query.limit = requirePositiveInteger(params.limit, 'limit');
  }
  if (params.sortType !== undefined) {
    if (params.sortType !== 1 && params.sortType !== -1) {
      throw new KashierConfigError('Invalid sortType: must be 1 or -1.');
    }
    query.sortType = params.sortType;
  }

  return Object.keys(query).length > 0 ? query : undefined;
}
