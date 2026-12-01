import type { RequestOptions } from '../../core/types';
import type {
  CardBrand,
  PayWithTokenParams,
  PayWithTokenResult,
  TokenCardExpiry,
  TokenChargeAssessment,
  TokenChargeOutcomeInput,
  TokenLocalizedMessage,
} from './pay-types';

export type {
  CardBrand,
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
  TokenCardExpiry,
  TokenChargeAssessment,
  TokenChargeErrorCode,
  TokenChargeOutcome,
  TokenChargeOutcomeInput,
  TokenLocalizedMessage,
} from './pay-types';
export {
  CARD_BRANDS,
  RECURRING_INTERACTION_SOURCES,
  TOKEN_CHARGE_ERROR_CODES,
  TOKEN_CHARGE_OUTCOMES,
} from './pay-types';

/**
 * Billing agreement type associated with a saved card token.
 */
export type TokenAgreementType = 'RECURRING' | 'UNSCHEDULED';

/**
 * Saved card summary returned inside `CustomerSavedCardsResponse` (`GET fep/v3/cards/customer`).
 */
export interface CustomerSavedCard {
  readonly expiry?: TokenCardExpiry | undefined;
  readonly number?: string | undefined;
  readonly nameOnCard?: string | undefined;
  readonly cardToken?: string | undefined;
  readonly cardBrand?: CardBrand | undefined;
  readonly type?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Payment method entry returned inside `CustomerSavedCardsResponse`.
 */
export interface CustomerSavedPaymentMethod {
  readonly type: 'CARD' | (string & {});
  readonly card?: CustomerSavedCard | undefined;
  readonly customer?:
    | {
        readonly reference?: string | undefined;
        readonly customerIp?: string | undefined;
      }
    | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful response returned by `GET fep/v3/cards/customer`.
 */
export interface CustomerSavedCardsResponse {
  readonly status?: string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly response?:
    | {
        readonly paymentMethods?: readonly CustomerSavedPaymentMethod[] | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly [key: string]: unknown;
}

/**
 * Parameters for `client.tokens.get()` (`GET fep/v3/cards/tokens/{token}`).
 */
export interface GetCustomerTokenParams {
  /**
   * Customer reference required to compute the `Kashier-Hash` tokenization signature
   * (`/?tokenization={merchantId}.{customerReference}`).
   */
  readonly customerReference: string;
}

/**
 * Billing agreement metadata returned on a tokenized card.
 */
export interface CreatedCardTokenAgreement {
  readonly type?: string | undefined;
  readonly id?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Tokenized card details returned by `GET fep/v3/cards/tokens/{token}` and
 * `POST fep/v3/cards/tokens`.
 */
export interface CreatedCardToken {
  readonly number?: string | undefined;
  readonly nameOnCard?: string | undefined;
  readonly expiry?: TokenCardExpiry | undefined;
  readonly cardToken?: string | undefined;
  readonly cardDataToken?: string | undefined;
  readonly cvvToken?: string | undefined;
  readonly type?: string | undefined;
  readonly agreement?: CreatedCardTokenAgreement | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful response returned by `GET fep/v3/cards/tokens/{token}`.
 */
export interface CustomerCardTokenDetails {
  readonly status?: string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly response?:
    | {
        readonly paymentMethod?:
          | {
              readonly type?: string | undefined;
              readonly card?: CreatedCardToken | undefined;
              readonly [key: string]: unknown;
            }
          | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful response returned by `DELETE fep/v3/cards/tokens/{token}`.
 */
export interface DeleteCustomerTokenResponse {
  readonly status?: string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly response?:
    | {
        readonly token?: string | undefined;
        readonly merchantId?: string | undefined;
        readonly customerReference?: string | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly [key: string]: unknown;
}

/**
 * Parameters for standalone PCI-scoped card tokenization (`POST fep/v3/cards/tokens`).
 */
export interface CreateCardTokenParams {
  readonly customerReference: string;
  readonly card: {
    readonly number: string;
    readonly expiry: TokenCardExpiry;
    readonly nameOnCard?: string | undefined;
    readonly securityCode?: string | undefined;
  };
}

/**
 * Raw-faithful response returned by `POST fep/v3/cards/tokens`.
 */
export interface CreateCardTokenResult {
  readonly status?: string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly response?:
    | {
        readonly paymentMethod?:
          | {
              readonly type?: string | undefined;
              readonly card?: CreatedCardToken | undefined;
              readonly [key: string]: unknown;
            }
          | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly [key: string]: unknown;
}

/**
 * Sort direction accepted by `GET api/v3/payment/tokenization/tokens`.
 */
export type MerchantTokenSortType = 1 | -1;

/**
 * Whitelisted query parameters for `client.tokens.list()`.
 */
export interface ListMerchantTokensParams {
  readonly page?: number | undefined;
  readonly limit?: number | undefined;
  readonly sortType?: MerchantTokenSortType | undefined;
}

/**
 * Saved card token record returned by merchant-admin `GET api/v3/payment/tokenization/tokens`.
 */
export interface SavedCardToken {
  readonly token: string;
  readonly cardNumber?: string | undefined;
  readonly cardHolderName?: string | undefined;
  readonly customerReference?: string | undefined;
  readonly agreementId?: string | undefined;
  readonly agreementType?: TokenAgreementType | (string & {}) | undefined;
  readonly agreementExpiry?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Pagination metadata returned by `GET api/v3/payment/tokenization/tokens`.
 */
export interface MerchantTokenPagination {
  readonly total?: number | undefined;
  readonly limit?: number | undefined;
  readonly page?: number | undefined;
  readonly pages?: number | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful paginated response envelope returned by `GET api/v3/payment/tokenization/tokens`.
 */
export interface MerchantTokenListResponse {
  readonly message?: string | undefined;
  readonly data?: readonly SavedCardToken[] | undefined;
  readonly pagination?: MerchantTokenPagination | undefined;
  readonly [key: string]: unknown;
}

/**
 * Binary export payload returned by `GET api/v3/payment/tokenization/tokens/export`.
 */
export interface ExportMerchantTokensResult {
  readonly data: Uint8Array;
  readonly contentType: string | undefined;
  readonly contentDisposition: string | undefined;
}

/**
 * Raw-faithful response returned by `DELETE api/v3/payment/tokenization/tokens/{token}`.
 */
export interface DeleteMerchantTokenResponse {
  readonly message?: string | undefined;
  readonly status?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Public Tokens & Saved Cards resource interface exposed as `client.tokens`.
 */
export interface TokensResource {
  /**
   * Lists saved cards for a customer (`GET fep/v3/cards/customer`) using `Kashier-Hash`
   * tokenization authentication (`OQ-2`).
   */
  readonly listByCustomer: (
    customerReference: string,
    options?: RequestOptions,
  ) => Promise<CustomerSavedCardsResponse>;

  /**
   * Fetches details for a specific customer card token (`GET fep/v3/cards/tokens/{token}`)
   * using `Kashier-Hash` tokenization authentication.
   */
  readonly get: (
    token: string,
    params: GetCustomerTokenParams,
    options?: RequestOptions,
  ) => Promise<CustomerCardTokenDetails>;

  /**
   * Deletes a customer's saved card token (`DELETE fep/v3/cards/tokens/{token}`) with
   * mandatory `merchantId` + `customerReference` query parameters (`OQ-2`) and `0` default retries.
   */
  readonly deleteByCustomer: (
    token: string,
    customerReference: string,
    options?: RequestOptions,
  ) => Promise<DeleteCustomerTokenResponse>;

  /**
   * Tokenizes a raw card directly via `POST fep/v3/cards/tokens` (`0` default retries).
   *
   * @remarks
   * **PCI DSS SAQ-D WARNING:** Transmits raw card PAN/CVV from your server. Prefer Hosted
   * Payment Sessions (`client.sessions.create({ saveCard: 'forced' })`) to remain in PCI SAQ-A
   * scope unless your infrastructure is PCI-DSS certified.
   */
  readonly create: (
    params: CreateCardTokenParams,
    options?: RequestOptions,
  ) => Promise<CreateCardTokenResult>;

  /**
   * Lists vaulted card tokens across the merchant account (`GET api/v3/payment/tokenization/tokens`).
   */
  readonly list: (
    params?: ListMerchantTokensParams,
    options?: RequestOptions,
  ) => Promise<MerchantTokenListResponse>;

  /**
   * Exports merchant card tokens as raw Web-Standard `Uint8Array` bytes
   * (`GET api/v3/payment/tokenization/tokens/export`).
   */
  readonly export: (options?: RequestOptions) => Promise<ExportMerchantTokensResult>;

  /**
   * Revokes a vaulted card token as merchant admin (`DELETE api/v3/payment/tokenization/tokens/{token}`)
   * without requiring `customerReference`, with `0` default retries.
   */
  readonly delete: (
    token: string,
    options?: RequestOptions,
  ) => Promise<DeleteMerchantTokenResponse>;

  /**
   * Charges a vaulted card token (`POST fep/v3/orders`) using `Kashier-Hash` order signing
   * with strict CIT (`ECOMMERCE`) vs. MIT (`MOTO` | `CONTAUTH` | `RECURRING`) invariants
   * and `0` default retries (`AD-32`).
   *
   * @remarks
   * HTTP `200` business declines (e.g. `MEEZA_NOT_ALLOWED`) and 3DS challenges
   * (`AUTHENTICATION_INITIATED`) are returned directly without throwing (`AD-5`).
   * For MIT recurring charges (`OQ-4`), prefer `interactionSource: 'CONTAUTH'` (`HTTP 200 CAPTURED`);
   * `'RECURRING'` fails MPGS validation (`HTTP 400 INVALID_REQUEST`: `transaction.source must be set to MERCHANT`).
   */
  readonly charge: (
    params: PayWithTokenParams,
    options?: RequestOptions,
  ) => Promise<PayWithTokenResult>;

  /**
   * Pure synchronous fail-closed classifier for `PayWithTokenResult` payloads and
   * caught `KashierApiError` instances (`AD-33`). Never throws.
   */
  readonly getChargeOutcome: (
    input: PayWithTokenResult | TokenChargeOutcomeInput,
  ) => TokenChargeAssessment;

  /**
   * Pure synchronous fail-closed guard detecting `MEEZA_NOT_ALLOWED` across HTTP `200`
   * `PayWithTokenResult` payloads and caught `KashierApiError` instances (`AD-33`). Never throws.
   */
  readonly isMeezaNotAllowed: (input: unknown) => boolean;
}
