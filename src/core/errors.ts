import type { KashierErrorJson } from './types';

const REDACTED = '[REDACTED]';
const INSPECT_CUSTOM = Symbol.for('nodejs.util.inspect.custom');

export const KSK_KEY_PATTERN = /\bksk_(?:test|live)_[A-Za-z0-9_-]+\b/gi;

export const REDACTED_CANONICAL_KEYS: ReadonlySet<string> = new Set<string>([
  'authorization',
  'apikey',
  'kashierhash',
  'secretkey',
  'paymentapikey',
  'transferapikey',
  'xapikey',
  'xkashiersignature',
  'cookie',
  'setcookie',
  'securitycode',
  'cvv',
  'cvc',
  'cvv2',
  'pan',
  'cardnumber',
]);

const UNMASKED_PAN_DIGITS_REGEX = /^\d{13,19}$/;
const INLINE_PCI_KEY_VALUE_PATTERN =
  /("(?:security[_-]?code|cvv2?|cvc|pan|card[_-]?number)"\s*:\s*)(?:"[^"]*"|\d+)/gi;

function isUnmaskedPan(value: string): boolean {
  if (value.includes('*')) {
    return false;
  }
  const stripped = value.replace(/[ -]/g, '');
  return UNMASKED_PAN_DIGITS_REGEX.test(stripped);
}

function isUnmaskedNumericPan(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    UNMASKED_PAN_DIGITS_REGEX.test(String(value))
  );
}

export function normalizeRedactionKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, '');
}

function isRedactedKey(key: string): boolean {
  return REDACTED_CANONICAL_KEYS.has(normalizeRedactionKey(key));
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function prepareSecrets(secrets?: readonly string[]): string[] {
  if (!secrets || secrets.length === 0) {
    return [];
  }
  const unique = new Set<string>();
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) {
      unique.add(secret);
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

/**
 * Replaces literal occurrences of known secret strings and `ksk_(test|live)_*` keys with `[REDACTED]`.
 */
export function scrubString(value: string, secrets?: readonly string[]): string {
  const sorted = prepareSecrets(secrets);
  let result = value;
  for (const secret of sorted) {
    if (result.includes(secret)) {
      result = result.split(secret).join(REDACTED);
    }
  }
  return result
    .replace(KSK_KEY_PATTERN, REDACTED)
    .replace(INLINE_PCI_KEY_VALUE_PATTERN, `$1"${REDACTED}"`);
}

/**
 * Redacts sensitive header names (case/hyphen/underscore-insensitive) and
 * literal secret values from a `Headers` instance or plain record.
 */
export function redactHeaders(
  headers: Headers | Record<string, string | undefined>,
  secrets?: readonly string[],
): Record<string, string> {
  const preparedSecrets = prepareSecrets(secrets);
  const result: Record<string, string> = {};

  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      result[key] = isRedactedKey(key) ? REDACTED : scrubString(value, preparedSecrets);
    });
    return result;
  }

  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) {
      continue;
    }
    result[key] = isRedactedKey(key) ? REDACTED : scrubString(value, preparedSecrets);
  }

  return result;
}

