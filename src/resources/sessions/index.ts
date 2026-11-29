import {
  isPlainRecord,
  KashierApiError,
  KashierConfigError,
  redactObject,
} from '../../core/errors';
import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import type { ChargeCurrency } from '../../types/common';
import {
  parseRedirectParams,
  type RedirectCallbackInput,
  type VerifiedRedirectParams,
  verifyRedirectSignature,
} from './redirect';
import type {
  CreatePaymentSessionParams,
  ListPaymentSessionsParams,
  PaymentSession,
  PaymentSessionDetails,
  PaymentSessionListResponse,
  SessionAgreementBase,
  SessionsResource,
} from './types';

export type {
  KashierIframeMerchantStoreRedirectParams,
  KashierIframeMessage,
  KashierIframeUrlRedirectionParams,
  KashierRawIframeMessage,
  KashierScriptIframeMessage,
} from './iframe';
export { isKashierIframeMessage, KASHIER_CHECKOUT_ORIGIN } from './iframe';
export type {
  RedirectCallbackInput,
  RedirectSignatureField,
  VerifiedRedirectParams,
} from './redirect';
export {
  parseRedirectParams,
  REDIRECT_SIGNATURE_FIELDS,
  verifyRedirectSignature,
} from './redirect';
export type {
  BaseSessionInteractionSource,
  CreatePaymentSessionBaseParams,
  CreatePaymentSessionParams,
  DisplayCurrencyCode,
  ListPaymentSessionsParams,
  PaymentSession,
  PaymentSessionDetails,
  PaymentSessionListResponse,
  PaymentSessionParamsEcho,
  SessionAgreementBase,
  SessionAgreementType,
  SessionAllowedMethod,
  SessionBnplProvider,
  SessionCustomer,
  SessionDefaultMethod,
  SessionDisplayLanguage,
  SessionHistoryEntry,
  SessionInteractionSource,
  SessionMetaData,
  SessionPagination,
  SessionPaymentMethodCategory,
  SessionRedirectMethod,
  SessionSaveCardMode,
  SessionStatus,
  SessionsResource,
  SessionType,
} from './types';
export { SESSION_STATUSES } from './types';

const VALID_CHARGE_CURRENCIES: ReadonlySet<string> = new Set<ChargeCurrency>([
  'EGP',
  'USD',
  'GBP',
  'EUR',
]);

const ISO_8601_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

function requireTrimmedString(value: unknown, fieldName: string): string {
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

function validateHttpUrl(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (!/^https?:\/\//i.test(trimmed)) {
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
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new KashierConfigError(`Invalid ${fieldName}: URL protocol must be http: or https:.`);
  }
  return trimmed;
}

function serializeExpireAt(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new KashierConfigError('Invalid expireAt: Date instance is invalid.');
    }
    return value.toISOString();
  }

  const trimmed = requireTrimmedString(value, 'expireAt');
  const match = ISO_8601_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 date string or Date.');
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
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 calendar date.');
  }

  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      throw new KashierConfigError('Invalid expireAt: time component is out of range.');
    }
  }

  if (match[9] !== undefined && match[10] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new KashierConfigError('Invalid expireAt: timezone offset is out of range.');
    }
  }

  if (Number.isNaN(Date.parse(trimmed))) {
    throw new KashierConfigError('Invalid expireAt: must be a valid ISO 8601 date string or Date.');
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

function serializeCreateSessionBody<TAgreement extends SessionAgreementBase>(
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

  const expireAt = serializeExpireAt(params.expireAt);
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

  if (params.agreement !== undefined) {
    body.agreement = params.agreement;
  }

  return body;
}

function serializeListQuery(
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

/**
 * Internal factory constructing the frozen `SessionsResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`).
 * Never re-exported from `src/index.ts`.
 */
export function createSessionsResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): SessionsResource {
  const secrets: readonly string[] =
    credentials.transferApiKey !== undefined
      ? [credentials.secretKey, credentials.paymentApiKey, credentials.transferApiKey]
      : [credentials.secretKey, credentials.paymentApiKey];

  const create = async <TAgreement extends SessionAgreementBase = SessionAgreementBase>(
    params: CreatePaymentSessionParams<TAgreement>,
    options?: RequestOptions,
  ): Promise<PaymentSession> => {
    const body = serializeCreateSessionBody(params, credentials.merchantId);
    return http.request<PaymentSession>({
      method: 'POST',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretAndApiKey',
      body,
      options,
    });
  };

  const list = async (
    params?: ListPaymentSessionsParams,
    options?: RequestOptions,
  ): Promise<PaymentSessionListResponse> => {
    const query = serializeListQuery(params);
    return http.request<PaymentSessionListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretKey',
      query,
      options,
    });
  };

  const getStatus = async (
    sessionId: string,
    options?: RequestOptions,
  ): Promise<PaymentSessionDetails> => {
    const trimmedSessionId = requireTrimmedString(sessionId, 'sessionId');
    if (trimmedSessionId === '.' || trimmedSessionId === '..') {
      throw new KashierConfigError(
        'Invalid sessionId: path traversal segments "." and ".." are not allowed.',
      );
    }
    const path = `/v3/payment/sessions/${encodeURIComponent(trimmedSessionId)}/payment`;
    const response = await http.request<unknown>({
      method: 'GET',
      host: 'api',
      path,
      auth: 'secretKey',
      options,
    });

    if (!isPlainRecord(response) || !isPlainRecord(response.data)) {
      throw new KashierApiError(
        'Malformed payment session status response: expected a JSON object with a plain object "data" property.',
        {
          httpStatus: 200,
          endpoint: `GET ${path}`,
          rawBody: redactObject(response, secrets),
        },
      );
    }

    return response.data as unknown as PaymentSessionDetails;
  };

  const verifyRedirectSignatureBound = (input: RedirectCallbackInput): Promise<boolean> =>
    verifyRedirectSignature(input, credentials.paymentApiKey);

  const parseRedirectParamsBound = (
    input: RedirectCallbackInput,
  ): Promise<VerifiedRedirectParams> => parseRedirectParams(input, credentials.paymentApiKey);

  return Object.freeze<SessionsResource>({
    create,
    list,
    getStatus,
    verifyRedirectSignature: verifyRedirectSignatureBound,
    parseRedirectParams: parseRedirectParamsBound,
  });
}
