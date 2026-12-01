import { verifyHmacSha256Hex } from '../core/crypto';
import {
  isPlainRecord,
  KashierConfigError,
  KashierSignatureError,
  scrubString,
} from '../core/errors';
import {
  assertRequiredSignedFieldsPresent,
  assertTrimmedApiKey,
  assertVerificationInput,
  decodeAndParseRawBody,
  resolveRequiredSignedFields,
  validateSignatureHeader,
  validateSignatureKeysArray,
} from './shared';
import type {
  PayoutFinalityAssessment,
  PayoutFinalityInput,
  PayoutWebhookEvent,
  VerifyPayoutWebhookOptions,
  WebhookVerificationInput,
} from './types';

/**
 * Internal default required signed fields for flat payout webhooks (covers both
 * single transfers and batch transfers). Not exported from `src/webhooks/index.ts`.
 */
export const DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS: readonly string[] = Object.freeze([
  'status',
  'amount',
  'merchantId',
] as const);

const IN_PROGRESS_PAYOUT_STATUSES: ReadonlySet<string> = new Set([
  'PENDING',
  'INITIATED',
  'IN_TRANSIT',
  'PARTIALLY_TRANSFERRED',
]);

function resolvePayoutOptions(options: unknown): readonly string[] {
  if (options === undefined) {
    return DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS;
  }
  if (!isPlainRecord(options)) {
    throw new KashierConfigError('Invalid payout webhook options: must be a plain object.');
  }
  return resolveRequiredSignedFields(
    options.requiredSignedFields,
    'requiredSignedFields',
    DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS,
  );
}

/**
 * Internal helper shared with `dispatch.ts` to avoid double JSON parsing.
 * Not exported from `src/webhooks/index.ts` or `src/index.ts`.
 */