function redactValueInternal(
  value: unknown,
  preparedSecrets: readonly string[],
  ancestors: WeakSet<object>,
  insideCardObject = false,
): unknown {
  if (typeof value === 'string') {
    return scrubString(value, preparedSecrets);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Headers) {
    return redactHeaders(value, preparedSecrets);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubString(value.message, preparedSecrets),
    };
  }
  if (ancestors.has(value)) {
    return '[Circular]';
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) =>
        redactValueInternal(item, preparedSecrets, ancestors, insideCardObject),
      );
    }

    const out: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value)) {
      const normalizedKey = normalizeRedactionKey(key);
      if (REDACTED_CANONICAL_KEYS.has(normalizedKey)) {
        out[key] = REDACTED;
      } else if (
        insideCardObject &&
        normalizedKey === 'number' &&
        ((typeof entryValue === 'string' && isUnmaskedPan(entryValue)) ||
          isUnmaskedNumericPan(entryValue))
      ) {
        out[key] = REDACTED;
      } else {
        out[key] = redactValueInternal(
          entryValue,
          preparedSecrets,
          ancestors,
          normalizedKey === 'card',
        );
      }
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Recursively redacts sensitive keys (normalized via `key.toLowerCase().replace(/[-_]/g, '')`)
 * and literal secret values from any value. Safe against circular references.
 */
export function redactObject(value: unknown, secrets?: readonly string[]): unknown {
  const preparedSecrets = prepareSecrets(secrets);
  return redactValueInternal(value, preparedSecrets, new WeakSet<object>());
}

function stripEndpointQuery(endpoint: string): string {
  const queryIndex = endpoint.indexOf('?');
  return queryIndex === -1 ? endpoint : endpoint.slice(0, queryIndex);
}

function serializeCauseForJson(cause: unknown): string | undefined {
  if (cause === undefined) {
    return undefined;
  }
  if (typeof cause === 'string') {
    return scrubString(cause);
  }
  if (cause instanceof Error) {
    return scrubString(cause.message);
  }
  try {
    return scrubString(String(cause));
  } catch {
    return '[Unserializable cause]';
  }
}

/**
 * Options for constructing the base `KashierError`.
 */
export interface KashierErrorOptions {
  cause?: unknown;
  endpoint?: string | undefined;
}

/**
 * Base class for all errors thrown by `kashier-sdk`.
 */
export class KashierError extends Error {
  readonly endpoint: string | undefined;

  constructor(message: string, options?: KashierErrorOptions) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'KashierError';
    this.endpoint =
      options?.endpoint !== undefined ? stripEndpointQuery(options.endpoint) : undefined;
  }

  /**
   * Returns a redacted, JSON-serializable snapshot of this error.
   */
  toJSON(): KashierErrorJson {
    const json: KashierErrorJson = {
      name: this.name,
      message: this.message,
    };
    if (this.endpoint !== undefined) {
      json.endpoint = this.endpoint;
    }
    const serializedCause = serializeCauseForJson(this.cause);
    if (serializedCause !== undefined) {
      json.cause = serializedCause;
    }
    return json;
  }

  /**
   * Node.js custom inspect hook (zero `node:*` imports) returning the redacted snapshot.
   */
  [INSPECT_CUSTOM](): KashierErrorJson {
    return this.toJSON();
  }
}

/**
 * Options for `KashierConfigError`.
 */
export interface KashierConfigErrorOptions {
  cause?: unknown;
}

/**
 * Thrown when client configuration, credentials, request options, or hash inputs are invalid.
 */
export class KashierConfigError extends KashierError {
  constructor(message: string, options?: KashierConfigErrorOptions) {
    super(message, options);
    this.name = 'KashierConfigError';
  }
}

/**
 * Thrown when an underlying network/transport failure occurs (DNS, TLS, connection reset).
 */
export class KashierNetworkError extends KashierError {
  constructor(message: string, options?: KashierErrorOptions) {
    super(message, options);
    this.name = 'KashierNetworkError';
  }
}

/**
 * Options for `KashierTimeoutError`.
 */
export interface KashierTimeoutErrorOptions {
  isCallerAbort: boolean;
  timeoutMs?: number | undefined;
  endpoint?: string | undefined;
  cause?: unknown;
}

/**
 * Thrown when a request exceeds `timeoutMs` or is aborted via the caller's `AbortSignal`.
 */
export class KashierTimeoutError extends KashierError {
  readonly isCallerAbort: boolean;
  readonly timeoutMs: number | undefined;

  constructor(message: string, options: KashierTimeoutErrorOptions) {
    super(message, { cause: options.cause, endpoint: options.endpoint });
    this.name = 'KashierTimeoutError';
    this.isCallerAbort = options.isCallerAbort;
    this.timeoutMs = options.timeoutMs;
  }

  override toJSON(): KashierErrorJson {
    const json = super.toJSON();
    json.isCallerAbort = this.isCallerAbort;
    if (this.timeoutMs !== undefined) {
      json.timeoutMs = this.timeoutMs;
    }
    return json;
  }
}

/**
 * Options for `KashierSignatureError`.
 */
export interface KashierSignatureErrorOptions {
  code?: string | undefined;
  cause?: unknown;
}

/**
 * Thrown when cryptographic signature verification fails on redirects or webhooks.
 */
export class KashierSignatureError extends KashierError {
  readonly code: string | undefined;

  constructor(message: string, options?: KashierSignatureErrorOptions) {
    super(message, { cause: options?.cause });
    this.name = 'KashierSignatureError';
    this.code = options?.code;
  }

  override toJSON(): KashierErrorJson {
    const json = super.toJSON();
    if (this.code !== undefined) {
      json.code = this.code;
    }
    return json;
  }
}

/**
 * Bilingual message map returned by several Kashier error envelopes.
 */
export interface KashierErrorMessages {
  readonly en?: string | undefined;
  readonly ar?: string | undefined;
}

/**
 * Options for constructing `KashierApiError` and its HTTP subclasses.
 */
