import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  normalizeApiError,
  parseRetryAfterMs,
  redactHeaders,
  redactObject,
  scrubString,
} from '../../src/core/errors';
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

  it('redacts CVV/PAN canonical keys across case/hyphen/underscore variants and headers', () => {
    const err = normalizeApiError({
      httpStatus: 400,
      endpoint: 'POST /v3/cards/tokens',
      rawBody: {
        message: 'Card rejected',
        securityCode: '737',
        'security-code': '848',
        SECURITY_CODE: '959',
        cvv: '123',
        CVC: '456',
        cvv2: '7890',
        pan: '5123450000002346',
        cardNumber: '5123450000002346',
        card_number: '5123-4500-0000-2346',
        'Card-Number': '5123 4500 0000 2346',
        nested: {
          cvv: '321',
          cardNumber: '4111111111111111',
        },
      },
    });

    const raw = err.rawBody as Record<string, unknown>;
    expect(raw.securityCode).toBe('[REDACTED]');
    expect(raw['security-code']).toBe('[REDACTED]');
    expect(raw.SECURITY_CODE).toBe('[REDACTED]');
    expect(raw.cvv).toBe('[REDACTED]');
    expect(raw.CVC).toBe('[REDACTED]');
    expect(raw.cvv2).toBe('[REDACTED]');
    expect(raw.pan).toBe('[REDACTED]');
    expect(raw.cardNumber).toBe('[REDACTED]');
    expect(raw.card_number).toBe('[REDACTED]');
    expect(raw['Card-Number']).toBe('[REDACTED]');
    expect(raw.nested).toEqual({ cvv: '[REDACTED]', cardNumber: '[REDACTED]' });

    const serialized = JSON.stringify(err.toJSON());
    for (const leaked of [
      '737',
      '848',
      '959',
      '123',
      '456',
      '7890',
      '5123450000002346',
      '4111111111111111',
    ]) {
      expect(serialized).not.toContain(leaked);
    }

    expect(
      redactHeaders({
        'X-Trace': 'ok',
        securityCode: '123',
        cvv2: '456',
        'card-number': '5123450000002346',
        PAN: '4111111111111111',
      }),
    ).toEqual({
      'X-Trace': 'ok',
      securityCode: '[REDACTED]',
      cvv2: '[REDACTED]',
      'card-number': '[REDACTED]',
      PAN: '[REDACTED]',
    });
  });

  it('redacts unmasked 13-19 digit card.number while preserving masked card.number and non-card number fields', () => {
    const redacted = redactObject({
      paymentMethod: {
        card: {
          number: '5123450000002346',
          expiry: { month: '12', year: '30', number: '5123450000002346' },
        },
      },
      spacedCard: {
        CARD: {
          NUMBER: '5123 4500-0000 2346',
        },
      },
      maskedResponse: {
        card: {
          number: '512345******2346',
        },
      },
      shortCardNumber: {
        card: {
          number: '123456789012', // 12 digits (not 13-19)
        },
      },
      numericCard: {
        card: {
          number: 5123450000002346,
        },
      },
      arrayCards: {
        card: [{ number: '5123450000002346' }, { number: '512345******2346' }],
      },
      invoice: {
        number: '5123450000002346',
      },
      orderNumber: '5123450000002346',
    }) as Record<string, unknown>;

    expect(
      ((redacted.paymentMethod as Record<string, unknown>).card as Record<string, unknown>).number,
    ).toBe('[REDACTED]');
    expect(
      (
        ((redacted.paymentMethod as Record<string, unknown>).card as Record<string, unknown>)
          .expiry as Record<string, unknown>
      ).number,
    ).toBe('5123450000002346');
    expect(
      ((redacted.spacedCard as Record<string, unknown>).CARD as Record<string, unknown>).NUMBER,
    ).toBe('[REDACTED]');
    expect(
      ((redacted.maskedResponse as Record<string, unknown>).card as Record<string, unknown>).number,
    ).toBe('512345******2346');
    expect(
      ((redacted.shortCardNumber as Record<string, unknown>).card as Record<string, unknown>)
        .number,
    ).toBe('123456789012');
    expect(
      ((redacted.numericCard as Record<string, unknown>).card as Record<string, unknown>).number,
    ).toBe('[REDACTED]');
    const arrayCards = (redacted.arrayCards as { card: Array<{ number: string }> }).card;
    expect(arrayCards[0]?.number).toBe('[REDACTED]');
    expect(arrayCards[1]?.number).toBe('512345******2346');
    expect((redacted.invoice as Record<string, unknown>).number).toBe('5123450000002346');
    expect(redacted.orderNumber).toBe('5123450000002346');

    // Inline JSON CVV/PAN key-value pairs inside raw non-JSON/truncated strings are scrubbed
    const scrubbedRaw = scrubString(
      'Truncated error body: {"securityCode":"789","cvv":1234,"card_number":"5123450000002346"',
    );
    expect(scrubbedRaw).not.toContain('789');
    expect(scrubbedRaw).not.toContain('1234');
    expect(scrubbedRaw).not.toContain('5123450000002346');
    expect(scrubbedRaw).toContain('"securityCode":"[REDACTED]"');
    expect(scrubbedRaw).toContain('"cvv":"[REDACTED]"');
    expect(scrubbedRaw).toContain('"card_number":"[REDACTED]"');
  });
});
