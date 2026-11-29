import { validateConfig } from './core/auth';
import { create3dsResumeHash, createOrderHash, createTokenizationHash } from './core/crypto';
import type {
  KashierBoundCrypto,
  KashierConfig,
  KashierMode,
  MerchantCredentials,
  ResolvedClientConfig,
} from './core/types';

/**
 * Isolated, multi-tenant Kashier SDK client.
 * Holds validated credentials and transport configuration strictly inside ES private fields.
 */
export class Kashier {
  readonly #credentials: Readonly<MerchantCredentials>;
  // Stored for Story 1.2 HttpClient wiring without exposing transport config publicly.
  readonly #config: Readonly<ResolvedClientConfig>;

  readonly mode: KashierMode;
  readonly merchantId: string;
  readonly crypto: KashierBoundCrypto;

  constructor(config: KashierConfig) {
    const { credentials, clientConfig } = validateConfig(config);
    this.#credentials = credentials;
    this.#config = clientConfig;

    this.mode = credentials.mode;
    this.merchantId = credentials.merchantId;

    this.crypto = Object.freeze({
      createOrderHash: (params: {
        orderReference: string;
        amount: string;
        currency: string;
        customerReference?: string | undefined;
      }): Promise<string> =>
        createOrderHash(
          {
            merchantId: this.#credentials.merchantId,
            orderReference: params.orderReference,
            amount: params.amount,
            currency: params.currency,
            customerReference: params.customerReference,
          },
          this.#credentials.paymentApiKey,
        ),
      create3dsResumeHash: (params: { kashierOrderId: string }): Promise<string> =>
        create3dsResumeHash(
          {
            merchantId: this.#credentials.merchantId,
            kashierOrderId: params.kashierOrderId,
          },
          this.#credentials.paymentApiKey,
        ),
      createTokenizationHash: (params: { customerReference: string }): Promise<string> =>
        createTokenizationHash(
          {
            merchantId: this.#credentials.merchantId,
            customerReference: params.customerReference,
          },
          this.#credentials.paymentApiKey,
        ),
    });

    // Reference #config to keep the Story 1.2 private seam intact under unused-member checks.
    void this.#config;
  }
}
