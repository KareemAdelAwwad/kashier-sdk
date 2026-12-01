import type { HttpClient } from '../../core/http';
import type { MerchantCredentials, RequestOptions } from '../../core/types';
import { getMinimumInstallmentAmount, normalizeInstallmentBank } from './helpers';
import type {
  BankConstantsResponse,
  CalculatePaymentFeesParams,
  CityConstant,
  CountryConstant,
  DiscountListResponse,
  ExchangeRateParams,
  ExchangeRateResponse,
  IndustryConstant,
  InstallmentBanksParams,
  InstallmentBanksResponse,
  InstallmentPlansParams,
  InstallmentPlansResponse,
  PaymentFeeCalculation,
  PaymentMethodDefinitions,
  ReferenceResource,
} from './types';
import {
  serializeCalculateFeesQuery,
  serializeExchangeRateQuery,
  serializeInstallmentBanksQuery,
  serializeInstallmentPlansQuery,
} from './validation';

export { getMinimumInstallmentAmount, normalizeInstallmentBank } from './helpers';
export type {
  BankConstantLong,
  BankConstantShort,
  BankConstantsResponse,
  CalculatePaymentFeesParams,
  CityConstant,
  CountryConstant,
  DiscountCampaign,
  DiscountListResponse,
  ExchangeRateParams,
  ExchangeRateResponse,
  FeeInteractionSource,
  IndustryConstant,
  IndustrySector,
  InstallmentBank,
  InstallmentBankPlanGroup,
  InstallmentBanksParams,
  InstallmentBanksResponse,
  InstallmentPlanItem,
  InstallmentPlansBaseParams,
  InstallmentPlansByCardBinParams,
  InstallmentPlansByFiIdParams,
  InstallmentPlansParams,
  InstallmentPlansResponse,
  NormalizedInstallmentBank,
  PaymentFeeCalculation,
  PaymentMethodDefinitions,
  ReferenceResource,
} from './types';
export { FEE_INTERACTION_SOURCES } from './types';

/**
 * Internal factory constructing the frozen `ReferenceResource` bound to a single
 * `Kashier` instance's private `HttpClient` and `MerchantCredentials` (`AD-16`, `AD-38`, `AD-39`).
 * Never re-exported from `src/index.ts`.
 */
export function createReferenceResource(
  http: HttpClient,
  credentials: Readonly<MerchantCredentials>,
): ReferenceResource {
  const listBanks = async (options?: RequestOptions): Promise<BankConstantsResponse> =>
    http.request<BankConstantsResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/constants/banks',
      auth: 'none',
      responseType: 'json',
      options,
    });

  const listCities = async (options?: RequestOptions): Promise<readonly CityConstant[]> =>
    http.request<readonly CityConstant[]>({
      method: 'GET',
      host: 'api',
      path: '/v2/constants/cities',
      auth: 'none',
      responseType: 'json',
      options,
    });

  const listCountries = async (options?: RequestOptions): Promise<readonly CountryConstant[]> =>
    http.request<readonly CountryConstant[]>({
      method: 'GET',
      host: 'api',
      path: '/v2/constants/countries',
      auth: 'none',
      responseType: 'json',
      options,
    });

  const listIndustries = async (options?: RequestOptions): Promise<readonly IndustryConstant[]> =>
    http.request<readonly IndustryConstant[]>({
      method: 'GET',
      host: 'api',
      path: '/v2/constants/industries',
      auth: 'none',
      responseType: 'json',
      options,
    });

  const getPaymentMethodDefinitions = async (
    options?: RequestOptions,
  ): Promise<PaymentMethodDefinitions> =>
    http.request<PaymentMethodDefinitions>({
      method: 'GET',
      host: 'api',
      path: '/v2/constants/payment-method-definition',
      auth: 'none',
      responseType: 'json',
      options,
    });

  const calculateFees = async (
    params: CalculatePaymentFeesParams,
    options?: RequestOptions,
  ): Promise<PaymentFeeCalculation> => {
    const query = serializeCalculateFeesQuery(params);
    return http.request<PaymentFeeCalculation>({
      method: 'GET',
      host: 'api',
      path: '/v2/payment-fees/calculate',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const listDiscounts = async (options?: RequestOptions): Promise<DiscountListResponse> =>
    http.request<DiscountListResponse>({
      method: 'GET',
      host: 'api',
      path: '/v2/discounts',
      auth: 'secretKey',
      responseType: 'json',
      options,
    });

  const getExchangeRate = async (
    params?: ExchangeRateParams,
    options?: RequestOptions,
  ): Promise<ExchangeRateResponse> => {
    const query = serializeExchangeRateQuery(params);
    return http.request<ExchangeRateResponse>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/exchange-rate',
      auth: 'secretKey',
      responseType: 'json',
      query,
      options,
    });
  };

  const getInstallmentBanks = async (
    params: InstallmentBanksParams,
    options?: RequestOptions,
  ): Promise<InstallmentBanksResponse> => {
    const query = serializeInstallmentBanksQuery(params, credentials.merchantId);
    return http.request<InstallmentBanksResponse>({
      method: 'GET',
      host: 'api',
      path: '/merchant/installments/banks/plans',
      auth: 'none',
      responseType: 'json',
      query,
      options,
    });
  };

  const getInstallmentPlans = async (
    params: InstallmentPlansParams,
    options?: RequestOptions,
  ): Promise<InstallmentPlansResponse> => {
    const query = serializeInstallmentPlansQuery(params, credentials.merchantId);
    return http.request<InstallmentPlansResponse>({
      method: 'GET',
      host: 'api',
      path: '/merchant/installments/plans',
      auth: 'none',
      responseType: 'json',
      query,
      options,
    });
  };

  return Object.freeze<ReferenceResource>({
    listBanks,
    listCities,
    listCountries,
    listIndustries,
    getPaymentMethodDefinitions,
    calculateFees,
    listDiscounts,
    getExchangeRate,
    getInstallmentBanks,
    getInstallmentPlans,
    getMinimumInstallmentAmount,
    normalizeInstallmentBank,
  });
}
