import { KashierConfigError } from './errors';
import type { OrderHashParams, Resume3dsHashParams, TokenizationHashParams } from './types';

const TEXT_ENCODER = new TextEncoder();
export const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const HMAC_ALGORITHM: HmacImportParams = { name: 'HMAC', hash: 'SHA-256' };

function toUint8Array(input: string | Uint8Array): Uint8Array<ArrayBuffer> {
  if (typeof input === 'string') {
    return TEXT_ENCODER.encode(input);
  }
  return new Uint8Array(input);
}

function bytesToLowerHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte !== undefined) {
      hex += byte.toString(16).padStart(2, '0');
    }
  }
  return hex;
}

function hex64ToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function assertNonBlankString(value: unknown, fieldName: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
}

/**
 * Computes a lowercase 64-character hex HMAC-SHA256 digest using Web Crypto (`crypto.subtle`).
 */
export async function hmacSha256Hex(secret: string, message: string | Uint8Array): Promise<string> {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new KashierConfigError('Invalid HMAC secret: must be a non-empty string.');
  }
  const keyBytes = TEXT_ENCODER.encode(secret);
  const messageBytes = toUint8Array(message);
  const key = await globalThis.crypto.subtle.importKey('raw', keyBytes, HMAC_ALGORITHM, false, [
    'sign',
  ]);
  const signature = await globalThis.crypto.subtle.sign('HMAC', key, messageBytes);
  return bytesToLowerHex(signature);
}

/**
 * Performs constant-time HMAC-SHA256 verification via `crypto.subtle.verify`.
 * Returns `false` without throwing on empty secret, `null`/`undefined`, malformed hex, or mismatch.
 */
export async function verifyHmacSha256Hex(
  secret: string,
  message: string | Uint8Array,
  signatureHex: string | null | undefined,
): Promise<boolean> {
  if (typeof secret !== 'string' || secret.length === 0) {
    return false;
  }
  if (typeof signatureHex !== 'string' || !HEX_64_REGEX.test(signatureHex)) {
    return false;
  }
  try {
    const keyBytes = TEXT_ENCODER.encode(secret);
    const messageBytes = toUint8Array(message);
    const signatureBytes = hex64ToBytes(signatureHex);
    const key = await globalThis.crypto.subtle.importKey('raw', keyBytes, HMAC_ALGORITHM, false, [
      'verify',
    ]);
    return await globalThis.crypto.subtle.verify('HMAC', key, signatureBytes, messageBytes);
  } catch {
    return false;
  }
}

/**
 * Builds the Kashier order `Kashier-Hash` over
 * `/?payment={merchantId}.{orderReference}.{amount}.{currency}[.{customerReference}]`.
 *
 * `amount` must be an exact decimal string (e.g. `"20"` vs `"20.00"` produce distinct hashes).
 */
export async function createOrderHash(
  params: OrderHashParams,
  paymentApiKey: string,
): Promise<string> {
  assertNonBlankString(params.merchantId, 'merchantId');
  assertNonBlankString(params.orderReference, 'orderReference');
  if (typeof params.amount !== 'string' || params.amount.trim().length === 0) {
    throw new KashierConfigError('Invalid amount: must be a non-empty decimal string.');
  }
  assertNonBlankString(params.currency, 'currency');
  assertNonBlankString(paymentApiKey, 'paymentApiKey');

  let path = `/?payment=${params.merchantId}.${params.orderReference}.${params.amount}.${params.currency}`;
  if (params.customerReference !== undefined) {
    assertNonBlankString(params.customerReference, 'customerReference');
    path += `.${params.customerReference}`;
  }

  return hmacSha256Hex(paymentApiKey, path);
}

/**
 * Builds the Kashier 3DS resume `Kashier-Hash` over `/?payment={merchantId}.{kashierOrderId}`.
 */
export async function create3dsResumeHash(
  params: Resume3dsHashParams,
  paymentApiKey: string,
): Promise<string> {
  assertNonBlankString(params.merchantId, 'merchantId');
  assertNonBlankString(params.kashierOrderId, 'kashierOrderId');
  assertNonBlankString(paymentApiKey, 'paymentApiKey');

  const path = `/?payment=${params.merchantId}.${params.kashierOrderId}`;
  return hmacSha256Hex(paymentApiKey, path);
}

/**
 * Builds the Kashier tokenization `Kashier-Hash` over `/?tokenization={merchantId}.{customerReference}`.
 */
export async function createTokenizationHash(
  params: TokenizationHashParams,
  paymentApiKey: string,
): Promise<string> {
  assertNonBlankString(params.merchantId, 'merchantId');
  assertNonBlankString(params.customerReference, 'customerReference');
  assertNonBlankString(paymentApiKey, 'paymentApiKey');

  const path = `/?tokenization=${params.merchantId}.${params.customerReference}`;
  return hmacSha256Hex(paymentApiKey, path);
}
