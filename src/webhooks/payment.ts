import { verifyHmacSha256Hex } from '../core/crypto';
import { isPlainRecord, KashierConfigError, KashierSignatureError } from '../core/errors';
import {
  assertRequiredSignedFieldsPresent,
  assertTrimmedApiKey,
  assertVerificationInput,
  decodeAndParseRawBody,
  resolveRequiredSignedFields,
  validateSignatureHeader,
  validateSignatureKeysArray,
} from './shared';
import {
  DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
  type PaymentWebhookEvent,
  type VerifyPaymentWebhookOptions,
  type WebhookVerificationInput,
} from './types';

function compareAsciiCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function encodeRfc3986Value(value: string | number | boolean): string {
  try {
    return encodeURIComponent(String(value)).replace(
      /[!'()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    );
  } catch {
    throw new KashierSignatureError(
      'Malformed payment webhook payload: signed field contains invalid Unicode.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }
}

function resolvePaymentOptions(options: unknown): readonly string[] {
  if (options === undefined) {
    return DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS;
  }
  if (!isPlainRecord(options)) {
    throw new KashierConfigError('Invalid payment webhook options: must be a plain object.');
  }
  return resolveRequiredSignedFields(
    options.requiredSignedFields,
    'requiredSignedFields',
    DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
  );
}

/**
 * Internal helper shared with `dispatch.ts` to avoid double JSON parsing.
 * Not exported from `src/webhooks/index.ts` or `src/index.ts`.
 */
export async function parseDecodedPaymentWebhook(
  parsed: Record<string, unknown>,
  signature: unknown,
  paymentApiKey: unknown,
  requiredFields: readonly string[],
): Promise<PaymentWebhookEvent> {
  const trimmedKey = assertTrimmedApiKey(paymentApiKey, 'paymentApiKey');
  const validSignature = validateSignatureHeader(signature);

  if (
    typeof parsed.event !== 'string' ||
    parsed.event.trim().length === 0 ||
    !isPlainRecord(parsed.data)
  ) {
    throw new KashierSignatureError(
      'Malformed payment webhook payload: expected an { event, data } envelope.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }

  const data = parsed.data;
  const signatureKeys = validateSignatureKeysArray(data.signatureKeys, data);
  assertRequiredSignedFieldsPresent(signatureKeys, data, requiredFields);

  const sortedKeys = [...signatureKeys].sort(compareAsciiCodePoint);
  const canonicalPayload = sortedKeys
    .map((key) => `${key}=${encodeRfc3986Value(data[key] as string | number | boolean)}`)
    .join('&');

  const isValid = await verifyHmacSha256Hex(trimmedKey, canonicalPayload, validSignature);
  if (!isValid) {
    throw new KashierSignatureError('Payment webhook signature verification failed.', {
      code: 'SIGNATURE_MISMATCH',
    });
  }

  return parsed as unknown as PaymentWebhookEvent;
}

/**
 * Verifies a Kashier payment webhook (`x-kashier-signature` header) in constant time
 * via Web Crypto (`crypto.subtle.verify`) and returns the typed `PaymentWebhookEvent`.
 *
 * Canonicalizes `data.signatureKeys` sorted ascending by ASCII/UTF-16 code point with
 * strict RFC 3986 value-only percent-encoding (`%20`, `%7C`, `%21`, `%27`, `%28`, `%29`,
 * `%2A`), enforces the `requiredSignedFields` presence guard (defaulting to
 * `DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS`), and strictly ignores any `hash` / `data.hash`
 * field in the JSON body.
 *
 * Throws `KashierConfigError` if `paymentApiKey` or `options` are invalid, or
 * `KashierSignatureError` with structured `code` (`'MISSING_SIGNATURE'`, `'INVALID_HEX'`,
 * `'MALFORMED_PAYLOAD'`, `'MISSING_SIGNED_FIELDS'`, or `'SIGNATURE_MISMATCH'`) if
 * verification fails. Raw keys and signatures are never echoed in errors.
 *
 * @remarks
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` via `/v2/webhooks`
 *   does **NOT** deliver `'partial_refund'` (nor `'reject'`).
 * - **Outcome branching:** Failed payments still emit `event: 'pay'` with
 *   `data.status: 'FAILURE'` — always branch on `event.data.status`, never `event.event` alone.
 * - **Delivery ACK & idempotency:** Both HTTP `200` and HTTP `409` acknowledge delivery;
 *   deduplicate consumers on `(event.data.transactionId, event.data.status)`.
 */
export async function parsePaymentWebhook(
  input: WebhookVerificationInput,
  paymentApiKey: string,
  options?: VerifyPaymentWebhookOptions,
): Promise<PaymentWebhookEvent> {
  const trimmedKey = assertTrimmedApiKey(paymentApiKey, 'paymentApiKey');
  const requiredFields = resolvePaymentOptions(options);
  const verifiedInput = assertVerificationInput(input);
  const validSignature = validateSignatureHeader(verifiedInput.signature);
  const parsed = decodeAndParseRawBody(verifiedInput.rawBody);

  return parseDecodedPaymentWebhook(parsed, validSignature, trimmedKey, requiredFields);
}

/**
 * Verifies a Kashier payment webhook (`x-kashier-signature` header) in constant time
 * via Web Crypto (`crypto.subtle.verify`).
 *
 * Resolves `false` without throwing on blank/non-string `paymentApiKey`, invalid options,
 * missing or malformed signatures, invalid UTF-8/JSON, missing required signed fields,
 * or HMAC mismatches.
 *
 * @remarks
 * - **Exact-match event subscriptions:** Subscribing to `'refund'` does **NOT** deliver
 *   `'partial_refund'` (nor `'reject'`).
 * - **Outcome branching:** Failed payments still emit `event: 'pay'` with
 *   `data.status: 'FAILURE'` — always branch on `data.status`, never `event` alone.
 * - **Delivery ACK & idempotency:** Both HTTP `200` and HTTP `409` acknowledge delivery;
 *   deduplicate consumers on `(data.transactionId, data.status)`.
 */
export async function verifyPaymentWebhook(
  input: WebhookVerificationInput,
  paymentApiKey: string,
  options?: VerifyPaymentWebhookOptions,
): Promise<boolean> {
  try {
    await parsePaymentWebhook(input, paymentApiKey, options);
    return true;
  } catch {
    return false;
  }
}
