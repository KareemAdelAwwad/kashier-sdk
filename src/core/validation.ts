import type { ChargeCurrency } from '../types/common';
import { KashierConfigError } from './errors';

const VALID_CHARGE_CURRENCIES: ReadonlySet<string> = new Set<ChargeCurrency>([
  'EGP',
  'USD',
  'GBP',
  'EUR',
]);

const ISO_8601_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;

const HAS_TIMEZONE_PATTERN = /(?:[Zz]|[+-]\d{2}:?\d{2})$/;

/**
 * Options for `requirePathSegment`.
 */
export interface RequirePathSegmentOptions {
  /**
   * When `true`, allows `/` and `\` characters inside the segment (which are still
   * percent-encoded by callers via `encodeURIComponent`) while still rejecting
   * empty strings, `"."`, `".."`, control characters, and lone UTF-16 surrogates.
   * Defaults to `false` (strict single path segment).
   */
  readonly allowSlashes?: boolean | undefined;
}

/**
 * Validates that `value` is a non-empty string after trimming and returns the trimmed string.
 * Never echoes raw input values in error messages.
 */
export function requireTrimmedString(value: unknown, fieldName: string): string {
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
 * Returns `true` if `value` contains ASCII control characters (`<= 0x1f` or `0x7f`).
 */
export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a URL path segment (such as a resource ID), rejecting empty/whitespace,
 * `"."`, `".."`, path separators (`/` and `\` unless `allowSlashes: true`),
 * ASCII control characters, and invalid UTF-16 surrogates.
 */
export function requirePathSegment(
  value: unknown,
  fieldName: string,
  options?: RequirePathSegmentOptions,
): string {
  if (typeof value === 'string' && hasControlChars(value)) {
    throw new KashierConfigError(`Invalid ${fieldName}: control characters are not allowed.`);
  }
  const trimmed = requireTrimmedString(value, fieldName);
  if (trimmed === '.' || trimmed === '..') {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path traversal segments "." and ".." are not allowed.`,
    );
  }
  if (/\\/.test(trimmed)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path separators "/" and "\\" are not allowed.`,
    );
  }
  if (options?.allowSlashes === true) {
    if (trimmed.split('/').some((segment) => segment === '.' || segment === '..')) {
      throw new KashierConfigError(
        `Invalid ${fieldName}: path traversal segments "." and ".." are not allowed.`,
      );
    }
  } else if (trimmed.includes('/')) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path separators "/" and "\\" are not allowed.`,
    );
  }
  try {
    encodeURIComponent(trimmed);
  } catch {
    throw new KashierConfigError(`Invalid ${fieldName}: contains invalid Unicode.`);
  }
  return trimmed;
}

/**
 * Validates a raw `http://` or `https://` URL without whitespace or control characters.
 */
export function requireHttpUrl(value: unknown, fieldName: string): string {
  if (typeof value === 'string' && hasControlChars(value)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  const trimmed = requireTrimmedString(value, fieldName);
  if (/\s/.test(trimmed) || !/^https?:\/\//i.test(trimmed) || /^https?:\/\/[/\\]/i.test(trimmed)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0
  ) {
    throw new KashierConfigError(`Invalid ${fieldName}: URL protocol must be http: or https:.`);
  }
  return trimmed;
}

/**
 * Validates a raw `https://` URL without whitespace or control characters.
 */
export function requireHttpsUrl(value: unknown, fieldName: string): string {
  if (typeof value === 'string' && hasControlChars(value)) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid https:// URL.`);
  }
  const trimmed = requireTrimmedString(value, fieldName);
  if (/\s/.test(trimmed) || !/^https:\/\//i.test(trimmed) || /^https:\/\/[/\\]/i.test(trimmed)) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid https:// URL.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid https:// URL.`);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid https:// URL.`);
  }
  return trimmed;
}

/**
 * Validates that `value` is a positive integer (`>= 1`).
 */
export function requirePositiveInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a positive integer >= 1.`);
  }
  return value;
}

/**
 * Validates that `value` is a non-negative integer (`>= 0`).
 */
export function requireNonNegativeInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-negative integer.`);
  }
  return value;
}

/**
 * Validates that `value` is a positive finite number (`> 0`).
 */
export function requirePositiveFiniteNumber(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a finite positive number.`);
  }
  return value;
}

/**
 * Validates that `value` is a non-negative finite number (`>= 0`).
 */
export function requireNonNegativeFiniteNumber(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a finite number >= 0.`);
  }
  return value;
}

/**
 * Validates that `value` is a boolean.
 */
export function requireBoolean(value: unknown, fieldName: string): boolean {
  if (typeof value !== 'boolean') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a boolean.`);
  }
  return value;
}

/**
 * Validates that `value` is a Kashier sort direction (`1` or `-1`).
 */
export function requireSortType(value: unknown, fieldName = 'sortType'): 1 | -1 {
  if (value !== 1 && value !== -1) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be 1 or -1.`);
  }
  return value;
}

/**
 * Validates that `value` is a chargeable Kashier currency (`'EGP' | 'USD' | 'GBP' | 'EUR'`).
 */
export function requireChargeCurrency(value: unknown, fieldName = 'currency'): ChargeCurrency {
  if (typeof value !== 'string' || !VALID_CHARGE_CURRENCIES.has(value)) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be one of 'EGP', 'USD', 'GBP', or 'EUR'.`,
    );
  }
  return value as ChargeCurrency;
}

/**
 * Validates and serializes a `Date` or ISO 8601 date/timestamp string.
 */
export function serializeIsoDate(value: unknown, fieldName: string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new KashierConfigError(`Invalid ${fieldName}: Date instance is invalid.`);
    }
    return value.toISOString();
  }

  const trimmed = requireTrimmedString(value, fieldName);
  const match = ISO_8601_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a valid ISO 8601 date string or Date.`,
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dateCheck = new Date(0);
  dateCheck.setUTCFullYear(year, month - 1, day);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a valid ISO 8601 calendar date.`);
  }

  if (match[4] !== undefined && match[5] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      throw new KashierConfigError(`Invalid ${fieldName}: time component is out of range.`);
    }
  }

  if (match[9] !== undefined && match[10] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new KashierConfigError(`Invalid ${fieldName}: timezone offset is out of range.`);
    }
  }

  if (Number.isNaN(Date.parse(trimmed))) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a valid ISO 8601 date string or Date.`,
    );
  }

  return trimmed;
}

function parseIsoForRangeComparison(iso: string): number {
  const hasTime = iso.includes('T') || iso.includes('t');
  const normalized = hasTime && !HAS_TIMEZONE_PATTERN.test(iso) ? `${iso}Z` : iso;
  return Date.parse(normalized);
}

/**
 * Validates that `startDate` is not chronologically after `endDate` when both are provided.
 */
export function validateDateRange(
  startDate: string | undefined,
  endDate: string | undefined,
  startField = 'startDate',
  endField = 'endDate',
): void {
  if (startDate === undefined || endDate === undefined) {
    return;
  }
  const startMs = parseIsoForRangeComparison(startDate);
  const endMs = parseIsoForRangeComparison(endDate);
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs > endMs) {
    throw new KashierConfigError(
      `Invalid date range: ${startField} must not be after ${endField}.`,
    );
  }
}
