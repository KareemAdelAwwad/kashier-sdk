import type { HttpClient } from '../../core/http';
import type { MerchantCredentials } from '../../core/types';
import { createCustomerTokenOps } from './customer';
import { createMerchantTokenOps } from './merchant';
import { getTokenChargeOutcome, isMeezaNotAllowed } from './outcomes';
import { createPayWithTokenOp } from './pay';
import type { TokensResource } from './types';

export { getTokenChargeOutcome, isMeezaNotAllowed } from './outcomes';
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
  PayWithTokenAuthentication,
  PayWithTokenBaseParams,
  PayWithTokenCardSummary,
  PayWithTokenCitParams,
  PayWithTokenConnectedAccount,
  PayWithTokenCustomerParams,
  PayWithTokenInstallments,
  PayWithTokenMotoParams,
  PayWithTokenOrderParams,
  PayWithTokenOrderResponse,
  PayWithTokenParams,
  PayWithTokenReconciliationParams,
  PayWithTokenRecurringParams,
  PayWithTokenResult,
  RecurringChargeInteractionSource,
  SavedCardToken,
  TokenAgreementType,
  TokenCardExpiry,
  TokenChargeAssessment,
  TokenChargeErrorCode,
  TokenChargeOutcome,
  TokenChargeOutcomeInput,
  TokenLocalizedMessage,
  TokensResource,
} from './types';
export {
  CARD_BRANDS,
  RECURRING_INTERACTION_SOURCES,
  TOKEN_CHARGE_ERROR_CODES,
  TOKEN_CHARGE_OUTCOMES,
} from './types';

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
  const payOp = createPayWithTokenOp(http, credentials);

  return Object.freeze<TokensResource>({
    listByCustomer: customerOps.listByCustomer,
    get: customerOps.get,
    deleteByCustomer: customerOps.deleteByCustomer,
    create: customerOps.create,
    list: merchantOps.list,
    export: merchantOps.export,
    delete: merchantOps.delete,
    charge: payOp.charge,
    getChargeOutcome: getTokenChargeOutcome,
    isMeezaNotAllowed,
  });
}
