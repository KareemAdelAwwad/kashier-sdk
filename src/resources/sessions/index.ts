import {
  isPlainRecord,
  KashierApiError,
  KashierConfigError,
  redactObject,
} from '../../core/errors';
import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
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
  SessionAgreement,
  SessionAgreementBase,
  SessionsResource,
} from './types';
import { requireTrimmedString, serializeCreateSessionBody, serializeListQuery } from './validation';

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
  SessionAgreement,
  SessionAgreementAmountVariability,
  SessionAgreementBase,
  SessionAgreementFrequency,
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

  const create = async <TAgreement extends SessionAgreementBase = SessionAgreement>(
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
