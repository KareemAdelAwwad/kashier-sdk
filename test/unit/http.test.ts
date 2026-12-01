import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildRequestHeaders, resolveBaseUrl, validateConfig } from '../../src/core/auth';
import {
  create3dsResumeHash,
  createOrderHash,
  createTokenizationHash,
} from '../../src/core/crypto';
import {
  KashierApiError,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierNetworkError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierTimeoutError,
  KashierValidationError,
} from '../../src/core/errors';
import {
  composeAbortSignals,
  HttpClient,
  RETRY_AFTER_CAP_MS,
  sleepWithAbort,
} from '../../src/core/http';
import type {
  KashierConfig,
  TelemetryErrorEvent,
  TelemetryRequestEvent,
  TelemetryResponseEvent,
} from '../../src/core/types';

function createHttpClient(overrides: Partial<KashierConfig> = {}): {
  http: HttpClient;
  fetchMock: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;
} {
  const fetchMock = vi.fn<typeof globalThis.fetch>();
  const { credentials, clientConfig } = validateConfig({
    merchantId: 'mid-0-1',
    secretKey: 'ksk_test_secret_abc123',
    paymentApiKey: '11111',
    transferApiKey: 'transfer_secret_xyz789',
    mode: 'test',
    fetch: fetchMock,
    ...overrides,
  });
  return { http: new HttpClient(credentials, clientConfig), fetchMock };
}

function jsonResponse(
  body: unknown,
  init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
): Response {
  const status = init.status ?? 200;
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    statusText: init.statusText ?? 'OK',
    headers: {
      'content-type': 'application/json',
      ...init.headers,
    },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Dual-host routing & query serialization', () => {
  it('resolves all 4 mode x host combinations accurately', () => {
    expect(resolveBaseUrl('test', 'api')).toBe('https://test-api.kashier.io');
    expect(resolveBaseUrl('test', 'fep')).toBe('https://test-fep.kashier.io');
    expect(resolveBaseUrl('live', 'api')).toBe('https://api.kashier.io');
    expect(resolveBaseUrl('live', 'fep')).toBe('https://fep.kashier.io');
  });

  it('routes test/live x api/fep requests and strips undefined query keys', async () => {
    const cases = [
      {
        mode: 'test' as const,
        host: 'api' as const,
        expectedOrigin: 'https://test-api.kashier.io',
      },
      {
        mode: 'test' as const,
        host: 'fep' as const,
        expectedOrigin: 'https://test-fep.kashier.io',
      },
      {
        mode: 'live' as const,
        host: 'api' as const,
        secretKey: 'ksk_live_secret_abc',
        expectedOrigin: 'https://api.kashier.io',
      },
      {
        mode: 'live' as const,
        host: 'fep' as const,
        secretKey: 'ksk_live_secret_abc',
        expectedOrigin: 'https://fep.kashier.io',
      },
    ];

    for (const testCase of cases) {
      const { http, fetchMock } = createHttpClient({
        mode: testCase.mode,
        ...(testCase.secretKey !== undefined ? { secretKey: testCase.secretKey } : {}),
      });
      fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

      const res = await http.request<{ ok: boolean }>({
        method: 'GET',
        host: testCase.host,
        path: '/v3/payment/orders',
        auth: 'secretKey',
        query: {
          limit: 10,
          active: true,
          status: 'CAPTURED',
          omitted: undefined,
        },
      });

      expect(res).toEqual({ ok: true });
      const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
      expect(calledUrl).toBe(
        `${testCase.expectedOrigin}/v3/payment/orders?limit=10&active=true&status=CAPTURED`,
      );
      expect(calledUrl).not.toContain('omitted');
    }
  });
});

