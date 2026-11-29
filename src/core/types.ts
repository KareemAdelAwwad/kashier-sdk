import type { KashierError } from './errors';

/**
 * Operating environment for a Kashier client instance.
 */
export type KashierMode = 'test' | 'live';

/**
 * Target Kashier API host role.
 */
export type HostRole = 'api' | 'fep';

/**
 * Supported HTTP methods for SDK requests and telemetry events.
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Internal validated, trimmed credentials held privately inside a `Kashier` instance.
 */
export interface MerchantCredentials {
  readonly merchantId: string;
  readonly secretKey: string;
  readonly paymentApiKey: string;
  readonly transferApiKey: string | undefined;
  readonly mode: KashierMode;
}

/**
 * Per-request execution overrides accepted by resource methods.
 */
export interface RequestOptions {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  maxRetries?: number | undefined;
  headers?: Record<string, string> | undefined;
}

/**
 * Redacted telemetry payload emitted before an HTTP attempt is sent.
 */
export interface TelemetryRequestEvent {
  readonly method: HttpMethod;
  readonly hostRole: HostRole;
  readonly path: string;
  readonly attempt: number;
}

/**
 * Redacted telemetry payload emitted after an HTTP 2xx response is received.
 */
export interface TelemetryResponseEvent {
  readonly method: HttpMethod;
  readonly hostRole: HostRole;
  readonly path: string;
  readonly attempt: number;
  readonly httpStatus: number;
  readonly durationMs: number;
}

/**
 * Redacted telemetry payload emitted when an attempt fails with a `KashierError`.
 */
export interface TelemetryErrorEvent {
  readonly method: HttpMethod;
  readonly hostRole: HostRole;
  readonly path: string;
  readonly attempt: number;
  readonly durationMs: number;
  readonly errorClass: string;
  readonly httpStatus: number | undefined;
  readonly error: KashierError;
}

/**
 * Configuration passed to `new Kashier(config)`.
 */
export interface KashierConfig {
  merchantId: string;
  secretKey: string;
  paymentApiKey: string;
  transferApiKey?: string | undefined;
  mode: KashierMode;
  timeoutMs?: number | undefined;
  maxRetries?: number | undefined;
  fetch?: typeof globalThis.fetch | undefined;
  onRequest?: ((event: TelemetryRequestEvent) => void | Promise<void>) | undefined;
  onResponse?: ((event: TelemetryResponseEvent) => void | Promise<void>) | undefined;
  onError?: ((event: TelemetryErrorEvent) => void | Promise<void>) | undefined;
}

/**
 * Internal resolved transport and telemetry configuration held privately by `Kashier`.
 */
export interface ResolvedClientConfig {
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly fetch: typeof globalThis.fetch;
  readonly onRequest: ((event: TelemetryRequestEvent) => void | Promise<void>) | undefined;
  readonly onResponse: ((event: TelemetryResponseEvent) => void | Promise<void>) | undefined;
  readonly onError: ((event: TelemetryErrorEvent) => void | Promise<void>) | undefined;
}

/**
 * Parameters for generating an order `Kashier-Hash`.
 */
export interface OrderHashParams {
  merchantId: string;
  orderReference: string;
  amount: string;
  currency: string;
  customerReference?: string | undefined;
}

/**
 * Parameters for generating a 3DS resume `Kashier-Hash`.
 */
export interface Resume3dsHashParams {
  merchantId: string;
  kashierOrderId: string;
}

/**
 * Parameters for generating a tokenization `Kashier-Hash`.
 */
export interface TokenizationHashParams {
  merchantId: string;
  customerReference: string;
}

/**
 * Instance-bound `Kashier-Hash` helpers exposed on `client.crypto`.
 */
export interface KashierBoundCrypto {
  readonly createOrderHash: (params: {
    orderReference: string;
    amount: string;
    currency: string;
    customerReference?: string | undefined;
  }) => Promise<string>;
  readonly create3dsResumeHash: (params: { kashierOrderId: string }) => Promise<string>;
  readonly createTokenizationHash: (params: { customerReference: string }) => Promise<string>;
}

/**
 * Redacted JSON snapshot returned by `KashierError.prototype.toJSON()`
 * and custom Node inspect hooks.
 */
export interface KashierErrorJson {
  name: string;
  message: string;
  endpoint?: string | undefined;
  httpStatus?: number | undefined;
  code?: string | undefined;
  cause?: string | undefined;
  messages?: { en?: string | undefined; ar?: string | undefined } | undefined;
  moreInfo?: readonly Record<string, unknown>[] | undefined;
  retryAfterMs?: number | undefined;
  isCallerAbort?: boolean | undefined;
  timeoutMs?: number | undefined;
  rawBody?: unknown;
}
