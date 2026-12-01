import { isPlainRecord, KashierConfigError } from '../../core/errors';
import type { KashierMode } from '../../core/types';
import type { CreateWebhookParams, TestWebhookParams, UpdateWebhookParams } from './types';

const FORBIDDEN_HEADER_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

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

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function requirePathId(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (trimmed === '.' || trimmed === '..') {
    throw new KashierConfigError(
      `Invalid ${fieldName}: path traversal segments "." and ".." are not allowed.`,
    );
  }
  if (hasControlChars(trimmed)) {
    throw new KashierConfigError(`Invalid ${fieldName}: control characters are not allowed.`);
  }
  try {
    encodeURIComponent(trimmed);
  } catch {
    throw new KashierConfigError(`Invalid ${fieldName}: contains invalid Unicode.`);
  }
  return trimmed;
}

export function requireHttpsUrl(value: unknown, fieldName: string): string {
  const trimmed = requireTrimmedString(value, fieldName);
  if (
    /\s/.test(trimmed) ||
    hasControlChars(trimmed) ||
    !/^https:\/\//i.test(trimmed) ||
    /^https:\/\/[/\\]/i.test(trimmed)
  ) {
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

function requireEvents(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new KashierConfigError('Invalid events: must be a non-empty array of event names.');
  }
  const normalized: string[] = [];
  for (let i = 0; i < value.length; i++) {
    normalized.push(requireTrimmedString(value[i], `events[${i}]`));
  }
  return normalized;
}

function requireMode(value: unknown): KashierMode {
  if (value !== 'test' && value !== 'live') {
    throw new KashierConfigError("Invalid mode: must be 'test' or 'live'.");
  }
  return value;
}

function requireBoolean(value: unknown, fieldName: string): boolean {
  if (typeof value !== 'boolean') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a boolean.`);
  }
  return value;
}

function serializeHeaders(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError('Invalid headers: must be a plain object with string values.');
  }
  const cleaned: Record<string, string> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    const trimmedKey = key.trim();
    if (
      trimmedKey.length === 0 ||
      FORBIDDEN_HEADER_KEYS.has(key) ||
      FORBIDDEN_HEADER_KEYS.has(trimmedKey) ||
      /[\r\n\0]/.test(key)
    ) {
      throw new KashierConfigError(
        'Invalid headers: header names must be non-empty, non-prototype strings without CR/LF.',
      );
    }
    if (entryValue === undefined) {
      continue;
    }
    if (typeof entryValue !== 'string' || /[\r\n\0]/.test(entryValue)) {
      throw new KashierConfigError(
        'Invalid headers: defined header values must be strings without CR/LF.',
      );
    }
    if (Object.hasOwn(cleaned, trimmedKey)) {
      throw new KashierConfigError(
        'Invalid headers: duplicate header names after trimming are not allowed.',
      );
    }
    cleaned[trimmedKey] = entryValue;
  }
  return cleaned;
}

export function serializeCreateWebhookBody(
  params: CreateWebhookParams,
  defaultMode: KashierMode,
): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid create webhook params: expected a plain object.');
  }

  const name = requireTrimmedString(params.name, 'name');
  const url = requireHttpsUrl(params.url, 'url');
  const events = requireEvents(params.events);
  const mode = params.mode !== undefined ? requireMode(params.mode) : defaultMode;

  const body: Record<string, unknown> = {
    name,
    url,
    events,
    mode,
  };

  if (params.headers !== undefined) {
    body.headers = serializeHeaders(params.headers);
  }
  if (params.isActive !== undefined) {
    body.isActive = requireBoolean(params.isActive, 'isActive');
  }

  return body;
}

export function serializeUpdateWebhookBody(params: UpdateWebhookParams): Record<string, unknown> {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid update webhook params: expected a plain object.');
  }

  const body: Record<string, unknown> = {};

  if (params.name !== undefined) {
    body.name = requireTrimmedString(params.name, 'name');
  }
  if (params.url !== undefined) {
    body.url = requireHttpsUrl(params.url, 'url');
  }
  if (params.events !== undefined) {
    body.events = requireEvents(params.events);
  }
  if (params.mode !== undefined) {
    body.mode = requireMode(params.mode);
  }
  if (params.headers !== undefined) {
    body.headers = serializeHeaders(params.headers);
  }
  if (params.isActive !== undefined) {
    body.isActive = requireBoolean(params.isActive, 'isActive');
  }

  if (Object.keys(body).length === 0) {
    throw new KashierConfigError(
      'Invalid update webhook params: at least one updatable field (name, url, events, mode, headers, isActive) must be provided.',
    );
  }

  return body;
}

export function serializeTestWebhookBody(params?: TestWebhookParams): Record<string, unknown> {
  if (params === undefined) {
    return {};
  }
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid test webhook params: expected a plain object.');
  }

  const body: Record<string, unknown> = {};

  if (params.url !== undefined) {
    body.url = requireHttpsUrl(params.url, 'url');
  }
  if (params.headers !== undefined) {
    body.headers = serializeHeaders(params.headers);
  }
  if (params.event !== undefined) {
    body.event = requireTrimmedString(params.event, 'event');
  }

  return body;
}
