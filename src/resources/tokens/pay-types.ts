import type { KashierApiError } from '../../core/errors';
import type { ChargeCurrency } from '../../types/common';

/**
 * Known card brands returned by Kashier tokenization and payment APIs.
 *
 * @remarks
 * Meeza is identified post-payment via `cardBrand: 'MEEZA'` and is never passed
 * as `paymentMethod.type`.
 */
export const CARD_BRANDS = Object.freeze(['Visa', 'Mastercard', 'MEEZA'] as const);

/**
 * Card brand identifier, widened with `(string & {})` for forward compatibility.
 */
export type CardBrand = (typeof CARD_BRANDS)[number] | (string & {});

/**
 * Bilingual localized message envelope returned by Kashier tokenization endpoints.
 */
export interface TokenLocalizedMessage {
  readonly en?: string | undefined;
  readonly ar?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Card expiration month (`'01'`–`'12'`) and two- or four-digit year.
 */
export interface TokenCardExpiry {
  readonly month: string;
  readonly year: string;
}

/**
 * Interaction sources accepted for Merchant-Initiated (MIT) recurring token charges (`OQ-4`).
 *
 * @remarks
 * Empirically verified against `test-fep.kashier.io` (`OQ-E05-4` / `OQ-4`): `'CONTAUTH'` maps to
 * MPGS `transaction.source = MERCHANT` and captures MIT recurring charges (`HTTP 200 CAPTURED`),
 * whereas `'RECURRING'` maps to `INTERNET` and is rejected by MPGS on subsequent agreement charges
 * (`HTTP 400 INVALID_REQUEST`). Always prefer `'CONTAUTH'`; `'RECURRING'` is retained in the union
 * for forward compatibility with accounts or gateways that accept it.
 */
export const RECURRING_INTERACTION_SOURCES = Object.freeze(['CONTAUTH', 'RECURRING'] as const);

/**
 * Union of MIT recurring charge interaction sources (`'CONTAUTH' | 'RECURRING'`).
 */
export type RecurringChargeInteractionSource = (typeof RECURRING_INTERACTION_SOURCES)[number];

/**
 * Known typed error codes returned by Pay-with-Token charge endpoints.
 */
export const TOKEN_CHARGE_ERROR_CODES = Object.freeze({
  MEEZA_NOT_ALLOWED: 'MEEZA_NOT_ALLOWED',
} as const);

/**
 * Known Pay-with-Token error code literal union.
 */
export type TokenChargeErrorCode =
  (typeof TOKEN_CHARGE_ERROR_CODES)[keyof typeof TOKEN_CHARGE_ERROR_CODES];

/**
 * Fail-closed classification outcomes returned by `getTokenChargeOutcome()`.
 */
export const TOKEN_CHARGE_OUTCOMES = Object.freeze([
  'captured',
  'authentication_required',
  'declined',
  'pending',
  'unknown',
] as const);

/**
 * Classification outcome union returned by `getTokenChargeOutcome()`.
 */
export type TokenChargeOutcome = (typeof TOKEN_CHARGE_OUTCOMES)[number];

/**
 * Order payload for `client.tokens.charge()` (`POST fep/v3/orders`).
 */
export interface PayWithTokenOrderParams {
  readonly reference: string;
  /**
   * Strict decimal string (e.g. `"20"` or `"20.00"`) preserved verbatim for
   * `Kashier-Hash` order signing (`AD-6`).
   */
  readonly amount: string;
  readonly currency: ChargeCurrency;
  readonly description?: string | undefined;
}

/**
 * Customer payload for `client.tokens.charge()`.
 * `reference` is mandatory to sign `Kashier-Hash` with `.{customer.reference}`.
 */
export interface PayWithTokenCustomerParams {
  readonly reference: string;
}

/**
 * Connected merchant account identifier accepted by `client.tokens.charge()`.
 * Accepts a string MID or `{ merchantId }` and serializes to `{ merchantId }` on the wire.
 */
export type PayWithTokenConnectedAccount = string | { readonly merchantId: string };

/**
 * Optional webhook and redirect reconciliation settings for `client.tokens.charge()`.
 */
export interface PayWithTokenReconciliationParams {
  readonly webhookUrl?: string | undefined;
  readonly merchantRedirect?: string | undefined;
  readonly redirect?: boolean | undefined;
}

/**
 * Optional installment plan selector for CIT (`ECOMMERCE`) token charges (`OQ-4`).
 * Mutually exclusive: supply either `planId` (docs spelling) or `plandId` (OpenAPI spelling), never both.
 */
export type PayWithTokenInstallments =
  | { readonly planId: string; readonly plandId?: never }
  | { readonly plandId: string; readonly planId?: never };

/**
 * Shared base fields across all CIT and MIT `PayWithTokenParams` variants.
 */
export interface PayWithTokenBaseParams {
  readonly cardToken: string;
  readonly order: PayWithTokenOrderParams;
  readonly customer: PayWithTokenCustomerParams;
  readonly origin?: string | undefined;
  readonly connectedAccount?: PayWithTokenConnectedAccount | undefined;
  readonly reconciliation?: PayWithTokenReconciliationParams | undefined;
  readonly metaData?: Readonly<Record<string, unknown>> | undefined;
  readonly timestamp?: string | undefined;
}

/**
 * Customer-Initiated Transaction (CIT) Pay-with-Token parameters (`interactionSource: 'ECOMMERCE'`).
 * Requires 3–4 digit `securityCode` (CVV), forbids `agreement`, and defaults `enable3DS` to `true`.
 */
export interface PayWithTokenCitParams extends PayWithTokenBaseParams {
  readonly interactionSource: 'ECOMMERCE';
  readonly securityCode: string;
  readonly enable3DS?: boolean | undefined;
  readonly installments?: PayWithTokenInstallments | undefined;
  readonly agreement?: never;
}

/**
 * Merchant-Initiated MOTO Pay-with-Token parameters (`interactionSource: 'MOTO'`).
 * Forbids `securityCode`, `agreement`, and `installments`; always serializes `enable3DS: false`.
 */
export interface PayWithTokenMotoParams extends PayWithTokenBaseParams {
  readonly interactionSource: 'MOTO';
  readonly enable3DS?: false | undefined;
  readonly securityCode?: never;
  readonly agreement?: never;
  readonly installments?: never;
}

/**
 * Merchant-Initiated Recurring Pay-with-Token parameters (`interactionSource: 'CONTAUTH' | 'RECURRING'`).
 * Requires `agreement: { id }`, forbids `securityCode` and `installments`, and serializes `enable3DS: false`.
 *
 * @remarks
 * Empirically verified against `test-fep.kashier.io` (`OQ-E05-4` / `OQ-4`): prefer `'CONTAUTH'`
 * (`HTTP 200 CAPTURED`), as `'RECURRING'` is rejected by MPGS with `HTTP 400 INVALID_REQUEST`
 * (`transaction.source must be set to MERCHANT`) and is retained solely for forward compatibility.
 */
export interface PayWithTokenRecurringParams extends PayWithTokenBaseParams {
  readonly interactionSource: RecurringChargeInteractionSource;
  readonly agreement: { readonly id: string };
  readonly enable3DS?: false | undefined;
  readonly securityCode?: never;
  readonly installments?: never;
}

/**
 * Strict discriminated union for `client.tokens.charge()` (`POST fep/v3/orders`).
 */
export type PayWithTokenParams =
  | PayWithTokenCitParams
  | PayWithTokenMotoParams
  | PayWithTokenRecurringParams;

/**
 * 3DS authentication challenge metadata returned on `PayWithTokenOrderResponse.authentication`.
 */
export interface PayWithTokenAuthentication {
  readonly channel?: string | undefined;
  readonly purpose?: string | undefined;
  readonly redirectHtml?: string | undefined;
  readonly redirectUrl?: string | undefined;
  readonly version?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Masked card summary returned inside `PayWithTokenOrderResponse.paymentMethod.card`.
 */
export interface PayWithTokenCardSummary {
  readonly cardBrand?: CardBrand | undefined;
  readonly storedOnFile?: string | undefined;
  readonly number?: string | undefined;
  readonly nameOnCard?: string | undefined;
  readonly expiry?: TokenCardExpiry | undefined;
  readonly cardToken?: string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Inner `response` payload returned by `POST fep/v3/orders`.
 */
export interface PayWithTokenOrderResponse {
  readonly apiOperation?: string | undefined;
  readonly operation?: string | undefined;
  readonly currency?: ChargeCurrency | (string & {}) | undefined;
  readonly result?: string | undefined;
  readonly status?: string | undefined;
  readonly authenticationStatus?: string | undefined;
  readonly amount?: number | string | undefined;
  readonly orderId?: string | undefined;
  readonly merchantOrderId?: string | undefined;
  readonly orderReference?: string | undefined;
  readonly transactionId?: string | undefined;
  readonly transactionResponseCode?: string | undefined;
  readonly transactionResponseMessage?: TokenLocalizedMessage | undefined;
  readonly interactionSource?: string | undefined;
  readonly authentication?: PayWithTokenAuthentication | undefined;
  readonly paymentMethod?:
    | {
        readonly type?: string | undefined;
        readonly card?: PayWithTokenCardSummary | undefined;
        readonly [key: string]: unknown;
      }
    | undefined;
  readonly merchantRedirectUrl?: string | undefined;
  readonly error?: Readonly<Record<string, unknown>> | string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly [key: string]: unknown;
}

/**
 * Raw-faithful HTTP `200` response envelope returned by `client.tokens.charge()` (`POST fep/v3/orders`).
 * Business declines (e.g. `status: 'FAILURE'`, `MEEZA_NOT_ALLOWED`) and 3DS challenges
 * (`status: 'AUTHENTICATION_INITIATED'`) are returned directly without throwing (`AD-5`).
 */
export interface PayWithTokenResult {
  readonly status?: string | undefined;
  readonly messages?: TokenLocalizedMessage | undefined;
  readonly showCaptcha?: boolean | undefined;
  readonly response?: PayWithTokenOrderResponse | undefined;
  readonly error?: Readonly<Record<string, unknown>> | string | undefined;
  readonly [key: string]: unknown;
}

/**
 * Structural input accepted by `getTokenChargeOutcome()`.
 * Accepts a `PayWithTokenResult`, a caught `KashierApiError`, or any structural subset.
 */
export type TokenChargeOutcomeInput =
  | PayWithTokenResult
  | KashierApiError
  | {
      readonly status?: string | undefined;
      readonly result?: string | undefined;
      readonly transactionResponseCode?: string | undefined;
      readonly messages?: TokenLocalizedMessage | undefined;
      readonly error?: Readonly<Record<string, unknown>> | string | undefined;
      readonly response?: PayWithTokenOrderResponse | undefined;
      readonly code?: string | undefined;
      readonly cause?: unknown;
      readonly message?: string | undefined;
      readonly rawBody?: unknown;
    };

/**
 * Fail-closed classification assessment returned by `getTokenChargeOutcome()`.
 */
export interface TokenChargeAssessment {
  readonly outcome: TokenChargeOutcome;
  readonly isCaptured: boolean;
  readonly requires3DS: boolean;
  readonly redirectUrl: string | undefined;
  readonly isMeezaNotAllowed: boolean;
  readonly status: string | undefined;
  readonly transactionResponseCode: string | undefined;
  readonly reason: string;
}