describe('Auth modes & protected header stripping', () => {
  const { credentials } = validateConfig({
    merchantId: 'mid-0-1',
    secretKey: 'ksk_test_secret_abc123',
    paymentApiKey: '11111',
    mode: 'test',
  });

  it('supports secretKey (raw Authorization, never Bearer)', async () => {
    const headers = await buildRequestHeaders({
      credentials,
      auth: 'secretKey',
      hasBody: false,
      responseType: 'json',
    });

    expect(headers.get('authorization')).toBe('ksk_test_secret_abc123');
    expect(headers.get('authorization')?.startsWith('Bearer')).toBe(false);
    expect(headers.get('api-key')).toBeNull();
    expect(headers.get('kashier-hash')).toBeNull();
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('content-type')).toBeNull();
  });

  it('supports secretAndApiKey', async () => {
    const headers = await buildRequestHeaders({
      credentials,
      auth: 'secretAndApiKey',
      hasBody: true,
      responseType: 'json',
    });

    expect(headers.get('authorization')).toBe('ksk_test_secret_abc123');
    expect(headers.get('api-key')).toBe('11111');
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('accept')).toBe('application/json');
  });

  it('supports kashierHash for order (official vector 606a8a13...), 3ds, and tokenization', async () => {
    const orderHeaders = await buildRequestHeaders({
      credentials,
      auth: 'kashierHash',
      hash: {
        kind: 'order',
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
      },
      hasBody: false,
      responseType: 'json',
    });

    expect(orderHeaders.get('kashier-hash')).toBe(
      '606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec',
    );
    expect(orderHeaders.get('authorization')).toBeNull();

    const orderWithCustomerHeaders = await buildRequestHeaders({
      credentials,
      auth: 'kashierHash',
      hash: {
        kind: 'order',
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
        customerReference: 'CUST-42',
      },
      hasBody: false,
      responseType: 'json',
    });
    expect(orderWithCustomerHeaders.get('kashier-hash')).toBe(
      await createOrderHash(
        {
          merchantId: 'mid-0-1',
          orderReference: '99',
          amount: '20',
          currency: 'EGP',
          customerReference: 'CUST-42',
        },
        '11111',
      ),
    );

    const resumeHeaders = await buildRequestHeaders({
      credentials,
      auth: 'kashierHash',
      hash: { kind: '3ds', kashierOrderId: 'ORD-3DS-1' },
      hasBody: false,
      responseType: 'json',
    });
    expect(resumeHeaders.get('kashier-hash')).toBe(
      await create3dsResumeHash({ merchantId: 'mid-0-1', kashierOrderId: 'ORD-3DS-1' }, '11111'),
    );

    const tokHeaders = await buildRequestHeaders({
      credentials,
      auth: 'kashierHash',
      hash: { kind: 'tokenization', customerReference: 'CUST-42' },
      hasBody: false,
      responseType: 'json',
    });
    expect(tokHeaders.get('kashier-hash')).toBe(
      await createTokenizationHash(
        { merchantId: 'mid-0-1', customerReference: 'CUST-42' },
        '11111',
      ),
    );
  });

  it('supports secretAndHash', async () => {
    const headers = await buildRequestHeaders({
      credentials,
      auth: 'secretAndHash',
      hash: {
        kind: 'order',
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
      },
      hasBody: true,
      responseType: 'json',
    });

    expect(headers.get('authorization')).toBe('ksk_test_secret_abc123');
    expect(headers.get('kashier-hash')).toBe(
      '606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec',
    );
  });

  it('supports none and strips caller-supplied protected auth headers case-insensitively', async () => {
    const headers = await buildRequestHeaders({
      credentials,
      auth: 'none',
      callerHeaders: {
        AUTHORIZATION: 'Bearer spoofed',
        'Api-Key': 'spoofed-api-key',
        'KASHIER-HASH': 'spoofed-hash',
        'X-Tenant-Trace': 'trace-123',
      },
      hasBody: false,
      responseType: 'text',
    });

    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('api-key')).toBeNull();
    expect(headers.get('kashier-hash')).toBeNull();
    expect(headers.get('accept')).toBeNull();
    expect(headers.get('x-tenant-trace')).toBe('trace-123');
  });

  it('prevents caller headers from overriding SDK-managed auth headers', async () => {
    const headers = await buildRequestHeaders({
      credentials,
      auth: 'secretAndApiKey',
      callerHeaders: {
        authorization: 'Bearer malicious',
        'API-KEY': 'malicious-key',
        'kashier-hash': 'malicious-hash',
        Accept: 'application/vnd.custom+json',
        'Content-Type': 'application/merge-patch+json',
      },
      hasBody: true,
      responseType: 'json',
    });

    expect(headers.get('authorization')).toBe('ksk_test_secret_abc123');
    expect(headers.get('api-key')).toBe('11111');
    expect(headers.get('kashier-hash')).toBeNull();
    expect(headers.get('accept')).toBe('application/vnd.custom+json');
    expect(headers.get('content-type')).toBe('application/merge-patch+json');
  });

  it('throws KashierConfigError when hash is omitted for kashierHash or secretAndHash', async () => {
    await expect(
      buildRequestHeaders({
        credentials,
        auth: 'kashierHash',
        hasBody: false,
        responseType: 'json',
      }),
    ).rejects.toBeInstanceOf(KashierConfigError);

    await expect(
      buildRequestHeaders({
        credentials,
        auth: 'secretAndHash',
        hasBody: false,
        responseType: 'json',
      }),
    ).rejects.toBeInstanceOf(KashierConfigError);
  });
});

