import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CARD_BRANDS,
  type CreateCardTokenParams,
  createTokenizationHash,
  Kashier,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierNetworkError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierValidationError,
  type ListMerchantTokensParams,
} from '../../src/index';

afterEach(() => {
  vi.restoreAllMocks();
});

interface CapturedRequest {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function createMockFetch(
  handler: (req: CapturedRequest, index: number) => Response | Promise<Response>,
) {
  const calls: CapturedRequest[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const req: CapturedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    const index = calls.length;
    calls.push(req);
    return handler(req, index);
  }) as typeof globalThis.fetch;

  return { fetch, calls };
}

describe('CARD_BRANDS constant', () => {
  it('exposes frozen Visa, Mastercard, MEEZA values', () => {
    expect(CARD_BRANDS).toEqual(['Visa', 'Mastercard', 'MEEZA']);
    expect(Object.isFrozen(CARD_BRANDS)).toBe(true);
  });
});

describe('client.tokens customer fep operations (/v3/cards/*)', () => {
  it('listByCustomer routes to fep with Kashier-Hash tokenization auth, auto-injected merchantId, and safe GET retries', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { fetch, calls } = createMockFetch((_req, index) => {
      if (index === 0) {
        return jsonResponse({ message: 'Transient error' }, 503);
      }
      return jsonResponse({
        status: 'SUCCESS',
        messages: { en: 'OK' },
        response: {
          paymentMethods: [
            {
              type: 'CARD',
              card: {
                cardToken: 'tok_visa_001',
                cardBrand: 'Visa',
                number: '411111******1111',
                nameOnCard: 'Test User',
                expiry: { month: '12', year: '2029' },
                type: 'perm',
              },
              customer: { reference: 'CUST-42' },
            },
          ],
        },
      });
    });

    const client = new Kashier({
      merchantId: 'MID-TOK-1',
      secretKey: 'ksk_test_tok_secret',
      paymentApiKey: 'pay_key_tok_1',
      mode: 'test',
      maxRetries: 2,
      fetch,
    });

    const res = await client.tokens.listByCustomer('  CUST-42  ', {
      headers: {
        Authorization: 'Bearer attacker-override',
        'Kashier-Hash': 'attacker-hash',
        'X-Trace-Id': 'trace-list-cust',
      },
    });

    expect(calls).toHaveLength(2);
    expect(res.status).toBe('SUCCESS');
    expect(res.response?.paymentMethods?.[0]?.card?.cardToken).toBe('tok_visa_001');

    const expectedHash = await createTokenizationHash(
      { merchantId: 'MID-TOK-1', customerReference: 'CUST-42' },
      'pay_key_tok_1',
    );
    const req = calls[0];
    expect(req?.method).toBe('GET');
    expect(req?.url).toBe(
      'https://test-fep.kashier.io/v3/cards/customer?merchantId=MID-TOK-1&customerReference=CUST-42',
    );
    expect(req?.headers.get('kashier-hash')).toBe(expectedHash);
    expect(req?.headers.has('authorization')).toBe(false);
    expect(req?.headers.get('x-trace-id')).toBe('trace-list-cust');
  });

  it('get routes to fep /v3/cards/tokens/{encodedToken} with Kashier-Hash and merchantId+customerReference query', async () => {
    const { fetch, calls } = createMockFetch(() =>
      jsonResponse({
        status: 'SUCCESS',
        response: {
          paymentMethod: {
            type: 'CARD',
            card: {
              cardToken: 'tok/special?1',
              number: '512345******2346',
              expiry: { month: '05', year: '30' },
            },
          },
        },
      }),
    );

    const client = new Kashier({
      merchantId: 'MID-TOK-2',
      secretKey: 'ksk_live_tok_secret',
      paymentApiKey: 'pay_key_tok_2',
      mode: 'live',
      fetch,
    });

    const res = await client.tokens.get('  tok/special?1  ', {
      customerReference: '  CUST-99  ',
    });

    expect(res.response?.paymentMethod?.card?.cardToken).toBe('tok/special?1');
    expect(calls).toHaveLength(1);

    const expectedHash = await createTokenizationHash(
      { merchantId: 'MID-TOK-2', customerReference: 'CUST-99' },
      'pay_key_tok_2',
    );
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe(
      `https://fep.kashier.io/v3/cards/tokens/${encodeURIComponent('tok/special?1')}?merchantId=MID-TOK-2&customerReference=CUST-99`,
    );
    expect(calls[0]?.headers.get('kashier-hash')).toBe(expectedHash);
    expect(calls[0]?.headers.has('authorization')).toBe(false);
  });

  it('deleteByCustomer routes to fep with mandatory merchantId query, 0 retries on 503/429, and zero Idempotency-Key', async () => {
    for (const faultStatus of [503, 429] as const) {
      const { fetch, calls } = createMockFetch((_req, index) => {
        if (index === 0) {
          return jsonResponse({ message: 'Fault injected' }, faultStatus, { 'Retry-After': '0' });
        }
        return jsonResponse({ status: 'SUCCESS' });
      });

      const client = new Kashier({
        merchantId: 'MID-TOK-DEL',
        secretKey: 'ksk_test_tok_del',
        paymentApiKey: 'pay_key_tok_del',
        mode: 'test',
        maxRetries: 2,
        fetch,
      });

      const err = await client.tokens
        .deleteByCustomer('tok_del_1', 'CUST-DEL-1')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(faultStatus === 503 ? KashierServerError : KashierRateLimitError);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.method).toBe('DELETE');
      expect(calls[0]?.url).toBe(
        'https://test-fep.kashier.io/v3/cards/tokens/tok_del_1?merchantId=MID-TOK-DEL&customerReference=CUST-DEL-1',
      );
      expect(calls[0]?.headers.has('idempotency-key')).toBe(false);
      expect(calls[0]?.headers.has('authorization')).toBe(false);
    }
  });

  it('create serializes normalized PAN, injects merchantId+customer, enforces 0 retries on 503/429, and scrubs PAN/CVV on errors', async () => {
    const formattedPan = '5123 4500-0000 2346';
    const normalizedPan = '5123450000002346';
    const cvv = '737';

    // 1. Success serialization
    const { fetch: okFetch, calls: okCalls } = createMockFetch(() =>
      jsonResponse({
        status: 'SUCCESS',
        response: {
          paymentMethod: {
            type: 'CARD',
            card: {
              number: '512345******2346',
              cardToken: 'tok_created_1',
              cardDataToken: 'data_tok_1',
              cvvToken: 'cvv_tok_1',
            },
          },
        },
      }),
    );

    const okClient = new Kashier({
      merchantId: 'MID-TOK-CREATE',
      secretKey: 'ksk_test_create',
      paymentApiKey: 'pay_key_create',
      mode: 'test',
      maxRetries: 2,
      fetch: okFetch,
    });

    const created = await okClient.tokens.create({
      customerReference: '  CUST-CRT-1  ',
      card: {
        number: formattedPan,
        expiry: { month: '08', year: '2029' },
        nameOnCard: '  Jane Doe  ',
        securityCode: cvv,
      },
    });

    expect(created.response?.paymentMethod?.card?.cardToken).toBe('tok_created_1');
    expect(okCalls).toHaveLength(1);
    expect(okCalls[0]?.method).toBe('POST');
    expect(okCalls[0]?.url).toBe('https://test-fep.kashier.io/v3/cards/tokens');
    expect(okCalls[0]?.headers.has('idempotency-key')).toBe(false);
    expect(okCalls[0]?.headers.has('authorization')).toBe(false);
    expect(okCalls[0]?.body).toEqual({
      merchantId: 'MID-TOK-CREATE',
      customerReference: 'CUST-CRT-1',
      paymentMethod: {
        type: 'CARD',
        card: {
          number: normalizedPan,
          expiry: { month: '08', year: '2029' },
          nameOnCard: 'Jane Doe',
          securityCode: cvv,
        },
      },
      customer: {
        reference: 'CUST-CRT-1',
      },
    });

    // 2. API error echoing raw PAN, formatted PAN, and securityCode -> fully scrubbed, 0 retries
    const { fetch: errFetch, calls: errCalls } = createMockFetch(() =>
      jsonResponse(
        {
          message: `Tokenization failed for ${normalizedPan} (raw ${formattedPan})`,
          card: { number: normalizedPan, securityCode: cvv },
        },
        400,
      ),
    );

    const errClient = new Kashier({
      merchantId: 'MID-TOK-CREATE',
      secretKey: 'ksk_test_create',
      paymentApiKey: 'pay_key_create',
      mode: 'test',
      maxRetries: 2,
      fetch: errFetch,
    });

    const apiErr = await errClient.tokens
      .create({
        customerReference: 'CUST-CRT-1',
        card: {
          number: formattedPan,
          expiry: { month: '08', year: '29' },
          securityCode: cvv,
        },
      })
      .catch((e: unknown) => e);

    expect(apiErr).toBeInstanceOf(KashierValidationError);
    const serializedErr = JSON.stringify((apiErr as KashierValidationError).toJSON());
    expect(serializedErr).not.toContain(normalizedPan);
    expect(serializedErr).not.toContain(formattedPan);
    expect(serializedErr).not.toContain(`"securityCode":"${cvv}"`);
    expect(errCalls).toHaveLength(1);

    // 3. Fault injection 503 -> 200 and 429 -> 200 must NOT retry POST /v3/cards/tokens
    for (const faultStatus of [503, 429] as const) {
      const { fetch: faultFetch, calls: faultCalls } = createMockFetch((_req, index) => {
        if (index === 0) {
          return jsonResponse({ message: 'Transient' }, faultStatus, { 'Retry-After': '0' });
        }
        return jsonResponse({ status: 'SUCCESS' });
      });
      const faultClient = new Kashier({
        merchantId: 'MID-TOK-CREATE',
        secretKey: 'ksk_test_create',
        paymentApiKey: 'pay_key_create',
        mode: 'test',
        maxRetries: 2,
        fetch: faultFetch,
      });

      const err = await faultClient.tokens
        .create({
          customerReference: 'CUST-CRT-1',
          card: { number: normalizedPan, expiry: { month: '08', year: '29' } },
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(faultStatus === 503 ? KashierServerError : KashierRateLimitError);
      expect(faultCalls).toHaveLength(1);
    }

    // 4. Network error containing raw PAN -> scrubbed via extraSecrets
    const netClient = new Kashier({
      merchantId: 'MID-TOK-CREATE',
      secretKey: 'ksk_test_create',
      paymentApiKey: 'pay_key_create',
      mode: 'test',
      maxRetries: 2,
      fetch: (async () => {
        throw new Error(`Connection reset sending ${normalizedPan}`);
      }) as unknown as typeof globalThis.fetch,
    });
    const netErr = await netClient.tokens
      .create({
        customerReference: 'CUST-CRT-1',
        card: { number: normalizedPan, expiry: { month: '08', year: '29' } },
      })
      .catch((e: unknown) => e);

    expect(netErr).toBeInstanceOf(KashierNetworkError);
    expect((netErr as KashierNetworkError).message).not.toContain(normalizedPan);
  });

  it('rejects invalid customer fep inputs pre-flight with KashierConfigError without echoing PAN or CVV', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({ status: 'SUCCESS' }));
    const client = new Kashier({
      merchantId: 'MID-TOK-GUARD',
      secretKey: 'ksk_test_guard',
      paymentApiKey: 'pay_key_guard',
      mode: 'test',
      fetch,
    });

    for (const badRef of ['', '   ', null, undefined, 42]) {
      await expect(client.tokens.listByCustomer(badRef as string)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
    }

    for (const badToken of ['', '   ', '.', '..', ' . ', ' .. ', null, 123]) {
      await expect(
        client.tokens.get(badToken as string, { customerReference: 'CUST-1' }),
      ).rejects.toBeInstanceOf(KashierConfigError);
      await expect(
        client.tokens.deleteByCustomer(badToken as string, 'CUST-1'),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    for (const badParams of [null, undefined, [], { customerReference: '' }]) {
      await expect(
        client.tokens.get('tok_1', badParams as { customerReference: string }),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    const secretPan = '512345000000'; // 12 digits (invalid)
    const secretCvv = '99999'; // 5 digits (invalid)
    const badCreateInputs: Array<{ label: string; input: unknown; forbidden?: string }> = [
      { label: 'null params', input: null },
      { label: 'blank customerReference', input: { customerReference: ' ', card: {} } },
      { label: 'missing card', input: { customerReference: 'CUST-1' } },
      {
        label: 'invalid PAN',
        input: {
          customerReference: 'CUST-1',
          card: { number: secretPan, expiry: { month: '05', year: '29' } },
        },
        forbidden: secretPan,
      },
      {
        label: 'invalid month 13',
        input: {
          customerReference: 'CUST-1',
          card: { number: '5123450000002346', expiry: { month: '13', year: '29' } },
        },
      },
      {
        label: 'invalid year 202',
        input: {
          customerReference: 'CUST-1',
          card: { number: '5123450000002346', expiry: { month: '05', year: '202' } },
        },
      },
      {
        label: 'blank nameOnCard',
        input: {
          customerReference: 'CUST-1',
          card: {
            number: '5123450000002346',
            expiry: { month: '05', year: '29' },
            nameOnCard: '   ',
          },
        },
      },
      {
        label: 'invalid securityCode',
        input: {
          customerReference: 'CUST-1',
          card: {
            number: '5123450000002346',
            expiry: { month: '05', year: '29' },
            securityCode: secretCvv,
          },
        },
        forbidden: secretCvv,
      },
    ];

    for (const { label, input, forbidden } of badCreateInputs) {
      const err = await client.tokens
        .create(input as CreateCardTokenParams)
        .catch((e: unknown) => e);
      expect(err, `Expected KashierConfigError for ${label}`).toBeInstanceOf(KashierConfigError);
      if (forbidden && err instanceof KashierConfigError) {
        expect(err.message).not.toContain(forbidden);
        expect(JSON.stringify(err.toJSON())).not.toContain(forbidden);
      }
    }

    expect(calls).toHaveLength(0);
  });
});

describe('client.tokens merchant api operations (/v3/payment/tokenization/tokens*)', () => {
  it('list routes to api with raw secretKey, whitelists page/limit/sortType, preserves raw envelope, and supports GET retries', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const payload = {
      message: 'success',
      data: [
        {
          token: 'tok_merchant_1',
          cardNumber: '512345******2346',
          cardHolderName: 'Jane Doe',
          customerReference: 'CUST-1',
          agreementId: 'AGR-1',
          agreementType: 'RECURRING',
          agreementExpiry: 'N/A',
        },
      ],
      pagination: { total: 1, limit: 20, page: 1, pages: 1 },
    };

    const { fetch, calls } = createMockFetch((_req, index) => {
      if (index === 0) {
        return jsonResponse({ message: 'Temp' }, 503);
      }
      return jsonResponse(payload);
    });

    const client = new Kashier({
      merchantId: 'MID-API-1',
      secretKey: 'ksk_test_api_secret_1',
      paymentApiKey: 'pay_key_api_1',
      mode: 'test',
      maxRetries: 2,
      fetch,
    });

    const res = await client.tokens.list(
      {
        page: 2,
        limit: 10,
        sortType: -1,
        unknownKey: 'should-be-stripped',
      } as unknown as ListMerchantTokensParams,
      {
        headers: {
          Authorization: 'Bearer attacker',
          'X-Request-Id': 'req-123',
        },
      },
    );

    expect(res).toEqual(payload);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe(
      'https://test-api.kashier.io/v3/payment/tokenization/tokens?page=2&limit=10&sortType=-1',
    );
    expect(calls[0]?.headers.get('authorization')).toBe('ksk_test_api_secret_1');
    expect(calls[0]?.headers.get('authorization')).not.toContain('Bearer ');
    expect(calls[0]?.headers.has('api-key')).toBe(false);
    expect(calls[0]?.headers.get('x-request-id')).toBe('req-123');

    // Empty / undefined params omit query string
    await client.tokens.list();
    await client.tokens.list({ page: undefined, limit: undefined, sortType: undefined });
    expect(calls[2]?.url).toBe('https://test-api.kashier.io/v3/payment/tokenization/tokens');
    expect(calls[3]?.url).toBe('https://test-api.kashier.io/v3/payment/tokenization/tokens');
  });

  it('export returns Web-Standard Uint8Array + headers on 200/204 without forcing Accept: application/json and normalizes non-2xx errors', async () => {
    const bytes = new Uint8Array([0x4b, 0x41, 0x53, 0x48, 0x00, 0x01]);
    const { fetch, calls } = createMockFetch((_req, index) => {
      if (index === 0) {
        return new Response(bytes, {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': 'attachment; filename="tokens.bin"',
          },
        });
      }
      if (index === 1) {
        return new Response(null, { status: 204 });
      }
      return new Response(
        new TextEncoder().encode(JSON.stringify({ message: 'Forbidden export' })),
        { status: 403, headers: { 'content-type': 'application/json' } },
      );
    });

    const client = new Kashier({
      merchantId: 'MID-EXP-1',
      secretKey: 'ksk_live_exp_secret',
      paymentApiKey: 'pay_key_exp',
      mode: 'live',
      fetch,
    });

    const res200 = await client.tokens.export();
    expect(res200.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(res200.data)).toEqual([0x4b, 0x41, 0x53, 0x48, 0x00, 0x01]);
    expect(res200.contentType).toBe('application/octet-stream');
    expect(res200.contentDisposition).toBe('attachment; filename="tokens.bin"');
    expect(calls[0]?.url).toBe('https://api.kashier.io/v3/payment/tokenization/tokens/export');
    expect(calls[0]?.headers.get('authorization')).toBe('ksk_live_exp_secret');
    expect(calls[0]?.headers.has('accept')).toBe(false);

    const res204 = await client.tokens.export();
    expect(res204.data).toBeInstanceOf(Uint8Array);
    expect(res204.data.byteLength).toBe(0);
    expect(res204.contentType).toBeUndefined();
    expect(res204.contentDisposition).toBeUndefined();

    await expect(client.tokens.export()).rejects.toBeInstanceOf(KashierAuthError);

    // Transient 503 with UTF-8 error bytes retries safely on GET binary export and recovers on 200
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { fetch: retryFetch, calls: retryCalls } = createMockFetch((_req, index) =>
      index === 0
        ? new Response(new TextEncoder().encode('Temporary export outage'), { status: 503 })
        : new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
            status: 200,
            headers: { 'content-type': 'application/octet-stream' },
          }),
    );
    const retryClient = new Kashier({
      merchantId: 'MID-EXP-RETRY',
      secretKey: 'ksk_test_exp_retry',
      paymentApiKey: 'pay_key_exp_retry',
      mode: 'test',
      fetch: retryFetch,
    });
    const recovered = await retryClient.tokens.export();
    expect(retryCalls).toHaveLength(2);
    expect(Array.from(recovered.data)).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it('delete routes to api with raw secretKey, URL-encodes token, enforces 0 retries on 503/429, and emits zero Idempotency-Key', async () => {
    const { fetch: okFetch, calls: okCalls } = createMockFetch(() =>
      jsonResponse({ message: 'Token deleted', status: 'SUCCESS' }),
    );
    const okClient = new Kashier({
      merchantId: 'MID-DEL-API',
      secretKey: 'ksk_test_del_api',
      paymentApiKey: 'pay_key_del_api',
      mode: 'test',
      maxRetries: 2,
      fetch: okFetch,
    });

    const res = await okClient.tokens.delete('tok/admin?x=1');
    expect(res.status).toBe('SUCCESS');
    expect(okCalls[0]?.method).toBe('DELETE');
    expect(okCalls[0]?.url).toBe(
      `https://test-api.kashier.io/v3/payment/tokenization/tokens/${encodeURIComponent('tok/admin?x=1')}`,
    );
    expect(okCalls[0]?.headers.get('authorization')).toBe('ksk_test_del_api');
    expect(okCalls[0]?.headers.has('idempotency-key')).toBe(false);

    for (const faultStatus of [503, 429] as const) {
      const { fetch: faultFetch, calls: faultCalls } = createMockFetch((_req, index) => {
        if (index === 0) {
          return jsonResponse({ message: 'Fault' }, faultStatus, { 'Retry-After': '0' });
        }
        return jsonResponse({ status: 'SUCCESS' });
      });
      const faultClient = new Kashier({
        merchantId: 'MID-DEL-API',
        secretKey: 'ksk_test_del_api',
        paymentApiKey: 'pay_key_del_api',
        mode: 'test',
        maxRetries: 2,
        fetch: faultFetch,
      });

      const err = await faultClient.tokens.delete('tok_fault_1').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(faultStatus === 503 ? KashierServerError : KashierRateLimitError);
      expect(faultCalls).toHaveLength(1);
    }
  });

  it('rejects invalid merchant list params and invalid delete tokens pre-flight with KashierConfigError', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({}));
    const client = new Kashier({
      merchantId: 'MID-API-GUARD',
      secretKey: 'ksk_test_api_guard',
      paymentApiKey: 'pay_key_api_guard',
      mode: 'test',
      fetch,
    });

    for (const badList of [
      null,
      [],
      'invalid',
      { page: 0 },
      { page: -1 },
      { page: 1.5 },
      { limit: 0 },
      { limit: -5 },
      { sortType: 0 },
      { sortType: 2 },
      { sortType: '1' },
    ]) {
      await expect(client.tokens.list(badList as ListMerchantTokensParams)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
    }

    for (const badToken of ['', '   ', '.', '..', ' . ', ' .. ', null, 42]) {
      await expect(client.tokens.delete(badToken as string)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
    }

    expect(calls).toHaveLength(0);
  });
});

describe('client.tokens error normalization (all 8 Kashier envelopes) and concurrent tenant isolation', () => {
  it('normalizes all 8 Kashier API error envelopes across fep and api token endpoints', async () => {
    const envelopes: Array<{ status: number; body: unknown; expectedClass: unknown }> = [
      {
        status: 400,
        body: { status: 'FAILURE', messages: { en: 'No cards found', ar: 'لا توجد بطاقات' } },
        expectedClass: KashierValidationError,
      },
      {
        status: 401,
        body: { message: 'Unauthorized token access' },
        expectedClass: KashierAuthError,
      },
      {
        status: 403,
        body: { error: 'Forbidden merchant scope' },
        expectedClass: KashierAuthError,
      },
      {
        status: 404,
        body: { error: { cause: 'NOT_FOUND', explanation: 'Token does not exist' } },
        expectedClass: KashierNotFoundError,
      },
      {
        status: 409,
        body: { code: 'DUPLICATE_TOKEN', error: { message: 'Token already exists' } },
        expectedClass: KashierConflictError,
      },
      {
        status: 422,
        body: { more_info: [{ message: 'Invalid sortType value' }] },
        expectedClass: KashierValidationError,
      },
      {
        status: 429,
        body: { response: { message: 'Rate limit exceeded' } },
        expectedClass: KashierRateLimitError,
      },
      {
        status: 500,
        body: { response: { error: 'Internal tokenization failure' } },
        expectedClass: KashierServerError,
      },
    ];

    for (const env of envelopes) {
      const { fetch } = createMockFetch(() => jsonResponse(env.body, env.status));
      const client = new Kashier({
        merchantId: 'MID-ENV',
        secretKey: 'ksk_test_env',
        paymentApiKey: 'pay_key_env',
        mode: 'test',
        maxRetries: 0,
        fetch,
      });

      const fepErr = await client.tokens.listByCustomer('CUST-ENV').catch((e: unknown) => e);
      expect(fepErr).toBeInstanceOf(env.expectedClass);

      const apiErr = await client.tokens.list().catch((e: unknown) => e);
      expect(apiErr).toBeInstanceOf(env.expectedClass);
    }
  });

  it('isolates two concurrent Kashier instances across test/live fep and api token operations', async () => {
    const tenantA = createMockFetch((req) => {
      if (req.url.includes('/export')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return jsonResponse({ status: 'SUCCESS', data: [] });
    });
    const tenantB = createMockFetch((req) => {
      if (req.url.includes('/export')) {
        return new Response(new Uint8Array([4, 5, 6]), { status: 200 });
      }
      return jsonResponse({ status: 'SUCCESS', data: [] });
    });

    const clientA = new Kashier({
      merchantId: 'MID-TENANT-A',
      secretKey: 'ksk_test_tenant_a_secret',
      paymentApiKey: 'pay_key_tenant_a',
      mode: 'test',
      fetch: tenantA.fetch,
    });
    const clientB = new Kashier({
      merchantId: 'MID-TENANT-B',
      secretKey: 'ksk_live_tenant_b_secret',
      paymentApiKey: 'pay_key_tenant_b',
      mode: 'live',
      fetch: tenantB.fetch,
    });

    const [expA, expB] = await Promise.all([
      clientA.tokens.listByCustomer('CUST-A').then(() => clientA.tokens.export()),
      clientB.tokens.listByCustomer('CUST-B').then(() => clientB.tokens.export()),
    ]);

    expect(Array.from(expA.data)).toEqual([1, 2, 3]);
    expect(Array.from(expB.data)).toEqual([4, 5, 6]);

    expect(tenantA.calls[0]?.url).toContain('https://test-fep.kashier.io/v3/cards/customer');
    expect(tenantA.calls[0]?.url).toContain('merchantId=MID-TENANT-A');
    expect(tenantA.calls[1]?.headers.get('authorization')).toBe('ksk_test_tenant_a_secret');

    expect(tenantB.calls[0]?.url).toContain('https://fep.kashier.io/v3/cards/customer');
    expect(tenantB.calls[0]?.url).toContain('merchantId=MID-TENANT-B');
    expect(tenantB.calls[1]?.headers.get('authorization')).toBe('ksk_live_tenant_b_secret');

    expect(tenantA.calls[0]?.headers.get('kashier-hash')).not.toBe(
      tenantB.calls[0]?.headers.get('kashier-hash'),
    );
  });
});
