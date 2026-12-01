import type { HttpClient } from '../../core/http';
import type { MerchantCredentials } from '../../core/types';
import { createCustomerTokenOps } from './customer';
import { createMerchantTokenOps } from './merchant';
import type { TokensResource } from './types';

export type {
  CardBrand,
  CreateCardTokenParams,
  CreateCardTokenResult,
  CreatedCardToken,
  CreatedCardTokenAgreement,
  CustomerCardTokenDetails,
  CustomerSavedCard,
  CustomerSavedCardsResponse,
  CustomerSavedPaymentMethod,
  DeleteCustomerTokenResponse,
  DeleteMerchantTokenResponse,
  ExportMerchantTokensResult,
  GetCustomerTokenParams,
  ListMerchantTokensParams,
  MerchantTokenListResponse,
  MerchantTokenPagination,
  MerchantTokenSortType,
  SavedCardToken,
  TokenAgreementType,
  TokenCardExpiry,
  TokenLocalizedMessage,
  TokensResource,
} from './types';
export { CARD_BRANDS } from './types';

/**
 * Internal factory constructing the frozen `TokensResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`, `AD-29`).
 * Never re-exported from `src/index.ts`.
 */
export function createTokensResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): TokensResource {
  const customerOps = createCustomerTokenOps(http, credentials);
  const merchantOps = createMerchantTokenOps(http);

  return Object.freeze<TokensResource>({
    listByCustomer: customerOps.listByCustomer,
    get: customerOps.get,
    deleteByCustomer: customerOps.deleteByCustomer,
    create: customerOps.create,
    list: merchantOps.list,
    export: merchantOps.export,
    delete: merchantOps.delete,
  });
}
