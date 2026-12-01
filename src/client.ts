import { validateConfig } from './core/auth';
import { create3dsResumeHash, createOrderHash, createTokenizationHash } from './core/crypto';
import { HttpClient } from './core/http';
import type {
  KashierBoundCrypto,
  KashierConfig,
  KashierMode,
  MerchantCredentials,
  ResolvedClientConfig,
} from './core/types';
import { type CustomersResource, createCustomersResource } from './resources/customers';
import { createOrdersResource, type OrdersResource } from './resources/orders';
import { createPaymentLinksResource, type PaymentLinksResource } from './resources/payment-links';
import { createReferenceResource, type ReferenceResource } from './resources/reference';
import { createSessionsResource, type SessionsResource } from './resources/sessions';
import { createTokensResource, type TokensResource } from './resources/tokens';
import { createWebhooksResource, type WebhooksResource } from './resources/webhooks';

/**
 * Isolated, multi-tenant Kashier SDK client.
 * Holds validated credentials and transport configuration strictly inside ES private fields.
 */
export class Kashier {
  readonly #credentials: Readonly<MerchantCredentials>;
  readonly #config: Readonly<ResolvedClientConfig>;
  readonly #http: HttpClient;

  readonly mode: KashierMode;
  readonly merchantId: string;
  readonly crypto: KashierBoundCrypto;
  readonly customers: CustomersResource;
  readonly paymentLinks: PaymentLinksResource;
  readonly reference: ReferenceResource;
  readonly sessions: SessionsResource;
  readonly orders: OrdersResource;
  readonly tokens: TokensResource;
  readonly webhooks: WebhooksResource;

  constructor(config: KashierConfig) {
    const { credentials, clientConfig } = validateConfig(config);
    this.#credentials = credentials;
    this.#config = clientConfig;
    this.#http = new HttpClient(this.#credentials, this.#config);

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

    this.customers = createCustomersResource(this.#http);
    this.paymentLinks = createPaymentLinksResource(this.#http);
    this.reference = createReferenceResource(this.#http, this.#credentials);
    this.sessions = createSessionsResource(this.#http, this.#credentials);
    this.orders = createOrdersResource(this.#http, this.#credentials);
    this.tokens = createTokensResource(this.#http, this.#credentials);
    this.webhooks = createWebhooksResource(this.#http, this.#credentials);
  }
}
