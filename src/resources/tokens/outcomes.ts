import { isPlainRecord, KashierApiError } from '../../core/errors';
import {
  type PayWithTokenResult,
  TOKEN_CHARGE_ERROR_CODES,
  type TokenChargeAssessment,
  type TokenChargeOutcomeInput,
} from './pay-types';

const MEEZA_CODE = TOKEN_CHARGE_ERROR_CODES.MEEZA_NOT_ALLOWED;
const MEEZA_WORD_REGEX = /\bMEEZA_NOT_ALLOWED\b/;

const CAPTURED_STATUSES = new Set(['CAPTURED', 'AUTHORIZED']);
const DECLINED_STATUSES = new Set(['FAILED', 'FAILURE', 'REJECTED', 'DECLINED']);
const PENDING_STATUSES = new Set(['PENDING', 'INITIATED']);

function matchesMeezaExact(value: unknown): boolean {
  return typeof value === 'string' && value.trim() === MEEZA_CODE;
}

function matchesMeezaText(value: unknown): boolean {
  return typeof value === 'string' && (value.trim() === MEEZA_CODE || MEEZA_WORD_REGEX.test(value));
}

function readLocalizedMessagesHasMeeza(value: unknown): boolean {
  if (!isPlainRecord(value)) {
    return false;
  }
  return matchesMeezaText(value.en) || matchesMeezaText(value.ar);
}

function readErrorFieldHasMeeza(value: unknown, seen: WeakSet<object>): boolean {
  if (matchesMeezaText(value)) {
    return true;
  }
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (value instanceof Error) {
    return matchesMeezaText(value.message) || readErrorFieldHasMeeza(value.cause, seen);
  }
  if (!isPlainRecord(value)) {
    return false;
  }
  if (
    matchesMeezaExact(value.code) ||
    matchesMeezaText(value.cause) ||
    matchesMeezaText(value.message) ||
    matchesMeezaText(value.explanation) ||
    readLocalizedMessagesHasMeeza(value.messages)
  ) {
    return true;
  }
  return false;
}

function inspectMoreInfoHasMeeza(value: unknown, seen: WeakSet<object>): boolean {
  if (matchesMeezaText(value)) {
    return true;
  }
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => inspectMoreInfoHasMeeza(item, seen));
  }
  if (isPlainRecord(value)) {
    return Object.values(value).some((entry) => inspectMoreInfoHasMeeza(entry, seen));
  }
  return false;
}

function inspectMeezaInternal(value: unknown, seen: WeakSet<object>): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string') {
    return matchesMeezaText(value);
  }
  if (typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);

  if (value instanceof KashierApiError) {
    if (
      matchesMeezaExact(value.code) ||
      matchesMeezaText(value.message) ||
      readErrorFieldHasMeeza(value.cause, seen) ||
      readLocalizedMessagesHasMeeza(value.messages) ||
      (value.moreInfo !== undefined && inspectMoreInfoHasMeeza(value.moreInfo, seen))
    ) {
      return true;
    }
    return value.rawBody !== undefined ? inspectMeezaInternal(value.rawBody, seen) : false;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (inspectMeezaInternal(item, seen)) {
        return true;
      }
    }
    return false;
  }

  const record = value as Record<string, unknown>;
  if (
    matchesMeezaExact(record.code) ||
    matchesMeezaExact(record.status) ||
    matchesMeezaExact(record.transactionResponseCode) ||
    matchesMeezaText(record.message) ||
    matchesMeezaText(record.transactionResponseMessage) ||
    readErrorFieldHasMeeza(record.cause, seen) ||
    readErrorFieldHasMeeza(record.error, seen) ||
    readLocalizedMessagesHasMeeza(record.messages) ||
    readLocalizedMessagesHasMeeza(record.transactionResponseMessage) ||
    (record.moreInfo !== undefined && inspectMoreInfoHasMeeza(record.moreInfo, seen)) ||
    (record.more_info !== undefined && inspectMoreInfoHasMeeza(record.more_info, seen))
  ) {
    return true;
  }

  if (record.response !== undefined && inspectMeezaInternal(record.response, seen)) {
    return true;
  }

  if (record.rawBody !== undefined && inspectMeezaInternal(record.rawBody, seen)) {
    return true;
  }

  return false;
}

