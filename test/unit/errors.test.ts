import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { parseRetryAfterMs, redactHeaders, redactObject } from '../../src/core/errors';
import {
  KashierApiError,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierError,
  KashierNetworkError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierSignatureError,
  KashierTimeoutError,
  KashierValidationError,
} from '../../src/index';

describe('KashierError hierarchy, redaction, and Retry-After parsing', () => {
  it('constructs all 12 error classes with exact names and prototype chains', () => {
    const apiOpts = { httpStatus: 500, endpoint: 'POST /v3/payment/sessions?foo=bar' };

    const errors: Array<[KashierError, string, boolean]> = [
      [new KashierError('base'), 'KashierError', false],
      [new KashierConfigError('config'), 'KashierConfigError', false],
      [
        new KashierNetworkError('net', { endpoint: 'GET /v3/orders?a=1' }),
        'KashierNetworkError',
        false,
      ],
      [
        new KashierTimeoutError('timeout', {
          isCallerAbort: false,
          timeoutMs: 15000,
          endpoint: 'GET /v3/orders',
        }),
        'KashierTimeoutError',
        false,
      ],
      [
        new KashierSignatureError('sig', { code: 'SIGNATURE_MISMATCH' }),
        'KashierSignatureError',
        false,
      ],
      [new KashierApiError('api', { ...apiOpts, httpStatus: 405 }), 'KashierApiError', true],
      [new KashierAuthError('auth', { ...apiOpts, httpStatus: 401 }), 'KashierAuthError', true],
      [
        new KashierValidationError('val', { ...apiOpts, httpStatus: 400 }),
        'KashierValidationError',
        true,
      ],
      [
        new KashierNotFoundError('nf', { ...apiOpts, httpStatus: 404 }),
        'KashierNotFoundError',
        true,
      ],
      [
        new KashierConflictError('conf', { ...apiOpts, httpStatus: 409 }),
        'KashierConflictError',
        true,
      ],
      [
        new KashierRateLimitError('rl', { ...apiOpts, httpStatus: 429, retryAfterMs: 2000 }),
        'KashierRateLimitError',
        true,
      ],
      [new KashierServerError('srv', { ...apiOpts, httpStatus: 503 }), 'KashierServerError', true],
    ];

    expect(errors).toHaveLength(12);
    for (const [err, expectedName, isApi] of errors) {
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(KashierError);
      expect(err.name).toBe(expectedName);
      expect(err.toJSON().name).toBe(expectedName);
      if (isApi) {
        expect(err).toBeInstanceOf(KashierApiError);
        expect(err.endpoint).toBe('POST /v3/payment/sessions');
      }
    }
  });

  it('serializes Error causes cleanly in toJSON() and supports custom Node inspect without raw secrets', () => {
    const inner = new Error('socket hang up');
    const timeoutErr = new KashierTimeoutError('Request timed out', {
      isCallerAbort: true,
      timeoutMs: 5000,
      endpoint: 'GET /v3/orders?secret=1',
      cause: inner,
    });

    const json = timeoutErr.toJSON();
    expect(json).toEqual({
      name: 'KashierTimeoutError',
      message: 'Request timed out',
      endpoint: 'GET /v3/orders',
      cause: 'socket hang up',
      isCallerAbort: true,
      timeoutMs: 5000,
    });

    const apiErr = new KashierAuthError('Unauthorized', {
      httpStatus: 401,
      endpoint: 'POST /v3/payment/sessions',
      moreInfo: [{ message: 'Invalid field', secretKey: 'moreinfo_secret_val' }],
      rawBody: {
        Authorization: 'ksk_live_raw_secret',
        api_key: 'pay_key_raw',
        nested: { 'Kashier-Hash': 'abcdef', secretKey: 's1' },
      },
    });

    const serialized = JSON.stringify(apiErr);
    const inspected = inspect(apiErr, { depth: 5 });

    expect(apiErr.moreInfo).toEqual([{ message: 'Invalid field', secretKey: '[REDACTED]' }]);
    for (const leaked of [
      'ksk_live_raw_secret',
      'pay_key_raw',
      'abcdef',
      's1',
      'moreinfo_secret_val',
    ]) {
      expect(serialized).not.toContain(leaked);
      expect(inspected).not.toContain(leaked);
    }
    expect(serialized).toContain('[REDACTED]');
    expect(inspected).toContain('[REDACTED]');
  });

  it('redacts sensitive headers and nested/circular objects with key normalization and literal secrets', () => {
    const secrets = ['ksk_live_my_secret', 'pay_key_999', 'transfer_key_888'];

    const headers = new Headers({
      Authorization: 'ksk_live_my_secret',
      'Api-Key': 'pay_key_999',
      'Kashier-Hash': 'hash_val',
      'X-Echo': 'failed with transfer_key_888 inside',
    });

    expect(redactHeaders(headers, secrets)).toEqual({
      authorization: '[REDACTED]',
      'api-key': '[REDACTED]',
      'kashier-hash': '[REDACTED]',
      'x-echo': 'failed with [REDACTED] inside',
    });

    expect(
      redactHeaders(
        {
          secret_key: 'a',
          paymentApiKey: 'b',
          'transfer-api-key': 'c',
          'X-Trace': 'ok',
          ignored: undefined,
        },
        secrets,
      ),
    ).toEqual({
      secret_key: '[REDACTED]',
      paymentApiKey: '[REDACTED]',
      'transfer-api-key': '[REDACTED]',
      'X-Trace': 'ok',
    });

    // Circular-safe object redaction
    const circular: Record<string, unknown> = {
      secret_key: 'raw_secret',
      note: 'contains ksk_live_my_secret and pay_key_999',
      list: [{ 'api-key': 'raw_api_key' }],
    };
    circular.self = circular;

    const redacted = redactObject(circular, secrets) as Record<string, unknown>;
    expect(redacted.secret_key).toBe('[REDACTED]');
    expect(redacted.note).toBe('contains [REDACTED] and [REDACTED]');
    expect(redacted.list).toEqual([{ 'api-key': '[REDACTED]' }]);
    expect(redacted.self).toBe('[Circular]');
  });

  it('parses Retry-After delta-seconds and HTTP-date headers accurately', () => {
    const now = Date.UTC(2026, 10, 29, 12, 0, 0);

    expect(parseRetryAfterMs('0', now)).toBe(0);
    expect(parseRetryAfterMs(' 45 ', now)).toBe(45_000);
    expect(parseRetryAfterMs('120', now)).toBe(120_000);

    const futureDate = new Date(now + 12_500).toUTCString();
    expect(parseRetryAfterMs(futureDate, now)).toBe(12_000); // UTC string has 1s resolution

    const pastDate = new Date(now - 5_000).toUTCString();
    expect(parseRetryAfterMs(pastDate, now)).toBe(0);

    expect(parseRetryAfterMs('-5', now)).toBeUndefined();
    expect(parseRetryAfterMs(`1${'0'.repeat(307)}`, now)).toBeUndefined();
    expect(parseRetryAfterMs('invalid-date', now)).toBeUndefined();
    expect(parseRetryAfterMs('', now)).toBeUndefined();
    expect(parseRetryAfterMs(null, now)).toBeUndefined();
    expect(parseRetryAfterMs(undefined, now)).toBeUndefined();
  });
});
