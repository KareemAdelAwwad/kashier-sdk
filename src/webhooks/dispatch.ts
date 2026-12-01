import { isPlainRecord, KashierConfigError, KashierSignatureError } from '../core/errors';
import { parseDecodedPaymentWebhook } from './payment';
import { DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS, parseDecodedPayoutWebhook } from './payout';
import {
  assertTrimmedApiKey,
  assertVerificationInput,
  decodeAndParseRawBody,
  resolveRequiredSignedFields,
  validateSignatureHeader,
} from './shared';
import {
  DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
  type VerifiedWebhookEvent,
  type VerifyWebhookKeys,
  type VerifyWebhookOptions,
  type WebhookVerificationInput,
} from './types';

function resolveUnifiedOptions(options: unknown): {
  readonly paymentRequiredFields: readonly string[];
  readonly payoutRequiredFields: readonly string[];
} {
  if (options === undefined) {
    return {
      paymentRequiredFields: DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
      payoutRequiredFields: DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS,
    };
  }
  if (!isPlainRecord(options)) {
    throw new KashierConfigError('Invalid webhook verification options: must be a plain object.');
  }
  return {
    paymentRequiredFields: resolveRequiredSignedFields(
      options.paymentRequiredSignedFields,
      'paymentRequiredSignedFields',
      DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
    ),
    payoutRequiredFields: resolveRequiredSignedFields(
      options.payoutRequiredSignedFields,
      'payoutRequiredSignedFields',
      DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS,
    ),
  };
}

/**
 * Discriminates a mixed-endpoint Kashier webhook payload (`{ event, data }` payment
 * envelope vs. flat payout object), verifies its `x-kashier-signature` header in
 * constant time using the matched key (`paymentApiKey` or `transferApiKey`), and returns
 * a discriminated `VerifiedWebhookEvent` (`{ kind: 'payment', event }` or
 * `{ kind: 'payout', event }`).
 *
 * Parses `rawBody` once and rejects ambiguous payloads carrying both payment and payout
 * shapes with `KashierSignatureError(code: 'UNKNOWN_PAYLOAD_SHAPE')`.
 *
 * Throws `KashierConfigError` if `keys`, `options`, or the matched kind's API key is
 * missing/invalid, or `KashierSignatureError` with structured `code`
 * (`'MALFORMED_PAYLOAD'`, `'UNKNOWN_PAYLOAD_SHAPE'`, `'MISSING_SIGNATURE'`,
 * `'INVALID_HEX'`, `'MISSING_SIGNED_FIELDS'`, or `'SIGNATURE_MISMATCH'`) if verification fails.
 */
export async function parseWebhook(
  input: WebhookVerificationInput,
  keys: VerifyWebhookKeys,
  options?: VerifyWebhookOptions,
): Promise<VerifiedWebhookEvent> {
  if (!isPlainRecord(keys)) {
    throw new KashierConfigError(
      'Invalid webhook keys: must be an object containing paymentApiKey and/or transferApiKey.',
    );
  }
  const { paymentRequiredFields, payoutRequiredFields } = resolveUnifiedOptions(options);
  const verifiedInput = assertVerificationInput(input);
  const validSignature = validateSignatureHeader(verifiedInput.signature);
  const parsed = decodeAndParseRawBody(verifiedInput.rawBody);

  const isPaymentShape =
    typeof parsed.event === 'string' &&
    parsed.event.trim().length > 0 &&
    isPlainRecord(parsed.data) &&
    Array.isArray(parsed.data.signatureKeys) &&
    !Array.isArray(parsed.signatureKeys);

  const isPayoutShape =
    Array.isArray(parsed.signatureKeys) &&
    !(typeof parsed.event === 'string' && isPlainRecord(parsed.data));

  if (isPaymentShape) {
    const paymentApiKey = assertTrimmedApiKey(keys.paymentApiKey, 'paymentApiKey');
    const event = await parseDecodedPaymentWebhook(
      parsed,
      validSignature,
      paymentApiKey,
      paymentRequiredFields,
    );
    return { kind: 'payment', event };
  }

  if (isPayoutShape) {
    const transferApiKey = assertTrimmedApiKey(keys.transferApiKey, 'transferApiKey');
    const event = await parseDecodedPayoutWebhook(
      parsed,
      validSignature,
      transferApiKey,
      payoutRequiredFields,
    );
    return { kind: 'payout', event };
  }

  throw new KashierSignatureError('Unrecognized or ambiguous webhook payload shape.', {
    code: 'UNKNOWN_PAYLOAD_SHAPE',
  });
}

/**
 * Discriminates and verifies a mixed-endpoint Kashier webhook payload in constant time.
 *
 * Resolves `false` without throwing on missing/invalid keys, invalid options,
 * malformed or unrecognized/ambiguous payloads, missing or invalid signatures,
 * missing required signed fields, or HMAC mismatches.
 */
export async function verifyWebhook(
  input: WebhookVerificationInput,
  keys: VerifyWebhookKeys,
  options?: VerifyWebhookOptions,
): Promise<boolean> {
  try {
    await parseWebhook(input, keys, options);
    return true;
  } catch {
    return false;
  }
}
