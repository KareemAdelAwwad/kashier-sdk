import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import type {
  CreateCardTokenParams,
  CreateCardTokenResult,
  CustomerCardTokenDetails,
  CustomerSavedCardsResponse,
  DeleteCustomerTokenResponse,
  GetCustomerTokenParams,
  TokensResource,
} from './types';
import {
  serializeCreateCardTokenRequest,
  validateCustomerReference,
  validateGetCustomerTokenParams,
  validateTokenPathSegment,
} from './validation';

export type CustomerTokenOps = Pick<
  TokensResource,
  'listByCustomer' | 'get' | 'deleteByCustomer' | 'create'
>;

/**
 * Internal factory wiring the 4 customer-scoped `fep` `/v3/cards/*` endpoints
 * with `Kashier-Hash` tokenization authentication (`OQ-2`).
 */
export function createCustomerTokenOps(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): CustomerTokenOps {
  const listByCustomer = async (
    customerReference: string,
    options?: RequestOptions,
  ): Promise<CustomerSavedCardsResponse> => {
    const trimmedRef = validateCustomerReference(customerReference);
    return http.request<CustomerSavedCardsResponse>({
      method: 'GET',
      host: 'fep',
      path: '/v3/cards/customer',
      auth: 'kashierHash',
      hash: {
        kind: 'tokenization',
        customerReference: trimmedRef,
      },
      query: {
        merchantId: credentials.merchantId,
        customerReference: trimmedRef,
      },
      options,
    });
  };

  const get = async (
    token: string,
    params: GetCustomerTokenParams,
    options?: RequestOptions,
  ): Promise<CustomerCardTokenDetails> => {
    const trimmedToken = validateTokenPathSegment(token);
    const { customerReference } = validateGetCustomerTokenParams(params);
    return http.request<CustomerCardTokenDetails>({
      method: 'GET',
      host: 'fep',
      path: `/v3/cards/tokens/${encodeURIComponent(trimmedToken)}`,
      auth: 'kashierHash',
      hash: {
        kind: 'tokenization',
        customerReference,
      },
      query: {
        merchantId: credentials.merchantId,
        customerReference,
      },
      options,
    });
  };

  const deleteByCustomer = async (
    token: string,
    customerReference: string,
    options?: RequestOptions,
  ): Promise<DeleteCustomerTokenResponse> => {
    const trimmedToken = validateTokenPathSegment(token);
    const trimmedRef = validateCustomerReference(customerReference);
    return http.request<DeleteCustomerTokenResponse>({
      method: 'DELETE',
      host: 'fep',
      path: `/v3/cards/tokens/${encodeURIComponent(trimmedToken)}`,
      auth: 'kashierHash',
      hash: {
        kind: 'tokenization',
        customerReference: trimmedRef,
      },
      query: {
        merchantId: credentials.merchantId,
        customerReference: trimmedRef,
      },
      options,
    });
  };

  const create = async (
    params: CreateCardTokenParams,
    options?: RequestOptions,
  ): Promise<CreateCardTokenResult> => {
    const { customerReference, body, extraSecrets } = serializeCreateCardTokenRequest(
      params,
      credentials.merchantId,
    );
    return http.request<CreateCardTokenResult>({
      method: 'POST',
      host: 'fep',
      path: '/v3/cards/tokens',
      auth: 'kashierHash',
      hash: {
        kind: 'tokenization',
        customerReference,
      },
      body,
      extraSecrets,
      options,
    });
  };

  return {
    listByCustomer,
    get,
    deleteByCustomer,
    create,
  };
}
