import { KashierApiError, KashierConfigError, redactObject } from '../../core/errors';
import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import {
  getPayoutFinalityStatus,
  isPayoutFinal,
  parsePaymentWebhook,
  parsePayoutWebhook,
  parseWebhook,
  verifyPaymentWebhook,
  verifyPayoutWebhook,
  verifyWebhook,
} from '../../webhooks';
import type {
  PaymentWebhookEvent,
  PayoutWebhookEvent,
  VerifiedWebhookEvent,
  VerifyPaymentWebhookOptions,
  VerifyPayoutWebhookOptions,
  VerifyWebhookOptions,
  WebhookVerificationInput,
} from '../../webhooks/types';
import type {
  CreateWebhookParams,
  DeleteWebhookResponse,
  ResendWebhookRecordResponse,
  TestWebhookParams,
  TestWebhookResponse,
  UpdateWebhookParams,
  Webhook,
  WebhookDeliveryRecordsResponse,
  WebhookEventCatalogEntry,
  WebhooksResource,
} from './types';
import {
  requirePathId,
  serializeCreateWebhookBody,
  serializeTestWebhookBody,
  serializeUpdateWebhookBody,
} from './validation';

export type {
  CreateWebhookParams,
  DeleteWebhookResponse,
  ResendWebhookRecordResponse,
  TestWebhookParams,
  TestWebhookResponse,
  UpdateWebhookParams,
  Webhook,
  WebhookDeliveryAttemptResponse,
  WebhookDeliveryRecord,
  WebhookDeliveryRecordsResponse,
  WebhookDeliveryStatus,
  WebhookEventCatalogEntry,
  WebhooksResource,
} from './types';

/**
 * Internal factory constructing the frozen `WebhooksResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`, `AD-24`).
 * Never re-exported from `src/index.ts`.
 */