/**
 * Pure synchronous fail-closed guard detecting `MEEZA_NOT_ALLOWED` across HTTP `200`
 * `PayWithTokenResult` payloads and caught `KashierApiError` instances (`AD-33`).
 *
 * @remarks
 * Never throws, even on `null`, primitives, circular objects, or hostile getters.
 */
export function isMeezaNotAllowed(input: unknown): boolean {
  try {
    return inspectMeezaInternal(input, new WeakSet<object>());
  } catch {
    return false;
  }
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractOutcomeFields(input: unknown): {
  readonly responseRecord: Record<string, unknown> | undefined;
  readonly topStatus: string | undefined;
  readonly topResult: string | undefined;
  readonly responseStatus: string | undefined;
  readonly responseResult: string | undefined;
  readonly rawStatus: string | undefined;
  readonly txCode: string | undefined;
  readonly redirectUrl: string | undefined;
} {
  let target: Record<string, unknown> | undefined;
  let fallback: Record<string, unknown> | undefined;
  let errorCode: string | undefined;

  if (input instanceof KashierApiError) {
    errorCode = readNonEmptyString(input.code);
    if (isPlainRecord(input.rawBody)) {
      target = input.rawBody;
    }
  } else if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    target = record;
    errorCode = readNonEmptyString(record.code);
    if (isPlainRecord(record.rawBody)) {
      fallback = record.rawBody;
    }
  }

  const responseRecord =
    (target !== undefined && isPlainRecord(target.response) ? target.response : undefined) ??
    (fallback !== undefined && isPlainRecord(fallback.response) ? fallback.response : undefined);

  const rawTopStatus =
    (target !== undefined ? readNonEmptyString(target.status) : undefined) ??
    (fallback !== undefined ? readNonEmptyString(fallback.status) : undefined);
  const rawResponseStatus =
    responseRecord !== undefined ? readNonEmptyString(responseRecord.status) : undefined;
  const rawTopResult =
    (target !== undefined ? readNonEmptyString(target.result) : undefined) ??
    (fallback !== undefined ? readNonEmptyString(fallback.result) : undefined);
  const rawResponseResult =
    responseRecord !== undefined ? readNonEmptyString(responseRecord.result) : undefined;

  const txCode =
    (responseRecord !== undefined
      ? readNonEmptyString(responseRecord.transactionResponseCode)
      : undefined) ??
    (target !== undefined ? readNonEmptyString(target.transactionResponseCode) : undefined) ??
    (fallback !== undefined ? readNonEmptyString(fallback.transactionResponseCode) : undefined) ??
    errorCode;

  const redirectUrl =
    (responseRecord !== undefined && isPlainRecord(responseRecord.authentication)
      ? readNonEmptyString(responseRecord.authentication.redirectUrl)
      : undefined) ??
    (target !== undefined && isPlainRecord(target.authentication)
      ? readNonEmptyString(target.authentication.redirectUrl)
      : undefined) ??
    (fallback !== undefined && isPlainRecord(fallback.authentication)
      ? readNonEmptyString(fallback.authentication.redirectUrl)
      : undefined);

  return {
    responseRecord,
    topStatus: rawTopStatus?.toUpperCase(),
    topResult: rawTopResult?.toUpperCase(),
    responseStatus: rawResponseStatus?.toUpperCase(),
    responseResult: rawResponseResult?.toUpperCase(),
    rawStatus: rawResponseStatus ?? rawTopStatus,
    txCode,
    redirectUrl,
  };
}

/**
 * Pure synchronous fail-closed classifier for `PayWithTokenResult` payloads and
 * caught `KashierApiError` instances (`AD-33`).
 *
 * @remarks
 * Never throws. Unknown or malformed inputs classify fail-closed as `'unknown'`.
 */