describe('Pre-flight RequestOptions validation', () => {
  it('throws KashierConfigError for invalid per-call timeoutMs or maxRetries without calling fetch', async () => {
    const { http, fetchMock } = createHttpClient();

    for (const badTimeout of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        http.request({
          method: 'GET',
          host: 'api',
          path: '/v3/payment/orders',
          auth: 'secretKey',
          options: { timeoutMs: badTimeout },
        }),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    for (const badRetries of [-1, 1.5, Number.NaN]) {
      await expect(
        http.request({
          method: 'GET',
          host: 'api',
          path: '/v3/payment/orders',
          auth: 'secretKey',
          options: { maxRetries: badRetries },
        }),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Signal composition (with and without AbortSignal.any)', () => {
  it('handles timeout and caller abort with native AbortSignal.any', () => {
    vi.useFakeTimers();

    const caller1 = new AbortController();
    const composed1 = composeAbortSignals(100, caller1.signal);
    expect(composed1.signal.aborted).toBe(false);
    vi.advanceTimersByTime(100);
    expect(composed1.signal.aborted).toBe(true);
    expect(composed1.isTimeout()).toBe(true);
    composed1.cleanup();

    const caller2 = new AbortController();
    const composed2 = composeAbortSignals(1000, caller2.signal);
    caller2.abort(new Error('user cancelled'));
    expect(composed2.signal.aborted).toBe(true);
    expect(composed2.isTimeout()).toBe(false);
    composed2.cleanup();
  });

  it('falls back cleanly when AbortSignal.any is unavailable (Node 20.0.0–20.2.x)', () => {
    vi.useFakeTimers();
    const originalAny = AbortSignal.any;
    Object.defineProperty(AbortSignal, 'any', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      const caller1 = new AbortController();
      const composed1 = composeAbortSignals(150, caller1.signal);
      expect(composed1.signal.aborted).toBe(false);
      vi.advanceTimersByTime(150);
      expect(composed1.signal.aborted).toBe(true);
      expect(composed1.isTimeout()).toBe(true);
      composed1.cleanup();

      const caller2 = new AbortController();
      const composed2 = composeAbortSignals(1000, caller2.signal);
      caller2.abort(new Error('caller abort fallback'));
      expect(composed2.signal.aborted).toBe(true);
      expect(composed2.isTimeout()).toBe(false);
      composed2.cleanup();
    } finally {
      Object.defineProperty(AbortSignal, 'any', {
        value: originalAny,
        configurable: true,
        writable: true,
      });
    }
  });

  it('cancels sleepWithAbort immediately when callerSignal aborts', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const promise = sleepWithAbort(10_000, controller.signal);
    controller.abort(new Error('cancel sleep'));

    await expect(promise).rejects.toThrow('cancel sleep');
  });
});

describe('Timeouts, caller aborts, and retry semantics', () => {
  it('retries GET on network failure up to config.maxRetries (default 2) and succeeds', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { http, fetchMock } = createHttpClient();

    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed: ksk_test_secret_abc123'))
      .mockRejectedValueOnce(new TypeError('ECONNRESET'))
      .mockResolvedValueOnce(jsonResponse({ orderId: 'ORD-1' }));

    const result = await http.request<{ orderId: string }>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/orders/ORD-1',
      auth: 'secretKey',
    });

    expect(result).toEqual({ orderId: 'ORD-1' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws scrubbed KashierNetworkError after exhausting GET retries', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { http, fetchMock } = createHttpClient({ maxRetries: 1 });

    fetchMock.mockRejectedValue(new TypeError('TLS error for ksk_test_secret_abc123'));

    const err = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(KashierNetworkError);
    const netErr = err as KashierNetworkError;
    expect(netErr.endpoint).toBe('GET /v3/payment/orders');
    expect(netErr.message).not.toContain('ksk_test_secret_abc123');
    expect(netErr.message).toContain('[REDACTED]');
    expect(netErr.toJSON().cause).not.toContain('ksk_test_secret_abc123');
    expect(JSON.stringify(netErr)).not.toContain('ksk_test_secret_abc123');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries per-attempt timeout on GET and throws KashierTimeoutError(isCallerAbort: false) when exhausted', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { http, fetchMock } = createHttpClient({ timeoutMs: 50, maxRetries: 1 });

    fetchMock.mockImplementation((_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new Error('aborted'));
        });
      });
    });

    const promise = http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      })
      .catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(200);
    const err = await promise;

    expect(err).toBeInstanceOf(KashierTimeoutError);
    expect((err as KashierTimeoutError).isCallerAbort).toBe(false);
    expect((err as KashierTimeoutError).timeoutMs).toBe(50);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('aborts immediately on caller AbortSignal with isCallerAbort: true and zero retries', async () => {
    vi.useFakeTimers();
    const { http, fetchMock } = createHttpClient({ timeoutMs: 5000, maxRetries: 2 });
    const controller = new AbortController();

    fetchMock.mockImplementation((_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason ?? new Error('aborted'));
        });
      });
    });

    const promise = http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
        options: { signal: controller.signal },
      })
      .catch((e: unknown) => e);

    // Let request reach in-flight fetch before aborting
    await vi.advanceTimersByTimeAsync(10);
    controller.abort(new Error('caller cancelled'));
    await vi.advanceTimersByTimeAsync(0);
    const err = await promise;

    expect(err).toBeInstanceOf(KashierTimeoutError);
    expect((err as KashierTimeoutError).isCallerAbort).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts active backoff sleep immediately when callerSignal aborts', async () => {
    vi.useFakeTimers();
    const { http, fetchMock } = createHttpClient({ maxRetries: 2 });
    const controller = new AbortController();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ message: 'Rate limited' }, { status: 429, headers: { 'Retry-After': '10' } }),
    );

    const promise = http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
        options: { signal: controller.signal },
      })
      .catch((e: unknown) => e);

    // Let attempt 0 complete and enter 10s Retry-After sleep
    await vi.advanceTimersByTimeAsync(100);
    controller.abort(new Error('stop waiting ksk_test_secret_abc123'));
    await vi.advanceTimersByTimeAsync(0);

    const err = await promise;
    expect(err).toBeInstanceOf(KashierTimeoutError);
    const timeoutErr = err as KashierTimeoutError;
    expect(timeoutErr.isCallerAbort).toBe(true);
    expect(timeoutErr.toJSON().cause).not.toContain('ksk_test_secret_abc123');
    expect(JSON.stringify(timeoutErr)).not.toContain('ksk_test_secret_abc123');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws immediately on pre-aborted callerSignal without invoking fetch', async () => {
    const { http, fetchMock } = createHttpClient();
    const controller = new AbortController();
    controller.abort(new Error('already aborted ksk_test_secret_abc123'));

    const err = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
        options: { signal: controller.signal },
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(KashierTimeoutError);
    const timeoutErr = err as KashierTimeoutError;
    expect(timeoutErr.isCallerAbort).toBe(true);
    expect(timeoutErr.toJSON().cause).not.toContain('ksk_test_secret_abc123');
    expect(JSON.stringify(timeoutErr)).not.toContain('ksk_test_secret_abc123');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('honors Retry-After on 429/503 with sleep capped at 30_000ms while preserving raw retryAfterMs', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const { http, fetchMock } = createHttpClient({ maxRetries: 2 });

    const futureDate = new Date(Date.now() + 120_000).toUTCString();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          { message: 'Too many requests' },
          { status: 429, headers: { 'Retry-After': '120' } },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { message: 'Unavailable' },
          { status: 503, headers: { 'Retry-After': futureDate } },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { message: 'Still limited' },
          { status: 429, headers: { 'Retry-After': '90' } },
        ),
      );

    const promise = http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      })
      .catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(65_000);
    const err = await promise;

    expect(err).toBeInstanceOf(KashierRateLimitError);
    // Raw Retry-After preserved un-capped (90s = 90_000ms)
    expect((err as KashierRateLimitError).retryAfterMs).toBe(90_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Sleep delays were capped at 30_000ms
    const sleepCalls = setTimeoutSpy.mock.calls
      .map((c) => c[1])
      .filter((ms) => ms === RETRY_AFTER_CAP_MS);
    expect(sleepCalls.length).toBeGreaterThanOrEqual(2);
  });

  it('does NOT retry non-retryable 4xx statuses (400/401/403/404/409/422) on GET', async () => {
    const cases = [
      { status: 400, ErrorClass: KashierValidationError },
      { status: 401, ErrorClass: KashierAuthError },
      { status: 403, ErrorClass: KashierAuthError },
      { status: 404, ErrorClass: KashierNotFoundError },
      { status: 409, ErrorClass: KashierConflictError },
      { status: 422, ErrorClass: KashierValidationError },
    ];

    for (const testCase of cases) {
      const { http, fetchMock } = createHttpClient({ maxRetries: 2 });
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ message: 'fail' }, { status: testCase.status }),
      );

      const err = await http
        .request({
          method: 'GET',
          host: 'api',
          path: '/v3/payment/orders',
          auth: 'secretKey',
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(testCase.ErrorClass);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('executes mutations once by default (0 retries) and never emits Idempotency-Key', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const { http, fetchMock } = createHttpClient({ maxRetries: 3 });
      fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'Server error' }, { status: 500 }));

      const err = await http
        .request({
          method,
          host: 'api',
          path: '/v3/payment/sessions',
          auth: 'secretAndApiKey',
          body: { amount: '100' },
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(KashierServerError);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
      expect(sentHeaders.get('idempotency-key')).toBeNull();
    }
  });

  it('retries a mutation ONLY when per-call options.maxRetries > 0 is explicitly passed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { http, fetchMock } = createHttpClient({ maxRetries: 2 });

    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: 'Temp error' }, { status: 502 }))
      .mockResolvedValueOnce(jsonResponse({ id: 'SES-1' }, { status: 200 }));

    const result = await http.request<{ id: string }>({
      method: 'POST',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretAndApiKey',
      body: { amount: '100' },
      options: { maxRetries: 1 },
    });

    expect(result).toEqual({ id: 'SES-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    for (const call of fetchMock.mock.calls) {
      const sentHeaders = call[1]?.headers as Headers;
      expect(sentHeaders.get('idempotency-key')).toBeNull();
    }
  });
});