export function createWebhooksResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): WebhooksResource {
  const secrets: readonly string[] =
    credentials.transferApiKey !== undefined
      ? [credentials.secretKey, credentials.paymentApiKey, credentials.transferApiKey]
      : [credentials.secretKey, credentials.paymentApiKey];

  const list = async (options?: RequestOptions): Promise<readonly Webhook[]> => {
    const response = await http.request<unknown>({
      method: 'GET',
      host: 'api',
      path: '/v2/webhooks',
      auth: 'secretKey',
      responseType: 'json',
      options,
    });

    if (!Array.isArray(response)) {
      throw new KashierApiError('Malformed webhooks list response: expected a JSON array.', {
        httpStatus: 200,
        endpoint: 'GET /v2/webhooks',
        rawBody: redactObject(response, secrets),
      });
    }

    return response as readonly Webhook[];
  };

  const create = async (
    params: CreateWebhookParams,
    options?: RequestOptions,
  ): Promise<Webhook> => {
    const body = serializeCreateWebhookBody(params, credentials.mode);
    return http.request<Webhook>({
      method: 'POST',
      host: 'api',
      path: '/v2/webhooks',
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const listEvents = async (
    options?: RequestOptions,
  ): Promise<readonly WebhookEventCatalogEntry[]> => {
    const response = await http.request<unknown>({
      method: 'GET',
      host: 'api',
      path: '/v2/webhooks/events',
      auth: 'secretKey',
      responseType: 'json',
      options,
    });

    if (!Array.isArray(response)) {
      throw new KashierApiError(
        'Malformed webhook events catalog response: expected a JSON array.',
        {
          httpStatus: 200,
          endpoint: 'GET /v2/webhooks/events',
          rawBody: redactObject(response, secrets),
        },
      );
    }

    return response as readonly WebhookEventCatalogEntry[];
  };

  const update = async (
    webhookId: string,
    params: UpdateWebhookParams,
    options?: RequestOptions,
  ): Promise<Webhook> => {
    const trimmedId = requirePathId(webhookId, 'webhookId');
    const body = serializeUpdateWebhookBody(params);
    return http.request<Webhook>({
      method: 'PUT',
      host: 'api',
      path: `/v2/webhooks/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const deleteWebhook = async (
    webhookId: string,
    options?: RequestOptions,
  ): Promise<DeleteWebhookResponse> => {
    const trimmedId = requirePathId(webhookId, 'webhookId');
    return http.request<DeleteWebhookResponse>({
      method: 'DELETE',
      host: 'api',
      path: `/v2/webhooks/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const listTransactionRecords = async (
    transactionId: string,
    options?: RequestOptions,
  ): Promise<WebhookDeliveryRecordsResponse> => {
    const trimmedId = requirePathId(transactionId, 'transactionId');
    return http.request<WebhookDeliveryRecordsResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/webhooks/records/transaction/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const listTransferRecords = async (
    transferId: string,
    options?: RequestOptions,
  ): Promise<WebhookDeliveryRecordsResponse> => {
    const trimmedId = requirePathId(transferId, 'transferId');
    return http.request<WebhookDeliveryRecordsResponse>({
      method: 'GET',
      host: 'api',
      path: `/v2/webhooks/records/transfer/${encodeURIComponent(trimmedId)}`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const resendRecord = async (
    recordId: string,
    options?: RequestOptions,
  ): Promise<ResendWebhookRecordResponse> => {
    const trimmedId = requirePathId(recordId, 'recordId');
    return http.request<ResendWebhookRecordResponse>({
      method: 'POST',
      host: 'api',
      path: `/v2/webhooks/records/${encodeURIComponent(trimmedId)}/resend`,
      auth: 'secretKey',
      responseType: 'json',
      options,
    });
  };

  const test = async (
    webhookId: string,
    params?: TestWebhookParams,
    options?: RequestOptions,
  ): Promise<TestWebhookResponse> => {
    const trimmedId = requirePathId(webhookId, 'webhookId');
    const body = serializeTestWebhookBody(params);
    return http.request<TestWebhookResponse>({
      method: 'POST',
      host: 'api',
      path: `/v2/webhooks/${encodeURIComponent(trimmedId)}/test`,
      auth: 'secretKey',
      responseType: 'json',
      body,
      options,
    });
  };

  const verifyPayment = (
    input: WebhookVerificationInput,
    options?: VerifyPaymentWebhookOptions,
  ): Promise<boolean> => verifyPaymentWebhook(input, credentials.paymentApiKey, options);

  const parsePayment = (
    input: WebhookVerificationInput,
    options?: VerifyPaymentWebhookOptions,
  ): Promise<PaymentWebhookEvent> => parsePaymentWebhook(input, credentials.paymentApiKey, options);

  const verifyPayout = (
    input: WebhookVerificationInput,
    options?: VerifyPayoutWebhookOptions,
  ): Promise<boolean> => {
    if (credentials.transferApiKey === undefined) {
      return Promise.resolve(false);
    }
    return verifyPayoutWebhook(input, credentials.transferApiKey, options);
  };

  const parsePayout = async (
    input: WebhookVerificationInput,
    options?: VerifyPayoutWebhookOptions,
  ): Promise<PayoutWebhookEvent> => {
    if (credentials.transferApiKey === undefined) {
      throw new KashierConfigError(
        'Cannot verify payout webhook: transferApiKey is not configured on this Kashier client.',
      );
    }
    return parsePayoutWebhook(input, credentials.transferApiKey, options);
  };

  const verify = (
    input: WebhookVerificationInput,
    options?: VerifyWebhookOptions,
  ): Promise<boolean> =>
    verifyWebhook(
      input,
      {
        paymentApiKey: credentials.paymentApiKey,
        transferApiKey: credentials.transferApiKey,
      },
      options,
    );

  const verifyAndParse = (
    input: WebhookVerificationInput,
    options?: VerifyWebhookOptions,
  ): Promise<VerifiedWebhookEvent> =>
    parseWebhook(
      input,
      {
        paymentApiKey: credentials.paymentApiKey,
        transferApiKey: credentials.transferApiKey,
      },
      options,
    );

  return Object.freeze<WebhooksResource>({
    list,
    create,
    listEvents,
    update,
    delete: deleteWebhook,
    listTransactionRecords,
    listTransferRecords,
    resendRecord,
    test,
    verifyPayment,
    parsePayment,
    verifyPayout,
    parsePayout,
    verify,
    verifyAndParse,
    getPayoutFinalityStatus,
    isPayoutFinal,
  });
}
