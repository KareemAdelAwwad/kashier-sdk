import { HEX_64_REGEX, verifyHmacSha256Hex } from '../../core/crypto';
import { isPlainRecord, KashierConfigError, KashierSignatureError } from '../../core/errors';

/**
 * Fixed non-alphabetical 10-field canonical ordering used by Kashier to sign
 * hosted-checkout redirect query parameters (`AD-18`).
 *
 * @remarks
 * Fields must never be sorted alphabetically. Absent (`undefined`/`null`) fields
 * are coerced to the literal string `'null'`, while explicit empty strings `""`
 * are preserved verbatim. `mode`, `signature`, and custom merchant query parameters
 * are excluded from the signed canonical payload.
 */
export const REDIRECT_SIGNATURE_FIELDS = Object.freeze([
  'paymentStatus',
  'cardDataToken',
  'maskedCard',
  'merchantOrderId',
  'orderId',
  'cardBrand',
  'orderReference',
  'transactionId',
  'amount',
  'currency',
] as const);

/**
 * Union of the 10 canonical query parameter names signed in a Kashier redirect callback.
 */
export type RedirectSignatureField = (typeof REDIRECT_SIGNATURE_FIELDS)[number];

/**
 * Accepted input formats for Kashier hosted-checkout redirect callback verification:
 * full URL string, relative `/path?query` string, raw query string, `URL`,
 * `URLSearchParams`, or a plain parameter record.
 */
export type RedirectCallbackInput =
  | string
  | URL
  | URLSearchParams
  | Readonly<Record<string, string | readonly string[] | null | undefined>>;

/**
 * Verified redirect callback parameters returned by `parseRedirectParams()`.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export interface VerifiedRedirectParams {
  readonly paymentStatus?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly maskedCard?: string | undefined;
  readonly merchantOrderId?: string | undefined;
  /**
   * Kashier order identifier returned on the redirect callback.
   *
   * @remarks
   * Warning (`windegp/wind-cloudflare#64`): Mobile wallet redirects may populate
   * `orderId` with Kashier's internal UUID rather than the merchant's order ID.
   * Always match callbacks on `merchantOrderId` and reconcile authoritative
   * payment state via `client.sessions.getStatus(sessionId)` or
   * `epic-03-orders-reconciliation` (`client.orders`).
   */
  readonly orderId?: string | undefined;
  readonly cardBrand?: string | undefined;
  readonly orderReference?: string | undefined;
  readonly transactionId?: string | undefined;
  readonly amount?: string | undefined;
  readonly currency?: string | undefined;
  /**
   * Optional environment mode query parameter (`'test'` | `'live'`).
   *
   * @remarks
   * Security warning: `mode` is **excluded** from Kashier's HMAC signature (`AD-18`)
   * and is attacker-controllable. Never use `mode` for environment routing, trust,
   * accounting, or fulfillment decisions.
   */
  readonly mode?: string | undefined;
  readonly signature: string;
}

interface ExtractedRedirectParams {
  readonly fields: Partial<Record<RedirectSignatureField, string | undefined>>;
  readonly mode: string | undefined;
  readonly signature: string | undefined;
}

function isFullUrlString(input: string): boolean {
  const schemeSeparatorIndex = input.indexOf('://');
  if (schemeSeparatorIndex === -1) {
    return false;
  }
  const queryIndex = input.indexOf('?');
  const hashIndex = input.indexOf('#');
  const eqIndex = input.indexOf('=');
  if (queryIndex !== -1 && queryIndex < schemeSeparatorIndex) {
    return false;
  }
  if (hashIndex !== -1 && hashIndex < schemeSeparatorIndex) {
    return false;
  }
  if (eqIndex !== -1 && eqIndex < schemeSeparatorIndex) {
    return false;
  }
  return true;
}

