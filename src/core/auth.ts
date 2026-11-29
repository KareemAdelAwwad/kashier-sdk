import { create3dsResumeHash, createOrderHash, createTokenizationHash } from './crypto';
import { KashierConfigError } from './errors';
import type {
  AuthMode,
  HostRole,
  KashierConfig,
  KashierHashSpec,
  KashierMode,
  MerchantCredentials,
  ResolvedClientConfig,
  ResponseType,
} from './types';

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 2;

export const HOST_MATRIX: Readonly<Record<KashierMode, Readonly<Record<HostRole, string>>>> =
  Object.freeze({
    test: Object.freeze({
      api: 'https://test-api.kashier.io',
      fep: 'https://test-fep.kashier.io',
    }),
    live: Object.freeze({
      api: 'https://api.kashier.io',
      fep: 'https://fep.kashier.io',
    }),
  });

const PROTECTED_HEADERS = ['authorization', 'api-key', 'kashier-hash'] as const;

export interface ValidatedClientConfig {
  readonly credentials: Readonly<MerchantCredentials>;
  readonly clientConfig: Readonly<ResolvedClientConfig>;
}

export interface BuildRequestHeadersParams {
  readonly credentials: Readonly<MerchantCredentials>;
  readonly auth: AuthMode;
  readonly hash?: KashierHashSpec | undefined;
  readonly callerHeaders?: Record<string, string> | undefined;
  readonly hasBody: boolean;
  readonly responseType: ResponseType;
}

/**
 * Resolves the Kashier API origin for a given operating mode and host role.
 */
export function resolveBaseUrl(mode: KashierMode, host: HostRole): string {
  return HOST_MATRIX[mode][host];
}

async function computeDeclarativeHash(
  hash: KashierHashSpec,
  credentials: Readonly<MerchantCredentials>,
): Promise<string> {
  switch (hash.kind) {
    case 'order':
      return createOrderHash(
        {
          merchantId: credentials.merchantId,
          orderReference: hash.orderReference,
          amount: hash.amount,
          currency: hash.currency,
          customerReference: hash.customerReference,
        },
        credentials.paymentApiKey,
      );
    case '3ds':
      return create3dsResumeHash(
        {
          merchantId: credentials.merchantId,
          kashierOrderId: hash.kashierOrderId,
        },
        credentials.paymentApiKey,
      );
    case 'tokenization':
      return createTokenizationHash(
        {
          merchantId: credentials.merchantId,
          customerReference: hash.customerReference,
        },
        credentials.paymentApiKey,
      );
  }
}

/**
 * Builds Web Standard `Headers` for an outgoing Kashier request.
 * Applies caller headers, sets default `Accept` / `Content-Type`, strips caller-supplied
 * protected auth headers case-insensitively, and writes SDK-managed auth headers last.
 */
export async function buildRequestHeaders(params: BuildRequestHeadersParams): Promise<Headers> {
  const { credentials, auth, hash, callerHeaders, hasBody, responseType } = params;
  const headers = new Headers();

  if (callerHeaders !== undefined) {
    for (const [key, value] of Object.entries(callerHeaders)) {
      if (value !== undefined) {
        headers.set(key, value);
      }
    }
  }

  for (const protectedHeader of PROTECTED_HEADERS) {
    headers.delete(protectedHeader);
  }

  if (responseType === 'json' && !headers.has('accept')) {
    headers.set('Accept', 'application/json');
  }

  if (hasBody && !headers.has('content-type')) {
    headers.set('Content-Type', 'application/json');
  }

  switch (auth) {
    case 'secretKey':
      headers.set('Authorization', credentials.secretKey);
      break;
    case 'secretAndApiKey':
      headers.set('Authorization', credentials.secretKey);
      headers.set('api-key', credentials.paymentApiKey);
      break;
    case 'kashierHash': {
      if (hash === undefined) {
        throw new KashierConfigError(
          "Missing hash specification: 'hash' is required when auth mode is 'kashierHash'.",
        );
      }
      const computedHash = await computeDeclarativeHash(hash, credentials);
      headers.set('Kashier-Hash', computedHash);
      break;
    }
    case 'secretAndHash': {
      if (hash === undefined) {
        throw new KashierConfigError(
          "Missing hash specification: 'hash' is required when auth mode is 'secretAndHash'.",
        );
      }
      const computedHash = await computeDeclarativeHash(hash, credentials);
      headers.set('Authorization', credentials.secretKey);
      headers.set('Kashier-Hash', computedHash);
      break;
    }
    case 'none':
      break;
  }

  return headers;
}

function requireTrimmedString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

/**
 * Validates and normalizes `KashierConfig` on client instantiation.
 * Trims all string credentials before checking non-empty or `ksk_test_`/`ksk_live_` mode prefix,
 * and never interpolates raw credential values into `KashierConfigError.message`.
 */
export function validateConfig(config: KashierConfig): ValidatedClientConfig {
  if (typeof config !== 'object' || config === null) {
    throw new KashierConfigError('Invalid Kashier config: expected a configuration object.');
  }

  const mode = config.mode;
  if (mode !== 'test' && mode !== 'live') {
    throw new KashierConfigError("Invalid mode: must be 'test' or 'live'.");
  }

  const merchantId = requireTrimmedString(config.merchantId, 'merchantId');
  const secretKey = requireTrimmedString(config.secretKey, 'secretKey');
  const paymentApiKey = requireTrimmedString(config.paymentApiKey, 'paymentApiKey');

  if (mode === 'live' && secretKey.startsWith('ksk_test_')) {
    throw new KashierConfigError(
      "Secret key prefix 'ksk_test_' cannot be used when mode is 'live'.",
    );
  }
  if (mode === 'test' && secretKey.startsWith('ksk_live_')) {
    throw new KashierConfigError(
      "Secret key prefix 'ksk_live_' cannot be used when mode is 'test'.",
    );
  }

  let transferApiKey: string | undefined;
  if (config.transferApiKey !== undefined) {
    transferApiKey = requireTrimmedString(config.transferApiKey, 'transferApiKey');
  }

  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new KashierConfigError('Invalid timeoutMs: must be a finite positive number.');
  }

  const maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
  if (typeof maxRetries !== 'number' || !Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new KashierConfigError('Invalid maxRetries: must be a non-negative integer.');
  }

  const fetchImpl =
    config.fetch ??
    (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  if (typeof fetchImpl !== 'function') {
    throw new KashierConfigError(
      'Invalid fetch: must be a function (or available on globalThis.fetch).',
    );
  }

  const credentials: Readonly<MerchantCredentials> = Object.freeze({
    merchantId,
    secretKey,
    paymentApiKey,
    transferApiKey,
    mode,
  });

  const clientConfig: Readonly<ResolvedClientConfig> = Object.freeze({
    timeoutMs,
    maxRetries,
    fetch: fetchImpl,
    onRequest: config.onRequest,
    onResponse: config.onResponse,
    onError: config.onError,
  });

  return { credentials, clientConfig };
}
