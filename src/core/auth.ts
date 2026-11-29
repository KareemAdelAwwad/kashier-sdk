import { KashierConfigError } from './errors';
import type { KashierConfig, MerchantCredentials, ResolvedClientConfig } from './types';

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 2;

export interface ValidatedClientConfig {
  readonly credentials: Readonly<MerchantCredentials>;
  readonly clientConfig: Readonly<ResolvedClientConfig>;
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

  const fetchImpl = config.fetch ?? globalThis.fetch;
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