function parseRedirectStringToSearchParams(input: string): URLSearchParams {
  if (isFullUrlString(input)) {
    try {
      return new URL(input).searchParams;
    } catch {
      throw new KashierSignatureError('Malformed redirect callback URL.', {
        code: 'MALFORMED_PAYLOAD',
      });
    }
  }

  const hashIndex = input.indexOf('#');
  const withoutHash = hashIndex === -1 ? input : input.slice(0, hashIndex);

  if (withoutHash.startsWith('/')) {
    const queryIndex = withoutHash.indexOf('?');
    if (queryIndex === -1) {
      return new URLSearchParams();
    }
    return new URLSearchParams(withoutHash.slice(queryIndex + 1));
  }

  const queryString = withoutHash.startsWith('?') ? withoutHash.slice(1) : withoutHash;
  return new URLSearchParams(queryString);
}

function readSingleSearchParam(searchParams: URLSearchParams, key: string): string | undefined {
  const values = searchParams.getAll(key);
  if (values.length > 1) {
    throw new KashierSignatureError(`Malformed redirect callback: duplicate "${key}" parameter.`, {
      code: 'MALFORMED_PAYLOAD',
    });
  }
  return values.length === 1 ? values[0] : undefined;
}

function readSingleRecordParam(record: Record<string, unknown>, key: string): string | undefined {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  const value = record[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 1) {
      throw new KashierSignatureError(
        `Malformed redirect callback: duplicate "${key}" parameter.`,
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    if (value.length === 0) {
      return undefined;
    }
    if (typeof value[0] !== 'string') {
      throw new KashierSignatureError(
        `Malformed redirect callback: "${key}" parameter must be a string.`,
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    return value[0];
  }
  throw new KashierSignatureError(
    `Malformed redirect callback: "${key}" parameter must be a string.`,
    { code: 'MALFORMED_PAYLOAD' },
  );
}

function readOptionalRecordMode(record: Record<string, unknown>): string | undefined {
  if (!Object.hasOwn(record, 'mode')) {
    return undefined;
  }
  const rawMode = record.mode;
  if (typeof rawMode === 'string') {
    return rawMode;
  }
  if (Array.isArray(rawMode) && rawMode.length > 0 && typeof rawMode[0] === 'string') {
    return rawMode[0];
  }
  return undefined;
}

function extractRedirectParamsFromSearchParams(
  searchParams: URLSearchParams,
): ExtractedRedirectParams {
  const fields: Partial<Record<RedirectSignatureField, string | undefined>> = {};
  for (const field of REDIRECT_SIGNATURE_FIELDS) {
    fields[field] = readSingleSearchParam(searchParams, field);
  }
  const signature = readSingleSearchParam(searchParams, 'signature');
  const mode = searchParams.get('mode') ?? undefined;
  return { fields, mode, signature };
}

function extractRedirectParams(input: RedirectCallbackInput): ExtractedRedirectParams {
  if (typeof input === 'string') {
    return extractRedirectParamsFromSearchParams(parseRedirectStringToSearchParams(input));
  }
  if (input instanceof URL) {
    return extractRedirectParamsFromSearchParams(input.searchParams);
  }
  if (input instanceof URLSearchParams) {
    return extractRedirectParamsFromSearchParams(input);
  }
  if (isPlainRecord(input)) {
    const fields: Partial<Record<RedirectSignatureField, string | undefined>> = {};
    for (const field of REDIRECT_SIGNATURE_FIELDS) {
      fields[field] = readSingleRecordParam(input, field);
    }
    const signature = readSingleRecordParam(input, 'signature');
    const mode = readOptionalRecordMode(input);
    return { fields, mode, signature };
  }

  throw new KashierSignatureError(
    'Malformed redirect callback input: expected a URL, URLSearchParams, query string, or plain object.',
    { code: 'MALFORMED_PAYLOAD' },
  );
}

/**
 * Verifies a Kashier hosted-checkout redirect callback signature in constant time
 * via Web Crypto (`crypto.subtle.verify`) and returns the typed redirect parameters (`AD-18`).
 *
 * Canonicalizes the fixed non-alphabetical 10-field `REDIRECT_SIGNATURE_FIELDS` sequence
 * using raw decoded values (coercing absent `undefined`/`null` values to `'null'` while
 * preserving explicit `""`), excludes `mode`/`signature`/custom parameters, and rejects
 * duplicate occurrences of any signed field or `signature` fail-closed.
 *
 * Throws `KashierConfigError` if `paymentApiKey` is blank or non-string, or
 * `KashierSignatureError` with structured `code` (`'MALFORMED_PAYLOAD'`,
 * `'MISSING_SIGNATURE'`, `'INVALID_HEX'`, or `'SIGNATURE_MISMATCH'`) if verification fails.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export async function parseRedirectParams(
  input: RedirectCallbackInput,
  paymentApiKey: string,
): Promise<VerifiedRedirectParams> {
  if (typeof paymentApiKey !== 'string') {
    throw new KashierConfigError('Invalid paymentApiKey: must be a non-empty string.');
  }
  const trimmedKey = paymentApiKey.trim();
  if (trimmedKey.length === 0) {
    throw new KashierConfigError('Invalid paymentApiKey: must be a non-empty string.');
  }

  const extracted = extractRedirectParams(input);
  const { signature } = extracted;

  if (signature === undefined || signature.trim().length === 0) {
    throw new KashierSignatureError('Missing redirect callback signature parameter.', {
      code: 'MISSING_SIGNATURE',
    });
  }

  if (!HEX_64_REGEX.test(signature)) {
    throw new KashierSignatureError(
      'Invalid redirect callback signature format: expected a 64-character hex digest.',
      { code: 'INVALID_HEX' },
    );
  }

  const canonicalBody = REDIRECT_SIGNATURE_FIELDS.map(
    (field) => `${field}=${extracted.fields[field] ?? 'null'}`,
  ).join('&');

  const isValid = await verifyHmacSha256Hex(trimmedKey, canonicalBody, signature);
  if (!isValid) {
    throw new KashierSignatureError('Redirect callback signature verification failed.', {
      code: 'SIGNATURE_MISMATCH',
    });
  }

  const verified: {
    paymentStatus?: string | undefined;
    cardDataToken?: string | undefined;
    maskedCard?: string | undefined;
    merchantOrderId?: string | undefined;
    orderId?: string | undefined;
    cardBrand?: string | undefined;
    orderReference?: string | undefined;
    transactionId?: string | undefined;
    amount?: string | undefined;
    currency?: string | undefined;
    mode?: string | undefined;
    signature: string;
  } = { signature };

  for (const field of REDIRECT_SIGNATURE_FIELDS) {
    const value = extracted.fields[field];
    if (value !== undefined) {
      verified[field] = value;
    }
  }

  if (extracted.mode !== undefined) {
    verified.mode = extracted.mode;
  }

  return verified;
}

/**
 * Verifies a Kashier hosted-checkout redirect callback signature in constant time
 * via Web Crypto (`crypto.subtle.verify`) (`AD-18`).
 *
 * Resolves `false` without throwing on blank/non-string `paymentApiKey`, missing or
 * malformed signatures, unparseable URLs, duplicate signed parameters, or HMAC mismatches.
 *
 * @remarks
 * Mobile wallet redirects may populate `orderId` with Kashier's internal UUID
 * instead of the merchant's order ID (`windegp/wind-cloudflare#64`). Always match
 * callbacks on `merchantOrderId` and reconcile authoritative payment state
 * server-side via `client.sessions.getStatus(sessionId)` or
 * `epic-03-orders-reconciliation` (`client.orders`).
 */
export async function verifyRedirectSignature(
  input: RedirectCallbackInput,
  paymentApiKey: string,
): Promise<boolean> {
  try {
    await parseRedirectParams(input, paymentApiKey);
    return true;
  } catch {
    return false;
  }
}
