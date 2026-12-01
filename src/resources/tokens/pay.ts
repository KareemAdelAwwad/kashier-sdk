import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import type { PayWithTokenParams, PayWithTokenResult, TokensResource } from './types';
import { serializePayWithTokenRequest } from './validation';

export type PayWithTokenOp = Pick<TokensResource, 'charge'>;

/**
 * Internal factory wiring `POST fep/v3/orders` (`client.tokens.charge`) with
 * `Kashier-Hash` order signing, `0` default retries, and HTTP `200` business-outcome
 * passthrough (`AD-32`). Never exported from `src/index.ts`.
 */
export function createPayWithTokenOp(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): PayWithTokenOp {
  const charge = async (
    params: PayWithTokenParams,
    options?: RequestOptions,
  ): Promise<PayWithTokenResult> => {
    const { body, hash } = serializePayWithTokenRequest(params, credentials.merchantId);
    return http.request<PayWithTokenResult>({
      method: 'POST',
      host: 'fep',
      path: '/v3/orders',
      auth: 'kashierHash',
      hash,
      body,
      options,
    });
  };

  return { charge };
}