export interface KashierApiErrorOptions {
  httpStatus: number;
  endpoint: string;
  code?: string | undefined;
  cause?: unknown;
  messages?: KashierErrorMessages | undefined;
  moreInfo?: readonly Record<string, unknown>[] | undefined;
  rawBody?: unknown;
}

/**
 * Base class for HTTP non-2xx API errors and invalid JSON 2xx responses.
 */
export class KashierApiError extends KashierError {
  readonly httpStatus: number;
  readonly code: string | undefined;
  readonly messages: KashierErrorMessages | undefined;
  readonly moreInfo: readonly Record<string, unknown>[] | undefined;
  override readonly endpoint: string;
  readonly rawBody: unknown;

  constructor(message: string, options: KashierApiErrorOptions) {
    const cleanEndpoint = stripEndpointQuery(options.endpoint);
    super(message, { cause: options.cause, endpoint: cleanEndpoint });
    this.name = 'KashierApiError';
    this.httpStatus = options.httpStatus;
    this.endpoint = cleanEndpoint;
    this.code = options.code;
    this.messages = options.messages;
    this.moreInfo =
      options.moreInfo !== undefined
        ? (redactObject(options.moreInfo) as readonly Record<string, unknown>[])
        : undefined;
    this.rawBody = options.rawBody !== undefined ? redactObject(options.rawBody) : undefined;
  }

  override toJSON(): KashierErrorJson {
    const json = super.toJSON();
    json.httpStatus = this.httpStatus;
    if (this.code !== undefined) {
      json.code = this.code;
    }
    if (this.messages !== undefined) {
      json.messages = { ...this.messages };
    }
    if (this.moreInfo !== undefined) {
      json.moreInfo = this.moreInfo;
    }
    if (this.rawBody !== undefined) {
      json.rawBody = this.rawBody;
    }
    return json;
  }
}

/**
 * Thrown on HTTP `401` or `403` authentication/authorization errors.
 */
export class KashierAuthError extends KashierApiError {
  constructor(message: string, options: KashierApiErrorOptions) {
    super(message, options);
    this.name = 'KashierAuthError';
  }
}

/**
 * Thrown on HTTP `400` or `422` validation errors.
 */
export class KashierValidationError extends KashierApiError {
  constructor(message: string, options: KashierApiErrorOptions) {
    super(message, options);
    this.name = 'KashierValidationError';
  }
}

/**
 * Thrown on HTTP `404` resource-not-found errors.
 */
export class KashierNotFoundError extends KashierApiError {
  constructor(message: string, options: KashierApiErrorOptions) {
    super(message, options);
    this.name = 'KashierNotFoundError';
  }
}

/**
 * Thrown on HTTP `409` conflict / duplicate-key errors.
 */
export class KashierConflictError extends KashierApiError {
  constructor(message: string, options: KashierApiErrorOptions) {
    super(message, options);
    this.name = 'KashierConflictError';
  }
}

/**
 * Options for `KashierRateLimitError`.
 */
export interface KashierRateLimitErrorOptions extends KashierApiErrorOptions {
  retryAfterMs?: number | undefined;
}

/**
 * Thrown on HTTP `429` rate-limit errors.
 */
export class KashierRateLimitError extends KashierApiError {
  readonly retryAfterMs: number | undefined;

  constructor(message: string, options: KashierRateLimitErrorOptions) {
    super(message, options);
    this.name = 'KashierRateLimitError';
    this.retryAfterMs = options.retryAfterMs;
  }

  override toJSON(): KashierErrorJson {
    const json = super.toJSON();
    if (this.retryAfterMs !== undefined) {
      json.retryAfterMs = this.retryAfterMs;
    }
    return json;
  }
}

/**
 * Thrown on HTTP `5xx` server errors.
 */
export class KashierServerError extends KashierApiError {
  constructor(message: string, options: KashierApiErrorOptions) {
    super(message, options);
    this.name = 'KashierServerError';
  }
}

/**
 * Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) into milliseconds.
 * Returns the raw parsed delay without applying any sleep cap, or `undefined` if invalid.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (typeof headerValue !== 'string') {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    if (!/^\d+$/.test(trimmed)) {
      return undefined;
    }
    const ms = Number(trimmed) * 1000;
    return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) {
    return undefined;
  }
  return Math.max(0, parsedDateMs - nowMs);
}

function getHeaderCaseInsensitive(
  headers: Headers | Record<string, string | undefined> | undefined,
  targetName: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  if (headers instanceof Headers) {
    return headers.get(targetName) ?? undefined;
  }
  const lower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower && value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/**
 * Parameters for normalizing a non-2xx Kashier HTTP response into a typed `KashierApiError`.
 */