describe('HTTP 2xx bodies & malformed JSON handling', () => {
  it('returns HTTP 200 business declines (status: FAILURE) intact without throwing', async () => {
    const { http, fetchMock } = createHttpClient();
    const declinePayload = {
      status: 'FAILURE',
      transactionResponseCode: '05',
      message: 'Do not honor',
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(declinePayload, { status: 200 }));

    const res = await http.request<typeof declinePayload>({
      method: 'GET',
      host: 'fep',
      path: '/v3/orders/ORD-1',
      auth: 'secretKey',
    });

    expect(res).toEqual(declinePayload);
  });

  it('returns undefined on HTTP 204 or empty 200 body without calling JSON.parse', async () => {
    const { http, fetchMock } = createHttpClient();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fetchMock.mockResolvedValueOnce(new Response('', { status: 200 }));

    const res204 = await http.request<undefined>({
      method: 'DELETE',
      host: 'api',
      path: '/v2/webhooks/WH-1',
      auth: 'secretKey',
    });
    expect(res204).toBeUndefined();

    const resEmpty = await http.request<undefined>({
      method: 'GET',
      host: 'api',
      path: '/v2/webhooks/WH-1',
      auth: 'secretKey',
    });
    expect(resEmpty).toBeUndefined();
  });

  it('returns raw text when responseType is text', async () => {
    const { http, fetchMock } = createHttpClient();
    fetchMock.mockResolvedValueOnce(
      new Response('orderId,amount\nORD-1,20.00\n', {
        status: 200,
        headers: { 'content-type': 'text/csv' },
      }),
    );

    const csv = await http.request<string>({
      method: 'GET',
      host: 'fep',
      path: '/v3/orders/export',
      auth: 'secretKey',
      responseType: 'text',
    });

    expect(csv).toBe('orderId,amount\nORD-1,20.00\n');
  });

  it('throws KashierApiError with scrubbed rawBody and SyntaxError cause on malformed 2xx JSON', async () => {
    const { http, fetchMock } = createHttpClient();
    fetchMock.mockResolvedValueOnce(
      new Response('<html>bad gateway ksk_test_secret_abc123</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );

    const err = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
        query: { secret: 'should-not-appear-in-endpoint' },
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(KashierApiError);
    const apiErr = err as KashierApiError;
    expect(apiErr.httpStatus).toBe(200);
    expect(apiErr.endpoint).toBe('GET /v3/payment/orders');
    expect(apiErr.rawBody).toBe('<html>bad gateway [REDACTED]</html>');
    expect(apiErr.cause).toBeInstanceOf(SyntaxError);
    expect(apiErr.toJSON().cause).not.toContain('ksk_test_secret_abc123');
    expect(JSON.stringify(apiErr)).not.toContain('ksk_test_secret_abc123');
    // Must not retry invalid 2xx JSON
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('normalizes non-2xx HTML/text responses to KashierServerError with scrubbed rawBody', async () => {
    const { http, fetchMock } = createHttpClient({ maxRetries: 0 });
    fetchMock.mockResolvedValueOnce(
      new Response('Bad Gateway echoing 11111', {
        status: 502,
        statusText: 'Bad Gateway',
      }),
    );

    const err = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(KashierServerError);
    const serverErr = err as KashierServerError;
    expect(serverErr.httpStatus).toBe(502);
    expect(serverErr.message).toBe('Bad Gateway');
    expect(serverErr.rawBody).toBe('Bad Gateway echoing [REDACTED]');
  });
});

describe('Telemetry hooks & failure isolation', () => {
  it('emits onRequest, onError, and onResponse with 0-based attempt, query-free path, and zero headers/bodies', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const requests: TelemetryRequestEvent[] = [];
    const responses: TelemetryResponseEvent[] = [];
    const errors: TelemetryErrorEvent[] = [];

    const { http, fetchMock } = createHttpClient({
      maxRetries: 1,
      onRequest: (e) => {
        requests.push(e);
      },
      onResponse: (e) => {
        responses.push(e);
      },
      onError: (e) => {
        errors.push(e);
      },
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ message: 'Temporary error with ksk_test_secret_abc123' }, { status: 500 }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }, { status: 200 }));

    const result = await http.request<{ ok: boolean }>({
      method: 'GET',
      host: 'fep',
      path: '/v3/orders/ORD-99?inlineSecret=abc',
      auth: 'secretKey',
      query: { page: 1, token: 'sensitive' },
    });

    expect(result).toEqual({ ok: true });
    expect(requests).toEqual([
      { method: 'GET', hostRole: 'fep', path: '/v3/orders/ORD-99', attempt: 0 },
      { method: 'GET', hostRole: 'fep', path: '/v3/orders/ORD-99', attempt: 1 },
    ]);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.attempt).toBe(0);
    expect(errors[0]?.path).toBe('/v3/orders/ORD-99');
    expect(errors[0]?.errorClass).toBe('KashierServerError');
    expect(errors[0]?.httpStatus).toBe(500);
    expect(errors[0]?.durationMs).toBeGreaterThanOrEqual(0);
    expect(errors[0]?.error.message).not.toContain('ksk_test_secret_abc123');
    expect('headers' in (errors[0] ?? {})).toBe(false);
    expect('body' in (errors[0] ?? {})).toBe(false);

    expect(responses).toHaveLength(1);
    expect(responses[0]?.attempt).toBe(1);
    expect(responses[0]?.httpStatus).toBe(200);
    expect(responses[0]?.path).toBe('/v3/orders/ORD-99');
    expect(responses[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('swallows synchronous throws and async rejections inside telemetry hooks', async () => {
    const { http: syncThrowHttp, fetchMock: syncFetch } = createHttpClient({
      onRequest: () => {
        throw new Error('sync onRequest crash');
      },
      onResponse: () => {
        throw new Error('sync onResponse crash');
      },
      onError: () => {
        throw new Error('sync onError crash');
      },
    });

    syncFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(
      syncThrowHttp.request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      }),
    ).resolves.toEqual({ ok: true });

    syncFetch.mockResolvedValueOnce(jsonResponse({ message: 'bad' }, { status: 400 }));
    await expect(
      syncThrowHttp.request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      }),
    ).rejects.toBeInstanceOf(KashierValidationError);

    const { http: asyncRejectHttp, fetchMock: asyncFetch } = createHttpClient({
      onRequest: async () => {
        throw new Error('async onRequest rejection');
      },
      onResponse: async () => {
        throw new Error('async onResponse rejection');
      },
      onError: async () => {
        throw new Error('async onError rejection');
      },
    });

    asyncFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(
      asyncRejectHttp.request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      }),
    ).resolves.toEqual({ ok: true });

    asyncFetch.mockResolvedValueOnce(jsonResponse({ message: 'missing' }, { status: 404 }));
    await expect(
      asyncRejectHttp.request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      }),
    ).rejects.toBeInstanceOf(KashierNotFoundError);
  });

  it('rejects protocol-relative or absolute paths that could override Kashier origin', async () => {
    const { http, fetchMock } = createHttpClient();
    for (const badPath of [
      '//attacker.example/steal',
      'https://attacker.example/steal',
      'no-slash',
    ]) {
      await expect(
        http.request({
          method: 'GET',
          host: 'api',
          path: badPath,
          auth: 'secretAndApiKey',
        }),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('emits onError when caller aborts during retry backoff sleep', async () => {
    vi.useFakeTimers();
    const errors: TelemetryErrorEvent[] = [];
    const { http, fetchMock } = createHttpClient({
      maxRetries: 2,
      onError: (e) => {
        errors.push(e);
      },
    });
    const controller = new AbortController();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ message: 'Rate limited' }, { status: 429, headers: { 'Retry-After': '10' } }),
    );

    const promise = http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
        options: { signal: controller.signal },
      })
      .catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(100);
    controller.abort(new Error('abort during sleep'));
    await vi.advanceTimersByTimeAsync(0);

    const err = await promise;
    expect(err).toBeInstanceOf(KashierTimeoutError);
    expect(errors.map((e) => e.errorClass)).toEqual([
      'KashierRateLimitError',
      'KashierTimeoutError',
    ]);
  });

  it('forwards secretAndHash Kashier-Hash and scrubs echoed hash, transferApiKey, and nested undici causes', async () => {
    const { http, fetchMock } = createHttpClient({ maxRetries: 0 });
    const expectedHash = '606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec';

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          message: `Denied hash ${expectedHash} and transfer key transfer_secret_xyz789`,
        },
        { status: 401 },
      ),
    );

    const apiErr = await http
      .request({
        method: 'POST',
        host: 'fep',
        path: '/v3/orders',
        auth: 'secretAndHash',
        hash: { kind: 'order', orderReference: '99', amount: '20', currency: 'EGP' },
        body: { amount: '20' },
      })
      .catch((e: unknown) => e);

    const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(sentHeaders.get('kashier-hash')).toBe(expectedHash);
    expect(apiErr).toBeInstanceOf(KashierAuthError);
    expect((apiErr as KashierAuthError).message).toBe(
      'Denied hash [REDACTED] and transfer key [REDACTED]',
    );
    expect(JSON.stringify(apiErr)).not.toContain(expectedHash);
    expect(JSON.stringify(apiErr)).not.toContain('transfer_secret_xyz789');

    // Nested undici-style cause is preserved with secrets scrubbed
    const innerSocketErr = new Error('connect ECONNREFUSED transfer_secret_xyz789');
    const undiciErr = new TypeError('fetch failed', { cause: innerSocketErr });
    fetchMock.mockRejectedValueOnce(undiciErr);

    const netErr = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/orders',
        auth: 'secretKey',
      })
      .catch((e: unknown) => e);

    expect(netErr).toBeInstanceOf(KashierNetworkError);
    const outerCause = (netErr as KashierNetworkError).cause as TypeError;
    expect(outerCause).toBeInstanceOf(TypeError);
    expect((outerCause.cause as Error).message).toBe('connect ECONNREFUSED [REDACTED]');
  });
});