export async function parseDecodedPayoutWebhook(
  parsed: Record<string, unknown>,
  signature: unknown,
  transferApiKey: unknown,
  requiredFields: readonly string[],
): Promise<PayoutWebhookEvent> {
  const trimmedKey = assertTrimmedApiKey(transferApiKey, 'transferApiKey');
  const validSignature = validateSignatureHeader(signature);

  if (typeof parsed.event === 'string' && isPlainRecord(parsed.data)) {
    throw new KashierSignatureError(
      'Malformed payout webhook payload: expected a flat payout object, not a payment { event, data } envelope.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }

  if (typeof parsed.status !== 'string' || parsed.status.trim().length === 0) {
    throw new KashierSignatureError(
      'Malformed payout webhook payload: status must be a non-empty string.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }

  const signatureKeys = validateSignatureKeysArray(parsed.signatureKeys, parsed);
  assertRequiredSignedFieldsPresent(signatureKeys, parsed, requiredFields);

  // Payout webhooks sign fields in exact `signatureKeys` array order with raw, unencoded values.
  const canonicalPayload = signatureKeys
    .map((key) => `${key}=${String(parsed[key] as string | number | boolean)}`)
    .join('&');

  const isValid = await verifyHmacSha256Hex(trimmedKey, canonicalPayload, validSignature);
  if (!isValid) {
    throw new KashierSignatureError('Payout webhook signature verification failed.', {
      code: 'SIGNATURE_MISMATCH',
    });
  }

  return parsed as unknown as PayoutWebhookEvent;
}

/**
 * Verifies a Kashier payout webhook (`x-kashier-signature` header) in constant time
 * via Web Crypto (`crypto.subtle.verify`) and returns the typed `PayoutWebhookEvent`.
 *
 * Signs flat top-level `signatureKeys` in **exact array order** with **raw, unencoded**
 * stringified values using `transferApiKey` (Kashier's API key literally named `'transfer'`),
 * and enforces `requiredSignedFields` (defaulting to `['status', 'amount', 'merchantId']`).
 *
 * Throws `KashierConfigError` if `transferApiKey` or `options` are invalid, or
 * `KashierSignatureError` with structured `code` (`'MISSING_SIGNATURE'`, `'INVALID_HEX'`,
 * `'MALFORMED_PAYLOAD'`, `'MISSING_SIGNED_FIELDS'`, or `'SIGNATURE_MISMATCH'`) if
 * verification fails. Raw keys and signatures are never echoed in errors.
 *
 * @remarks
 * Always inspect payout finality via `isPayoutFinal(event)` or `getPayoutFinalityStatus(event)` —
 * `status === 'TRANSFERRED'` is **NOT** final while `openForReturn` is `true` or omitted.
 */
export async function parsePayoutWebhook(
  input: WebhookVerificationInput,
  transferApiKey: string,
  options?: VerifyPayoutWebhookOptions,
): Promise<PayoutWebhookEvent> {
  const trimmedKey = assertTrimmedApiKey(transferApiKey, 'transferApiKey');
  const requiredFields = resolvePayoutOptions(options);
  const verifiedInput = assertVerificationInput(input);
  const validSignature = validateSignatureHeader(verifiedInput.signature);
  const parsed = decodeAndParseRawBody(verifiedInput.rawBody);

  return parseDecodedPayoutWebhook(parsed, validSignature, trimmedKey, requiredFields);
}

/**
 * Verifies a Kashier payout webhook (`x-kashier-signature` header) in constant time
 * via Web Crypto (`crypto.subtle.verify`).
 *
 * Resolves `false` without throwing on blank/non-string `transferApiKey`, invalid options,
 * missing or malformed signatures, payment `{ event, data }` envelopes, missing required
 * signed fields, or HMAC mismatches.
 */
export async function verifyPayoutWebhook(
  input: WebhookVerificationInput,
  transferApiKey: string,
  options?: VerifyPayoutWebhookOptions,
): Promise<boolean> {
  try {
    await parsePayoutWebhook(input, transferApiKey, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure, synchronous, fail-closed payout finality evaluator for Kashier transfers.
 *
 * Never performs I/O and never throws. Returns `isFinal: true` **only** for:
 * - `status === 'TRANSFERRED'` with `openForReturn === false` (`outcome: 'final_transferred'`, `isSettledFinal: true`), or
 * - `status === 'FAILED'` (`outcome: 'final_failed'`, `isSettledFinal: false`).
 *
 * When `status === 'TRANSFERRED'` and `openForReturn !== false` (`true`, omitted, `null`, or
 * non-boolean), fails closed with `outcome: 'returnable_transferred'`, `isFinal: false`, and
 * `isReturnable: true`.
 */
export function getPayoutFinalityStatus(input: PayoutFinalityInput): PayoutFinalityAssessment {
  if (!isPlainRecord(input)) {
    return {
      outcome: 'unknown',
      isFinal: false,
      isSettledFinal: false,
      isReturnable: false,
      status: undefined,
      openForReturn: undefined,
      reason: 'Input is not a valid payout object.',
    };
  }

  let rawStatus: unknown;
  let rawOpenForReturn: unknown;
  try {
    rawStatus = input.status;
    rawOpenForReturn = input.openForReturn;
  } catch {
    return {
      outcome: 'unknown',
      isFinal: false,
      isSettledFinal: false,
      isReturnable: false,
      status: undefined,
      openForReturn: undefined,
      reason: 'Failed to read payout finality properties.',
    };
  }

  const status = typeof rawStatus === 'string' ? rawStatus.trim() : undefined;
  const openForReturn = typeof rawOpenForReturn === 'boolean' ? rawOpenForReturn : undefined;

  if (status === undefined || status.length === 0) {
    return {
      outcome: 'unknown',
      isFinal: false,
      isSettledFinal: false,
      isReturnable: false,
      status: undefined,
      openForReturn,
      reason: 'Missing or blank payout status.',
    };
  }

  if (status === 'TRANSFERRED') {
    if (openForReturn === false) {
      return {
        outcome: 'final_transferred',
        isFinal: true,
        isSettledFinal: true,
        isReturnable: false,
        status,
        openForReturn: false,
        reason: "Payout status 'TRANSFERRED' with openForReturn === false is irrevocably settled.",
      };
    }

    return {
      outcome: 'returnable_transferred',
      isFinal: false,
      isSettledFinal: false,
      isReturnable: true,
      status,
      openForReturn,
      reason:
        openForReturn === true
          ? "Payout status 'TRANSFERRED' is still open for return (openForReturn === true); not final."
          : "Payout status 'TRANSFERRED' lacks explicit openForReturn === false; failing closed as returnable.",
    };
  }

  if (status === 'FAILED') {
    return {
      outcome: 'final_failed',
      isFinal: true,
      isSettledFinal: false,
      isReturnable: false,
      status,
      openForReturn,
      reason: "Payout status 'FAILED' is terminal.",
    };
  }

  if (IN_PROGRESS_PAYOUT_STATUSES.has(status)) {
    return {
      outcome: 'in_progress',
      isFinal: false,
      isSettledFinal: false,
      isReturnable: false,
      status,
      openForReturn,
      reason: `Payout status '${status}' is still in progress.`,
    };
  }

  const safeStatus = scrubString(status.slice(0, 64));
  return {
    outcome: 'unknown',
    isFinal: false,
    isSettledFinal: false,
    isReturnable: false,
    status,
    openForReturn,
    reason: `Unrecognized payout status '${safeStatus}'; failing closed.`,
  };
}

/**
 * Pure, synchronous, fail-closed payout finality predicate.
 * Strictly equivalent to `getPayoutFinalityStatus(input).isFinal`.
 */
export function isPayoutFinal(input: PayoutFinalityInput): boolean {
  return getPayoutFinalityStatus(input).isFinal;
}