export interface NormalizeApiErrorParams {
  httpStatus: number;
  statusText?: string | undefined;
  endpoint: string;
  rawBody: unknown;
  headers?: Headers | Record<string, string | undefined> | undefined;
  secrets?: readonly string[] | undefined;
  nowMs?: number | undefined;
}

/**
 * Eagerly scrubs `rawBody` (key-based + literal instance secrets) BEFORE extracting
 * fields, then maps all 8 Kashier error envelopes and HTTP status codes into the
 * corresponding `KashierApiError` subclass.
 */
export function normalizeApiError(params: NormalizeApiErrorParams): KashierApiError {
  const { httpStatus, statusText, endpoint, headers, secrets, nowMs } = params;
  const scrubbedBody = redactObject(params.rawBody, secrets);

  let messages: KashierErrorMessages | undefined;
  let moreInfo: readonly Record<string, unknown>[] | undefined;
  let code: string | undefined;
  let cause: string | undefined;
  let extractedMessage: string | undefined;

  if (isPlainRecord(scrubbedBody)) {
    // Extract bilingual messages { en, ar }
    if (isPlainRecord(scrubbedBody.messages)) {
      const en = nonEmptyString(scrubbedBody.messages.en);
      const ar = nonEmptyString(scrubbedBody.messages.ar);
      if (en !== undefined || ar !== undefined) {
        messages = {
          ...(en !== undefined ? { en } : {}),
          ...(ar !== undefined ? { ar } : {}),
        };
      }
    }

    // Extract more_info array
    if (Array.isArray(scrubbedBody.more_info)) {
      const items = scrubbedBody.more_info.filter((item): item is Record<string, unknown> =>
        isPlainRecord(item),
      );
      if (items.length > 0) {
        moreInfo = items;
      }
    }

    const errorField = scrubbedBody.error;
    const responseField = scrubbedBody.response;

    // Extract code
    code =
      nonEmptyString(scrubbedBody.code) ??
      (isPlainRecord(errorField) ? nonEmptyString(errorField.code) : undefined) ??
      (isPlainRecord(responseField) ? nonEmptyString(responseField.code) : undefined);

    // Extract wire cause
    cause =
      (isPlainRecord(errorField) ? nonEmptyString(errorField.cause) : undefined) ??
      (isPlainRecord(responseField) ? nonEmptyString(responseField.cause) : undefined) ??
      nonEmptyString(scrubbedBody.cause);

    // Message precedence:
    // 1. messages.en
    // 2. message
    // 3. error (string) or error.message / error.explanation / error.cause
    // 4. more_info[0].message
    // 5. response.message / response.error (string)
    // 6. HTTP status text fallback
    const errorMessage =
      nonEmptyString(errorField) ??
      (isPlainRecord(errorField)
        ? (nonEmptyString(errorField.message) ??
          nonEmptyString(errorField.explanation) ??
          nonEmptyString(errorField.cause))
        : undefined);

    const firstMoreInfoMessage = moreInfo?.[0] ? nonEmptyString(moreInfo[0].message) : undefined;

    const responseMessage = isPlainRecord(responseField)
      ? (nonEmptyString(responseField.message) ?? nonEmptyString(responseField.error))
      : undefined;

    extractedMessage =
      messages?.en ??
      nonEmptyString(scrubbedBody.message) ??
      errorMessage ??
      firstMoreInfoMessage ??
      responseMessage;
  }

  const fallbackMessage =
    nonEmptyString(statusText) !== undefined
      ? scrubString(statusText as string, secrets)
      : `HTTP ${httpStatus}`;
  const finalMessage = extractedMessage ?? fallbackMessage;

  const baseOptions: KashierApiErrorOptions = {
    httpStatus,
    endpoint,
    code,
    cause,
    messages,
    moreInfo,
    rawBody: scrubbedBody,
  };

  if (httpStatus === 401 || httpStatus === 403) {
    return new KashierAuthError(finalMessage, baseOptions);
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return new KashierValidationError(finalMessage, baseOptions);
  }
  if (httpStatus === 404) {
    return new KashierNotFoundError(finalMessage, baseOptions);
  }
  if (httpStatus === 409) {
    return new KashierConflictError(finalMessage, baseOptions);
  }
  if (httpStatus === 429) {
    const retryAfterHeader = getHeaderCaseInsensitive(headers, 'retry-after');
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader, nowMs);
    return new KashierRateLimitError(finalMessage, {
      ...baseOptions,
      retryAfterMs,
    });
  }
  if (httpStatus >= 500 && httpStatus <= 599) {
    return new KashierServerError(finalMessage, baseOptions);
  }
  return new KashierApiError(finalMessage, baseOptions);
}