describe('Binary HTTP responses and request-scoped extraSecrets scrubbing', () => {
  it('returns Uint8Array + contentType + contentDisposition on HTTP 200 without forcing Accept: application/json', async () => {
    const { http, fetchMock } = createHttpClient();
    const rawBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe]);

    fetchMock.mockResolvedValueOnce(
      new Response(rawBytes, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment; filename="tokens.xlsx"',
        },
      }),
    );

    const res = await http.request<{
      data: Uint8Array;
      contentType: string | undefined;
      contentDisposition: string | undefined;
    }>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/tokenization/tokens/export',
      auth: 'secretKey',
      responseType: 'binary',
    });

    expect(res.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(res.data)).toEqual([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe]);
    expect(res.contentType).toBe('application/octet-stream');
    expect(res.contentDisposition).toBe('attachment; filename="tokens.xlsx"');

    const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(sentHeaders.has('accept')).toBe(false);
    expect(sentHeaders.get('authorization')).toBe('ksk_test_secret_abc123');
  });

  it('returns empty Uint8Array on HTTP 204 when responseType is binary', async () => {
    const { http, fetchMock } = createHttpClient();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    const res = await http.request<{
      data: Uint8Array;
      contentType: string | undefined;
      contentDisposition: string | undefined;
    }>({
      method: 'GET',
      host: 'api',
      path: '/v3/payment/tokenization/tokens/export',
      auth: 'secretKey',
      responseType: 'binary',
    });

    expect(res.data).toBeInstanceOf(Uint8Array);
    expect(res.data.byteLength).toBe(0);
    expect(res.contentType).toBeUndefined();
    expect(res.contentDisposition).toBeUndefined();
  });

  it('decodes non-2xx binary error bytes as UTF-8 JSON or text into normalized KashierApiError subclasses', async () => {
    const { http, fetchMock } = createHttpClient({ maxRetries: 0 });
    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({
        message: 'Export unavailable for ksk_test_secret_abc123',
        code: 'EXPORT_DISABLED',
      }),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(jsonBytes, {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const err400 = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/tokenization/tokens/export',
        auth: 'secretKey',
        responseType: 'binary',
      })
      .catch((e: unknown) => e);

    expect(err400).toBeInstanceOf(KashierValidationError);
    expect((err400 as KashierValidationError).code).toBe('EXPORT_DISABLED');
    expect((err400 as KashierValidationError).message).toBe('Export unavailable for [REDACTED]');

    const textBytes = new TextEncoder().encode('Upstream export error');
    fetchMock.mockResolvedValueOnce(
      new Response(textBytes, {
        status: 503,
        statusText: 'Service Unavailable',
      }),
    );

    const err503 = await http
      .request({
        method: 'GET',
        host: 'api',
        path: '/v3/payment/tokenization/tokens/export',
        auth: 'secretKey',
        responseType: 'binary',
      })
      .catch((e: unknown) => e);

    expect(err503).toBeInstanceOf(KashierServerError);
    expect((err503 as KashierServerError).rawBody).toBe('Upstream export error');
  });

  it('merges spec.extraSecrets into request-scoped error and cause scrubbing', async () => {
    const { http, fetchMock } = createHttpClient({ maxRetries: 0 });
    const rawPan = '5123450000002346';

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          message: `Card ${rawPan} is invalid`,
          error: { detail: `PAN=${rawPan}` },
        },
        { status: 400 },
      ),
    );

    const apiErr = await http
      .request({
        method: 'POST',
        host: 'fep',
        path: '/v3/cards/tokens',
        auth: 'kashierHash',
        hash: { kind: 'tokenization', customerReference: 'CUST-1' },
        body: { number: rawPan },
        extraSecrets: [rawPan],
      })
      .catch((e: unknown) => e);

    expect(apiErr).toBeInstanceOf(KashierValidationError);
    expect((apiErr as KashierValidationError).message).toBe('Card [REDACTED] is invalid');
    expect(JSON.stringify((apiErr as KashierValidationError).toJSON())).not.toContain(rawPan);

    fetchMock.mockRejectedValueOnce(new Error(`Socket error while sending ${rawPan}`));
    const netErr = await http
      .request({
        method: 'POST',
        host: 'fep',
        path: '/v3/cards/tokens',
        auth: 'kashierHash',
        hash: { kind: 'tokenization', customerReference: 'CUST-1' },
        body: { number: rawPan },
        extraSecrets: [rawPan],
      })
      .catch((e: unknown) => e);

    expect(netErr).toBeInstanceOf(KashierNetworkError);
    expect((netErr as KashierNetworkError).message).not.toContain(rawPan);
    expect(JSON.stringify((netErr as KashierNetworkError).toJSON())).not.toContain(rawPan);
  });
});
