import type { HttpClient } from '../../core/http';
import type { BinaryResponse, RequestOptions } from '../../core/types';
import type {
  DeleteMerchantTokenResponse,
  ExportMerchantTokensResult,
  ListMerchantTokensParams,
  MerchantTokenListResponse,
  TokensResource,
} from './types';
import { serializeListMerchantTokensQuery, validateTokenPathSegment } from './validation';

export type MerchantTokenOps = Pick<TokensResource, 'list' | 'export' | 'delete'>;

/**
 * Internal factory wiring the 3 merchant-admin `api` `/v3/payment/tokenization/tokens*`
 * governance endpoints with raw `secretKey` authentication and binary export (`AD-31`).
 */
export function createMerchantTokenOps(http: HttpClient): MerchantTokenOps {
  const list = async (
    params?: ListMerchantTokensParams,
    options?: RequestOptions,
  ): Promise<MerchantTokenListResponse> => {
    const query = serializeListMerchantTokensQuery(params);
    return http.request<MerchantTokenListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/tokenization/tokens',
      auth: 'secretKey',
      query,
      options,
    });
  };

  const exportTokens = async (options?: RequestOptions): Promise<ExportMerchantTokensResult> => {
    const binary = await http.request<BinaryResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/tokenization/tokens/export',
      auth: 'secretKey',
      responseType: 'binary',
      options,
    });
    return {
      data: binary.data,
      contentType: binary.contentType,
      contentDisposition: binary.contentDisposition,
    };
  };

  const deleteToken = async (
    token: string,
    options?: RequestOptions,
  ): Promise<DeleteMerchantTokenResponse> => {
    const trimmedToken = validateTokenPathSegment(token);
    return http.request<DeleteMerchantTokenResponse>({
      method: 'DELETE',
      host: 'api',
      path: `/v3/payment/tokenization/tokens/${encodeURIComponent(trimmedToken)}`,
      auth: 'secretKey',
      options,
    });
  };

  return {
    list,
    export: exportTokens,
    delete: deleteToken,
  };
}