export function getTokenChargeOutcome(
  input: PayWithTokenResult | TokenChargeOutcomeInput,
): TokenChargeAssessment {
  try {
    const fields = extractOutcomeFields(input);

    // 1. MEEZA_NOT_ALLOWED takes precedence over generic failure/unknown envelopes
    if (isMeezaNotAllowed(input)) {
      return {
        outcome: 'declined',
        isCaptured: false,
        requires3DS: false,
        redirectUrl: undefined,
        isMeezaNotAllowed: true,
        status: fields.rawStatus,
        transactionResponseCode: fields.txCode,
        reason:
          'Charge declined: Meeza cards are not allowed for this token/recurring operation (MEEZA_NOT_ALLOWED).',
      };
    }

    const effectiveStatus = fields.responseStatus ?? fields.topStatus;
    const effectiveResult =
      fields.responseRecord !== undefined ? fields.responseResult : fields.topResult;
    const isApiError = input instanceof KashierApiError;
    const hasTopFailure =
      (fields.topStatus !== undefined && DECLINED_STATUSES.has(fields.topStatus)) ||
      fields.topResult === 'FAILURE';
    const isTerminalDecline =
      (fields.responseStatus !== undefined && DECLINED_STATUSES.has(fields.responseStatus)) ||
      fields.responseResult === 'FAILURE' ||
      hasTopFailure;
    const isTerminalCapture =
      !isApiError &&
      !isTerminalDecline &&
      effectiveStatus !== undefined &&
      CAPTURED_STATUSES.has(effectiveStatus) &&
      (effectiveResult === 'SUCCESS' || effectiveResult === undefined);

    // 2. 3DS authentication required (never overrides terminal failure, API error, or capture)
    if (
      !isApiError &&
      !isTerminalDecline &&
      !isTerminalCapture &&
      (fields.responseStatus === 'AUTHENTICATION_INITIATED' ||
        fields.topStatus === 'AUTHENTICATION_INITIATED' ||
        fields.txCode?.toUpperCase() === 'AUTHENTICATION_IN_PROGRESS' ||
        fields.redirectUrl !== undefined)
    ) {
      return {
        outcome: 'authentication_required',
        isCaptured: false,
        requires3DS: true,
        redirectUrl: fields.redirectUrl,
        isMeezaNotAllowed: false,
        status: fields.rawStatus,
        transactionResponseCode: fields.txCode,
        reason: '3DS authentication is required before the token charge can complete.',
      };
    }

    // 3. Captured / Authorized (never overrides KashierApiError or top-level FAILURE)
    if (isTerminalCapture) {
      return {
        outcome: 'captured',
        isCaptured: true,
        requires3DS: false,
        redirectUrl: undefined,
        isMeezaNotAllowed: false,
        status: fields.rawStatus,
        transactionResponseCode: fields.txCode,
        reason:
          effectiveStatus === 'AUTHORIZED'
            ? 'Token charge was authorized.'
            : 'Token charge was captured.',
      };
    }

    // 4. Declined / Failed
    if (isTerminalDecline) {
      return {
        outcome: 'declined',
        isCaptured: false,
        requires3DS: false,
        redirectUrl: undefined,
        isMeezaNotAllowed: false,
        status: fields.rawStatus,
        transactionResponseCode: fields.txCode,
        reason: 'Token charge was declined or failed.',
      };
    }

    // 5. Pending / Initiated
    if (effectiveStatus !== undefined && PENDING_STATUSES.has(effectiveStatus)) {
      return {
        outcome: 'pending',
        isCaptured: false,
        requires3DS: false,
        redirectUrl: undefined,
        isMeezaNotAllowed: false,
        status: fields.rawStatus,
        transactionResponseCode: fields.txCode,
        reason:
          'Token charge is still pending; reconcile via client.orders.search() before retrying.',
      };
    }

    // 6. Fail-closed unknown
    return {
      outcome: 'unknown',
      isCaptured: false,
      requires3DS: false,
      redirectUrl: undefined,
      isMeezaNotAllowed: false,
      status: fields.rawStatus,
      transactionResponseCode: fields.txCode,
      reason:
        'Token charge outcome is unrecognized or malformed; do not blindly retry without reconciling.',
    };
  } catch {
    return {
      outcome: 'unknown',
      isCaptured: false,
      requires3DS: false,
      redirectUrl: undefined,
      isMeezaNotAllowed: false,
      status: undefined,
      transactionResponseCode: undefined,
      reason:
        'Token charge outcome is unrecognized or malformed; do not blindly retry without reconciling.',
    };
  }
}
