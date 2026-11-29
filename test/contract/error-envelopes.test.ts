import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { normalizeApiError } from '../../src/core/errors';
import {
  KashierApiError,
  KashierAuthError,
  KashierConflictError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierValidationError,
} from '../../src/index';

describe('Contract: 8-shape Kashier error envelope normalization & eager redaction', () => {
  it('normalizes Shape 1 (ErrorEnvelope) with bilingual messages and error.cause', () => {
    const err = normalizeApiError({
      httpStatus: 400,
      endpoint: 'POST /v3/payment/sessions?debug=1',
      rawBody: {
        status: 'FAILURE',
        error: { cause: 'INVALID_AMOUNT' },
        messages: { en: 'Amount must be greater than zero', ar: 'يجب أن يكون المبلغ أكبر من صفر' },
      },
    });

    expect(err).toBeInstanceOf(KashierValidationError);
    expect(err.name).toBe('KashierValidationError');
    expect(err.httpStatus).toBe(400);
    expect(err.endpoint).toBe('POST /v3/payment/sessions');
    expect(err.message).toBe('Amount must be greater than zero');
    expect(err.messages).toEqual({
      en: 'Amount must be greater than zero',
      ar: 'يجب أن يكون المبلغ أكبر من صفر',
    });
    expect(err.cause).toBe('INVALID_AMOUNT');
  });

  it('normalizes Shape 2 (InputValidationError) with more_info', () => {
    const err = normalizeApiError({
      httpStatus: 422,
      endpoint: 'POST /v3/payment/sessions',
      rawBody: {
        more_info: [
          { field: 'currency', message: 'currency must be one of EGP, USD, GBP, EUR' },
          { field: 'amount', message: 'amount is required' },
        ],
      },
    });

    expect(err).toBeInstanceOf(KashierValidationError);
    expect(err.message).toBe('currency must be one of EGP, USD, GBP, EUR');
    expect(err.moreInfo).toHaveLength(2);
  });

  it('normalizes Shape 3 (MessageError)', () => {
    const err = normalizeApiError({
      httpStatus: 404,
      endpoint: 'GET /v3/payment/orders/ORD-404',
      rawBody: { message: 'Order not found' },
    });

    expect(err).toBeInstanceOf(KashierNotFoundError);
    expect(err.message).toBe('Order not found');
  });

  it('normalizes Shape 4 (AuthorizationError) prioritizing message over error string', () => {
    const err = normalizeApiError({
      httpStatus: 401,
      endpoint: 'POST /v3/payment/sessions',
      rawBody: { error: 'Authorization error', message: 'Invalid API key provided' },
    });

    expect(err).toBeInstanceOf(KashierAuthError);
    expect(err.message).toBe('Invalid API key provided');
  });

  it('normalizes Shape 5 (FieldError) with string error', () => {
    const err = normalizeApiError({
      httpStatus: 403,
      endpoint: 'GET /v2/webhooks',
      rawBody: { error: 'Merchant account is not permitted for this operation' },
    });

    expect(err).toBeInstanceOf(KashierAuthError);
    expect(err.httpStatus).toBe(403);
    expect(err.message).toBe('Merchant account is not permitted for this operation');
  });

  it('normalizes Shape 6 (DuplicateKeyError) to KashierConflictError with code', () => {
    const err = normalizeApiError({
      httpStatus: 409,
      endpoint: 'POST /v3/payment/sessions',
      rawBody: {
        status: 409,
        message: 'Duplicate merchantOrderId',
        code: 'DUPLICATE_KEY_ERROR',
      },
    });

    expect(err).toBeInstanceOf(KashierConflictError);
    expect(err.code).toBe('DUPLICATE_KEY_ERROR');
    expect(err.message).toBe('Duplicate merchantOrderId');
  });

  it('normalizes Shape 7 (TokenizationError) falling back to error.explanation', () => {
    const err = normalizeApiError({
      httpStatus: 400,
      endpoint: 'POST /v2/tokenization',
      rawBody: {
        status: 'FAILURE',
        error: {
          cause: 'TOKEN_INVALID',
          explanation: 'Card token has expired or been revoked',
        },
      },
    });

    expect(err).toBeInstanceOf(KashierValidationError);
    expect(err.message).toBe('Card token has expired or been revoked');
    expect(err.cause).toBe('TOKEN_INVALID');
  });

  it('normalizes Shape 8 (InstantSettlementError / PosError) extracting error.code, error.cause, and message', () => {
    const err = normalizeApiError({
      httpStatus: 500,
      endpoint: 'POST /v3/orders/refund',
      rawBody: {
        status: 'FAILURE',
        error: {
          cause: 'UPSTREAM_SETTLEMENT_ERROR',
          code: 'POS_500',
          message: 'Acquirer gateway timeout',
        },
        response: { detail: 'retry later' },
      },
    });

    expect(err).toBeInstanceOf(KashierServerError);
    expect(err.message).toBe('Acquirer gateway timeout');
    expect(err.code).toBe('POS_500');
    expect(err.cause).toBe('UPSTREAM_SETTLEMENT_ERROR');
  });

  it('handles non-JSON HTML/text bodies, unmapped statuses (405), and 429 Retry-After (delta & HTTP-date)', () => {
    const htmlErr = normalizeApiError({
      httpStatus: 502,
      statusText: 'Bad Gateway',
      endpoint: 'GET /v3/orders',
      rawBody: '<html><body>502 Bad Gateway</body></html>',
    });
    expect(htmlErr).toBeInstanceOf(KashierServerError);
    expect(htmlErr.message).toBe('Bad Gateway');
    expect(htmlErr.rawBody).toBe('<html><body>502 Bad Gateway</body></html>');

    const unmapped = normalizeApiError({
      httpStatus: 405,
      statusText: 'Method Not Allowed',
      endpoint: 'DELETE /v3/orders',
      rawBody: '',
    });
    expect(unmapped).toBeInstanceOf(KashierApiError);
    expect(unmapped.name).toBe('KashierApiError');
    expect(unmapped.message).toBe('Method Not Allowed');

    const rateLimitedDelta = normalizeApiError({
      httpStatus: 429,
      statusText: 'Too Many Requests',
      endpoint: 'GET /v3/orders',
      rawBody: { message: 'Slow down' },
      headers: { 'Retry-After': '60' },
    });
    expect(rateLimitedDelta).toBeInstanceOf(KashierRateLimitError);
    expect((rateLimitedDelta as KashierRateLimitError).retryAfterMs).toBe(60_000);

    const now = Date.UTC(2026, 10, 29, 12, 0, 0);
    const rateLimitedDate = normalizeApiError({
      httpStatus: 429,
      endpoint: 'GET /v3/orders',
      rawBody: { message: 'Rate limited' },
      headers: new Headers({ 'Retry-After': new Date(now + 45_000).toUTCString() }),
      nowMs: now,
    });
    expect(rateLimitedDate).toBeInstanceOf(KashierRateLimitError);
    expect((rateLimitedDate as KashierRateLimitError).retryAfterMs).toBe(45_000);
  });

  it('eagerly scrubs canonical keys and literal secrets BEFORE extracting error fields', () => {
    const secretKey = 'ksk_live_echoed_secret_abc123';
    const paymentApiKey = 'pay_api_echoed_xyz789';
    const transferApiKey = 'transfer_echoed_555';

    const err = normalizeApiError({
      httpStatus: 401,
      endpoint: 'POST /v3/payment/sessions',
      secrets: [secretKey, paymentApiKey, transferApiKey],
      rawBody: {
        messages: {
          en: `Rejected key ${secretKey} with ${paymentApiKey}`,
          ar: `مفتاح غير صالح ${transferApiKey}`,
        },
        error: {
          cause: `Bad Authorization ${secretKey}`,
        },
        more_info: [{ message: `Invalid api-key ${paymentApiKey}`, secretKey }],
        Authorization: secretKey,
        'api-key': paymentApiKey,
        'Kashier-Hash': 'raw_hash_should_be_redacted',
      },
    });

    expect(err.message).toBe('Rejected key [REDACTED] with [REDACTED]');
    expect(err.messages?.ar).toBe('مفتاح غير صالح [REDACTED]');
    expect(err.cause).toBe('Bad Authorization [REDACTED]');
    expect(err.moreInfo?.[0]).toEqual({
      message: 'Invalid api-key [REDACTED]',
      secretKey: '[REDACTED]',
    });

    const jsonStr = JSON.stringify(err.toJSON());
    const inspected = inspect(err, { depth: 5 });

    for (const secret of [
      secretKey,
      paymentApiKey,
      transferApiKey,
      'raw_hash_should_be_redacted',
    ]) {
      expect(jsonStr).not.toContain(secret);
      expect(inspected).not.toContain(secret);
    }
  });
});
