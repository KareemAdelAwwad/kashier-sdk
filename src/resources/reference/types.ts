import type { RequestOptions } from '../../core/types';

/**
 * Supported payment interaction sources for Kashier fee calculation (`GET /v2/payment-fees/calculate`).
 */
export const FEE_INTERACTION_SOURCES = Object.freeze(['POS', 'ECOMMERCE'] as const);

/**
 * Payment interaction source accepted by `client.reference.calculateFees()`.
 */
export type FeeInteractionSource = (typeof FEE_INTERACTION_SOURCES)[number];

/**
 * Short bank catalog entry returned by `GET /v2/constants/banks` (`bankNames` array).
 */
export interface BankConstantShort {
  readonly ar?: string | undefined;
  readonly en?: string | undefined;
  readonly Abbreviation?: string | undefined;
  readonly code?: string | undefined;
  readonly name?: string | undefined;
  readonly arName?: string | undefined;
  readonly enName?: string | undefined;
  readonly bankCode?: string | undefined;
  readonly swiftCode?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Detailed bank branch catalog entry returned by `GET /v2/constants/banks` (`banks` array).
 */
export interface BankConstantLong {
  readonly 'Bank Name'?: string | undefined;
  readonly 'Arabic Bank Name'?: string | undefined;
  readonly Abbreviation?: string | undefined;
  readonly 'Arabic Branch Name'?: string | undefined;
  readonly 'English Branch Name'?: string | undefined;
  readonly 'Branch Code'?: number | string | undefined;
  readonly _id?: string | undefined;
  readonly code?: string | undefined;
  readonly name?: string | undefined;
  readonly arName?: string | undefined;
  readonly enName?: string | undefined;
  readonly bankCode?: string | undefined;
  readonly swiftCode?: string | undefined;
  readonly country?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Response payload returned by `GET /v2/constants/banks`.
 */
export interface BankConstantsResponse {
  readonly bankNames?: readonly BankConstantShort[] | undefined;
  readonly short?: readonly BankConstantShort[] | undefined;
  readonly long?: readonly BankConstantLong[] | undefined;
  readonly banks?: readonly BankConstantLong[] | undefined;
  readonly data?: readonly BankConstantLong[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * City catalog entry returned by `GET /v2/constants/cities`.
 */
export interface CityConstant {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly governorate_id?: string | undefined;
  readonly city_name_ar?: string | undefined;
  readonly city_name_en?: string | undefined;
  readonly value?: string | undefined;
  readonly name?: string | undefined;
  readonly enName?: string | undefined;
  readonly arName?: string | undefined;
  readonly code?: string | undefined;
  readonly countryCode?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Country catalog entry returned by `GET /v2/constants/countries`.
 */
export interface CountryConstant {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly abbreviation2?: string | undefined;
  readonly abbreviation3?: string | undefined;
  readonly flag?: string | undefined;
  readonly phone?: string | undefined;
  readonly name?: string | undefined;
  readonly enName?: string | undefined;
  readonly arName?: string | undefined;
  readonly code?: string | undefined;
  readonly isoCode?: string | undefined;
  readonly dialCode?: string | undefined;
  readonly currency?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Sub-sector entry nested inside an industry catalog item returned by `GET /v2/constants/industries`.
 */
export interface IndustrySector {
  readonly _id?: string | undefined;
  readonly id?: string | number | undefined;
  readonly ar?: string | undefined;
  readonly en?: string | undefined;
  readonly value?: string | undefined;
  readonly name?: string | undefined;
  readonly enName?: string | undefined;
  readonly arName?: string | undefined;
  readonly code?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Industry catalog entry returned by `GET /v2/constants/industries`.
 */
export interface IndustryConstant {
  readonly _id?: string | undefined;
  readonly id?: string | number | undefined;
  readonly ar?: string | undefined;
  readonly en?: string | undefined;
  readonly name?: string | undefined;
  readonly enName?: string | undefined;
  readonly arName?: string | undefined;
  readonly code?: string | undefined;
  readonly sectors?: readonly IndustrySector[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Payment method definition catalog returned by `GET /v2/constants/payment-method-definition`.
 */
export type PaymentMethodDefinitions = Readonly<Record<string, unknown>>;

/**
 * Query parameters for `GET /v2/payment-fees/calculate`.
 */
export interface CalculatePaymentFeesParams {
  /** Positive transaction amount (finite number or decimal string, serialized as a trimmed string query parameter). */
  readonly amount: number | string;
  /** Payment interaction source (`'POS'` or `'ECOMMERCE'`). */
  readonly interactionSource: FeeInteractionSource;
  /** Optional fee calculation API version identifier. */
  readonly apiVersion?: string | undefined;
}

/**
 * Fee calculation result returned by `GET /v2/payment-fees/calculate`.
 */
export interface PaymentFeeCalculation {
  readonly amount?: number | string | undefined;
  readonly originalAmount?: number | string | undefined;
  readonly totalAmount?: number | string | undefined;
  readonly fees?: number | string | undefined;
  readonly merchantFees?: number | string | undefined;
  readonly customerFees?: number | string | undefined;
  readonly vat?: number | string | undefined;
  readonly currency?: string | undefined;
  readonly interactionSource?: FeeInteractionSource | (string & {}) | undefined;
  readonly [key: string]: unknown;
}

/**
 * Merchant discount campaign returned by `GET /v2/discounts`.
 */
export interface DiscountCampaign {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly code?: string | undefined;
  readonly description?: string | undefined;
  readonly discountType?: string | undefined;
  readonly discountValue?: number | undefined;
  readonly percentage?: number | undefined;
  readonly maxDiscountAmount?: number | undefined;
  readonly minOrderAmount?: number | undefined;
  readonly currency?: string | undefined;
  readonly isActive?: boolean | undefined;
  readonly startDate?: string | undefined;
  readonly endDate?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Response envelope returned by `GET /v2/discounts`.
 */
export interface DiscountListResponse {
  readonly data: readonly DiscountCampaign[];
  readonly message?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Optional currency pair query parameters for `GET /v3/payment/exchange-rate`.
 */
export interface ExchangeRateParams {
  /** Optional 3-letter ISO 4217 base currency code (trimmed and uppercased, e.g. `'USD'`). */
  readonly from?: string | undefined;
  /** Optional 3-letter ISO 4217 target currency code (trimmed and uppercased, e.g. `'EGP'`). */
  readonly to?: string | undefined;
}

/**
 * Unwrapped HTTP `200` payload returned by `GET /v3/payment/exchange-rate`.
 */
export interface ExchangeRateResponse {
  readonly success: boolean;
  readonly timestamp: number;
  readonly base: string;
  readonly date: string;
  readonly rates: Readonly<Record<string, number>>;
}

/**
 * Query parameters for Step 1 installment bank discovery (`GET /merchant/installments/banks/plans`).
 */
export interface InstallmentBanksParams {
  /** Positive transaction amount (finite number or decimal string, serialized as a trimmed string query parameter). */
  readonly amount: number | string;
  /** Optional merchant ID override; auto-injected from the client's `merchantId` when omitted. */
  readonly mid?: string | undefined;
  /** Optional Kashier client type filter. */
  readonly clientType?: string | undefined;
}

/**
 * Raw installment plan entry returned by `GET /merchant/installments/plans` (preserving exact Kashier spaced wire keys).
 */
export interface InstallmentPlanItem {
  readonly 'Merchant Plan ID'?: string | undefined;
  readonly 'Installment amount per month'?: number | string | undefined;
  readonly 'Supported BINs'?: readonly string[] | undefined;
  readonly 'Number of installments'?: number | undefined;
  readonly 'Interest rate'?: number | string | undefined;
  readonly 'Admin fees'?: number | string | undefined;
  readonly 'Total amount'?: number | string | undefined;
  readonly 'Plan ID'?: string | undefined;
  readonly tenure?: number | undefined;
  readonly monthlyInstallment?: number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw installment bank entry returned by `GET /merchant/installments/banks/plans`.
 * Preserves Kashier's exact wire typos (`minimunInstallmentAmount`, `banknSystemID`).
 * Use `getMinimumInstallmentAmount()` or `normalizeInstallmentBank()` for ergonomic access.
 */
export interface InstallmentBank {
  readonly _id?: string | undefined;
  readonly id?: string | undefined;
  readonly fiId?: string | undefined;
  readonly bankName?: string | undefined;
  readonly bankLogo?: string | undefined;
  readonly arName?: string | undefined;
  readonly enName?: string | undefined;
  /** Raw Kashier wire typo (`minimunInstallmentAmount`, missing second `m`). */
  readonly minimunInstallmentAmount?: number | undefined;
  /** Raw Kashier wire typo (`banknSystemID`, extra `n`). */
  readonly banknSystemID?: string | undefined;
  readonly isActive?: boolean | undefined;
  readonly plans?: readonly InstallmentPlanItem[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Response payload returned by `GET /merchant/installments/banks/plans`.
 */
export interface InstallmentBanksResponse {
  readonly status?: string | undefined;
  readonly message?: string | undefined;
  readonly body?: readonly InstallmentBank[] | undefined;
  readonly data?: readonly InstallmentBank[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Shared fields for Step 2 installment plan lookup (`GET /merchant/installments/plans`).
 */
export interface InstallmentPlansBaseParams {
  /** Positive transaction amount (finite number or decimal string, serialized as a trimmed string query parameter). */
  readonly amount: number | string;
  /** Currency code; defaults to `'EGP'`. Kashier bank installments only support `'EGP'`. */
  readonly currency?: 'EGP' | undefined;
  /** Optional merchant ID override; auto-injected from the client's `merchantId` when omitted. */
  readonly mid?: string | undefined;
  /** Optional Kashier client type filter. */
  readonly clientType?: string | undefined;
}

/**
 * Step 2 installment plan lookup filtered by financial institution ID (`fiId`).
 */
export interface InstallmentPlansByFiIdParams extends InstallmentPlansBaseParams {
  /** Financial institution ID (mutually exclusive with `cardBin`). */
  readonly fiId: string;
  readonly cardBin?: undefined;
}

/**
 * Step 2 installment plan lookup filtered by card BIN (`cardBin`).
 */
export interface InstallmentPlansByCardBinParams extends InstallmentPlansBaseParams {
  /** Card BIN prefix (mutually exclusive with `fiId`). */
  readonly cardBin: string;
  readonly fiId?: undefined;
}

/**
 * Discriminated query parameters for `GET /merchant/installments/plans` requiring exactly one of `fiId` or `cardBin`.
 */
export type InstallmentPlansParams = InstallmentPlansByFiIdParams | InstallmentPlansByCardBinParams;

/**
 * Raw bank plan group returned by `GET /merchant/installments/plans` (preserving exact Kashier spaced wire keys).
 */
export interface InstallmentBankPlanGroup {
  readonly fiId?: string | undefined;
  readonly bankName?: string | undefined;
  readonly bankLogo?: string | undefined;
  /** Raw Kashier Step-2 spaced wire key. Use `getMinimumInstallmentAmount()` for ergonomic access. */
  readonly 'Minimum installment amount'?: number | undefined;
  /** Raw Kashier Step-2 spaced wire key. */
  readonly 'Bank system ID'?: string | undefined;
  readonly 'Supported BINs'?: readonly string[] | undefined;
  readonly plans?: readonly InstallmentPlanItem[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Response payload returned by `GET /merchant/installments/plans`.
 */
export interface InstallmentPlansResponse {
  readonly status?: string | undefined;
  readonly message?: string | undefined;
  readonly body?: readonly InstallmentBankPlanGroup[] | undefined;
  readonly data?: readonly InstallmentBankPlanGroup[] | undefined;
  readonly [key: string]: unknown;
}

/**
 * Ergonomic view returned by `normalizeInstallmentBank()` mapping raw wire typos
 * (`minimunInstallmentAmount`, `banknSystemID`) to clean camelCase properties without mutating the input.
 */
export interface NormalizedInstallmentBank extends InstallmentBank {
  /** Finite minimum installment amount mapped from raw `minimunInstallmentAmount`. */
  readonly minimumInstallmentAmount?: number | undefined;
  /** Bank system identifier mapped from raw `banknSystemID`. */
  readonly bankSystemId?: string | undefined;
}

/**
 * Public `client.reference` resource facade exposing read-only Kashier reference catalogs,
 * fee calculation, discounts, exchange rates, bank installments, and `AD-5` installment helpers.
 */
export interface ReferenceResource {
  /** Fetches the public bank reference catalog (`GET /v2/constants/banks`, `auth: 'none'`). */
  listBanks(options?: RequestOptions): Promise<BankConstantsResponse>;
  /** Fetches the public Egyptian/regional cities catalog (`GET /v2/constants/cities`, `auth: 'none'`). */
  listCities(options?: RequestOptions): Promise<readonly CityConstant[]>;
  /** Fetches the public countries catalog (`GET /v2/constants/countries`, `auth: 'none'`). */
  listCountries(options?: RequestOptions): Promise<readonly CountryConstant[]>;
  /** Fetches the public business industries catalog (`GET /v2/constants/industries`, `auth: 'none'`). */
  listIndustries(options?: RequestOptions): Promise<readonly IndustryConstant[]>;
  /** Fetches public payment method definitions (`GET /v2/constants/payment-method-definition`, `auth: 'none'`). */
  getPaymentMethodDefinitions(options?: RequestOptions): Promise<PaymentMethodDefinitions>;
  /** Calculates Kashier payment fees for an amount and interaction source (`GET /v2/payment-fees/calculate`, `auth: 'secretKey'`). */
  calculateFees(
    params: CalculatePaymentFeesParams,
    options?: RequestOptions,
  ): Promise<PaymentFeeCalculation>;
  /** Lists configured merchant discount campaigns (`GET /v2/discounts`, `auth: 'secretKey'`). */
  listDiscounts(options?: RequestOptions): Promise<DiscountListResponse>;
  /** Fetches unwrapped live currency exchange rates (`GET /v3/payment/exchange-rate`, `auth: 'secretKey'`). */
  getExchangeRate(
    params?: ExchangeRateParams,
    options?: RequestOptions,
  ): Promise<ExchangeRateResponse>;
  /** Discovers eligible installment banks for a merchant and amount (`GET /merchant/installments/banks/plans`, `auth: 'none'`). */
  getInstallmentBanks(
    params: InstallmentBanksParams,
    options?: RequestOptions,
  ): Promise<InstallmentBanksResponse>;
  /** Fetches EGP installment plans filtered by `fiId` or `cardBin` (`GET /merchant/installments/plans`, `auth: 'none'`). */
  getInstallmentPlans(
    params: InstallmentPlansParams,
    options?: RequestOptions,
  ): Promise<InstallmentPlansResponse>;
  /** Pure `AD-5` helper reading `minimunInstallmentAmount` or `'Minimum installment amount'` without throwing. */
  getMinimumInstallmentAmount(
    input: InstallmentBank | InstallmentBankPlanGroup | null | undefined,
  ): number | undefined;
  /** Pure `AD-5` helper returning a clean view with `minimumInstallmentAmount` and `bankSystemId` without mutating `bank`. */
  normalizeInstallmentBank(bank: InstallmentBank): NormalizedInstallmentBank;
}
