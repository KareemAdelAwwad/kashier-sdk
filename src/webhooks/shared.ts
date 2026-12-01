import { HEX_64_REGEX } from '../core/crypto';
import { isPlainRecord, KashierConfigError, KashierSignatureError } from '../core/errors';
import type { WebhookVerificationInput } from './types';

const FORBIDDEN_PROPERTY_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function assertTrimmedApiKey(value: unknown, keyName: string): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${keyName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${keyName}: must be a non-empty string.`);
  }
  return trimmed;
}

export function resolveRequiredSignedFields(
  fields: unknown,
  optionName: string,
  defaultFields: readonly string[],
): readonly string[] {
  if (fields === undefined) {
    return defaultFields;
  }
  if (!Array.isArray(fields)) {
    throw new KashierConfigError(`Invalid ${optionName}: must be an array of non-empty strings.`);
  }
  for (const field of fields) {
    if (typeof field !== 'string' || field.trim().length === 0) {
      throw new KashierConfigError(
        `Invalid ${optionName}: every field name must be a non-empty string.`,
      );
    }
    if (FORBIDDEN_PROPERTY_KEYS.has(field) || FORBIDDEN_PROPERTY_KEYS.has(field.trim())) {
      throw new KashierConfigError(`Invalid ${optionName}: forbidden property name.`);
    }
  }
  return fields as readonly string[];
}

export function assertVerificationInput(input: unknown): WebhookVerificationInput {
  if (!isPlainRecord(input)) {
    throw new KashierSignatureError(
      'Malformed webhook input: expected an object with rawBody and signature.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }
  return input as unknown as WebhookVerificationInput;
}

export function validateSignatureHeader(signature: unknown): string {
  if (typeof signature !== 'string' || signature.trim().length === 0) {
    throw new KashierSignatureError('Missing webhook signature header.', {
      code: 'MISSING_SIGNATURE',
    });
  }
  if (!HEX_64_REGEX.test(signature)) {
    throw new KashierSignatureError(
      'Invalid webhook signature format: expected a 64-character hex digest.',
      { code: 'INVALID_HEX' },
    );
  }
  return signature;
}

export function decodeAndParseRawBody(rawBody: unknown): Record<string, unknown> {
  let rawText: string;
  if (typeof rawBody === 'string') {
    rawText = rawBody;
  } else if (rawBody instanceof Uint8Array) {
    try {
      rawText = UTF8_FATAL_DECODER.decode(rawBody);
    } catch {
      throw new KashierSignatureError('Malformed webhook payload: invalid UTF-8 byte sequence.', {
        code: 'MALFORMED_PAYLOAD',
      });
    }
  } else {
    throw new KashierSignatureError(
      'Malformed webhook payload: rawBody must be a string or Uint8Array.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new KashierSignatureError('Malformed webhook payload: invalid JSON.', {
      code: 'MALFORMED_PAYLOAD',
    });
  }

  if (!isPlainRecord(parsed)) {
    throw new KashierSignatureError(
      'Malformed webhook payload: JSON root must be a plain object.',
      {
        code: 'MALFORMED_PAYLOAD',
      },
    );
  }

  return parsed;
}

export function isOwnPrimitive(record: Record<string, unknown>, key: string): boolean {
  if (FORBIDDEN_PROPERTY_KEYS.has(key) || !Object.hasOwn(record, key)) {
    return false;
  }
  const value = record[key];
  return (
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean'
  );
}

export function validateSignatureKeysArray(
  keys: unknown,
  target: Record<string, unknown>,
): readonly string[] {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new KashierSignatureError(
      'Malformed webhook payload: signatureKeys must be a non-empty array of field names.',
      { code: 'MALFORMED_PAYLOAD' },
    );
  }
  const seen = new Set<string>();
  for (const key of keys) {
    if (typeof key !== 'string' || key.trim().length === 0 || FORBIDDEN_PROPERTY_KEYS.has(key)) {
      throw new KashierSignatureError(
        'Malformed webhook payload: signatureKeys contains an invalid key.',
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    if (seen.has(key)) {
      throw new KashierSignatureError(
        'Malformed webhook payload: signatureKeys contains duplicate keys.',
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
    seen.add(key);
    if (!isOwnPrimitive(target, key)) {
      throw new KashierSignatureError(
        'Malformed webhook payload: every field in signatureKeys must reference an own primitive property.',
        { code: 'MALFORMED_PAYLOAD' },
      );
    }
  }
  return keys as readonly string[];
}

export function assertRequiredSignedFieldsPresent(
  signatureKeys: readonly string[],
  target: Record<string, unknown>,
  requiredFields: readonly string[],
): void {
  if (requiredFields.length === 0) {
    return;
  }
  const signedSet = new Set(signatureKeys);
  for (const field of requiredFields) {
    if (!signedSet.has(field) || !isOwnPrimitive(target, field)) {
      throw new KashierSignatureError(
        `Webhook signature does not cover required field "${field}".`,
        { code: 'MISSING_SIGNED_FIELDS' },
      );
    }
  }
}
