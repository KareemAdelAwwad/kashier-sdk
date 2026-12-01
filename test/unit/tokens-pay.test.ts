import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  getTokenChargeOutcome,
  isMeezaNotAllowed,
  Kashier,
  KashierApiError,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierValidationError,
  type PayWithTokenResult,
  RECURRING_INTERACTION_SOURCES,
  TOKEN_CHARGE_ERROR_CODES,
  TOKEN_CHARGE_OUTCOMES,
} from '../../src/index';

interface CapturedRequest {
  url: string;
  method: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function oracleOrderHash(
  paymentApiKey: string,
  merchantId: string,
  orderRef: string,
  amount: string,
  currency: string,
  customerRef: string,
): string {
  const path = `/?payment=${merchantId}.${orderRef}.${amount}.${currency}.${customerRef}`;
  return createHmac('sha256', paymentApiKey).update(path).digest('hex');
}

describe('Pay-with-Token (client.tokens.charge) CIT/MIT charging & wire serialization', () => {
  it('exports frozen E05 Story 5.2 constants', () => {
    expect(Object.isFrozen(RECURRING_INTERACTION_SOURCES)).toBe(true);
    expect(RECURRING_INTERACTION_SOURCES).toEqual(['CONTAUTH', 'RECURRING']);
    expect(Object.isFrozen(TOKEN_CHARGE_ERROR_CODES)).toBe(true);
    expect(TOKEN_CHARGE_ERROR_CODES).toEqual({ MEEZA_NOT_ALLOWED: 'MEEZA_NOT_ALLOWED' });
    expect(Object.isFrozen(TOKEN_CHARGE_OUTCOMES)).toBe(true);
    expect(TOKEN_CHARGE_OUTCOMES).toEqual([
      'captured',
      'authentication_required',
      'declined',
      'pending',
      'unknown',
    ]);
  });

  it('signs CIT ECOMMERCE charge with Kashier-Hash matching node:crypto oracle for "20" vs "20.00" and supports installments/connectedAccount/reconciliation', async () => {
    const captured: CapturedRequest[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      captured.push({
        url,
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          response: {
            status: 'AUTHENTICATION_INITIATED',
            transactionResponseCode: 'AUTHENTICATION_IN_PROGRESS',
            authentication: {
              redirectUrl: 'https://acs.example.com/3ds/challenge-1',
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const paymentApiKey = 'pay-api-key-cit-oracle';
    const client = new Kashier({
      merchantId: 'MID-CIT-1',
      secretKey: 'ksk_test_cit_secret',
      paymentApiKey,
      mode: 'test',
      fetch: mockFetch,
    });

    // 1. Amount "20" with planId + string connectedAccount + reconciliation + default enable3DS: true
    const res1 = await client.tokens.charge({
      interactionSource: 'ECOMMERCE',
      cardToken: '  tok_cit_1  ',
      securityCode: '734',
      installments: { planId: 'plan-12m' },
      connectedAccount: 'MID-SUB-1',
      origin: 'https://checkout.example.com',
      reconciliation: {
        webhookUrl: 'https://api.example.com/kashier/webhook',
        merchantRedirect: 'https://shop.example.com/return?order=1&a=b',
        redirect: true,
      },
      metaData: { plan: 'pro' },
      timestamp: '2026-12-01T10:00:00.000Z',
      order: { reference: 'ORD-CIT-1', amount: '20', currency: 'EGP', description: 'Pro Plan' },
      customer: { reference: 'CUST-CIT-1' },
    });

    expect(res1.response?.status).toBe('AUTHENTICATION_INITIATED');
    expect(captured).toHaveLength(1);
    expect(captured[0]?.method).toBe('POST');
    expect(captured[0]?.url).toBe('https://test-fep.kashier.io/v3/orders');
    expect(captured[0]?.headers.get('kashier-hash')).toBe(
      oracleOrderHash(paymentApiKey, 'MID-CIT-1', 'ORD-CIT-1', '20', 'EGP', 'CUST-CIT-1'),
    );
    expect(captured[0]?.headers.has('authorization')).toBe(false);
    expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
    expect(captured[0]?.body).toEqual({
      apiOperation: 'PAY',
      merchantId: 'MID-CIT-1',
      paymentMethod: {
        type: 'CARD',
        card: {
          cardToken: 'tok_cit_1',
          securityCode: '734',
          enable3DS: true,
        },
      },
      order: {
        reference: 'ORD-CIT-1',
        amount: '20',
        currency: 'EGP',
        description: 'Pro Plan',
      },
      customer: { reference: 'CUST-CIT-1' },
      interactionSource: 'ECOMMERCE',
      timestamp: '2026-12-01T10:00:00.000Z',
      installments: { planId: 'plan-12m' },
      origin: 'https://checkout.example.com',
      connectedAccount: { merchantId: 'MID-SUB-1' },
      reconciliation: {
        webhookUrl: 'https://api.example.com/kashier/webhook',
        merchantRedirect: 'https://shop.example.com/return?order=1&a=b',
        redirect: true,
      },
      metaData: { plan: 'pro' },
    });

    // 2. Amount "20.00" with plandId + object connectedAccount + enable3DS: false + auto timestamp
    await client.tokens.charge({
      interactionSource: 'ECOMMERCE',
      cardToken: 'tok_cit_2',
      securityCode: '1234',
      enable3DS: false,
      installments: { plandId: 'pland-6m' },
      connectedAccount: { merchantId: 'MID-SUB-2' },
      order: { reference: 'ORD-CIT-1', amount: '20.00', currency: 'USD' },
      customer: { reference: 'CUST-CIT-1' },
    });

    expect(captured).toHaveLength(2);
    const hash20 = captured[0]?.headers.get('kashier-hash');
    const hash2000 = captured[1]?.headers.get('kashier-hash');
    expect(hash2000).toBe(
      oracleOrderHash(paymentApiKey, 'MID-CIT-1', 'ORD-CIT-1', '20.00', 'USD', 'CUST-CIT-1'),
    );
    expect(hash2000).not.toBe(hash20);
    expect(captured[1]?.body.installments).toEqual({ plandId: 'pland-6m' });
    expect(captured[1]?.body.connectedAccount).toEqual({ merchantId: 'MID-SUB-2' });
    const pm = captured[1]?.body.paymentMethod as { card?: Record<string, unknown> } | undefined;
    expect(pm?.card?.enable3DS).toBe(false);
    expect(typeof captured[1]?.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(captured[1]?.body.timestamp)))).toBe(false);
  });

  it('serializes MIT MOTO and MIT recurring (CONTAUTH & RECURRING) charges on live/test hosts with enable3DS: false', async () => {
    const captured: CapturedRequest[] = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      captured.push({
        url,
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({ status: 'SUCCESS', response: { status: 'CAPTURED', result: 'SUCCESS' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const liveClient = new Kashier({
      merchantId: 'MID-LIVE-MIT',
      secretKey: 'ksk_live_mit_secret',
      paymentApiKey: 'live-mit-pay-key',
      mode: 'live',
      fetch: mockFetch,
    });

    await liveClient.tokens.charge({
      interactionSource: 'MOTO',
      cardToken: 'tok_moto_1',
      order: { reference: 'ORD-MOTO-1', amount: '50.00', currency: 'GBP' },
      customer: { reference: 'CUST-MOTO-1' },
    });

    await liveClient.tokens.charge({
      interactionSource: 'CONTAUTH',
      cardToken: 'tok_rec_1',
      agreement: { id: 'AGR-1' },
      order: { reference: 'ORD-REC-1', amount: '99.95', currency: 'EUR' },
      customer: { reference: 'CUST-REC-1' },
    });

    await liveClient.tokens.charge({
      interactionSource: 'RECURRING',
      cardToken: 'tok_rec_2',
      agreement: { id: 'AGR-2' },
      enable3DS: false,
      order: { reference: 'ORD-REC-2', amount: '10', currency: 'EGP' },
      customer: { reference: 'CUST-REC-2' },
    });

    expect(captured).toHaveLength(3);
    for (const req of captured) {
      expect(req.url).toBe('https://fep.kashier.io/v3/orders');
      expect(req.headers.has('authorization')).toBe(false);
      expect(req.headers.has('idempotency-key')).toBe(false);
    }

    // MOTO omits securityCode, agreement, installments, sets enable3DS: false
    expect(captured[0]?.body.interactionSource).toBe('MOTO');
    expect(captured[0]?.body.paymentMethod).toEqual({
      type: 'CARD',
      card: { cardToken: 'tok_moto_1', enable3DS: false },
    });
    expect('installments' in (captured[0]?.body ?? {})).toBe(false);

    // CONTAUTH includes agreement, sets enable3DS: false
    expect(captured[1]?.body.interactionSource).toBe('CONTAUTH');
    expect(captured[1]?.body.paymentMethod).toEqual({
      type: 'CARD',
      card: { cardToken: 'tok_rec_1', agreement: { id: 'AGR-1' }, enable3DS: false },
    });

    // RECURRING includes agreement, sets enable3DS: false
    expect(captured[2]?.body.interactionSource).toBe('RECURRING');
    expect(captured[2]?.body.paymentMethod).toEqual({
      type: 'CARD',
      card: { cardToken: 'tok_rec_2', agreement: { id: 'AGR-2' }, enable3DS: false },
    });
  });

  it('rejects invalid CIT/MIT inputs and ccvToken pre-flight with KashierConfigError without echoing CVV or calling fetch', async () => {
    let fetchCalls = 0;
    const mockFetch = (async () => {
      fetchCalls++;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: 'MID-VAL',
      secretKey: 'ksk_test_val_secret',
      paymentApiKey: 'val-pay-key',
      mode: 'test',
      fetch: mockFetch,
    });

    const base = {
      cardToken: 'tok_1',
      order: { reference: 'ORD-1', amount: '20', currency: 'EGP' as const },
      customer: { reference: 'CUST-1' },
    };

    const invalidCases: Array<{ input: unknown; forbidden?: string }> = [
      { input: null },
      {
        input: { ...base, interactionSource: 'ECOMMERCE', securityCode: '99999' },
        forbidden: '99999',
      },
      { input: { ...base, interactionSource: 'ECOMMERCE', securityCode: '12a' }, forbidden: '12a' },
      { input: { ...base, interactionSource: 'ECOMMERCE' } },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          agreement: { id: 'A' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          installments: { planId: 'p1', plandId: 'p2' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          installments: {},
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          ccvToken: 'cvv_bad',
        },
        forbidden: 'cvv_bad',
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          metaData: { nested: { ccvToken: 'cvv_nested_bad' } },
        },
        forbidden: 'cvv_nested_bad',
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          metaData: { items: [{ ccvToken: 'cvv_array_bad' }] },
        },
        forbidden: 'cvv_array_bad',
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          reconciliation: { merchantRedirect: 'javascript:alert(1)' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          reconciliation: { webhookUrl: 'https:///invalid-host' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'ECOMMERCE',
          securityCode: '123',
          reconciliation: { webhookUrl: 'https://example.com/hook\r\nX-Test: 1' },
        },
      },
      { input: { ...base, interactionSource: 'MOTO', securityCode: '847' }, forbidden: '847' },
      { input: { ...base, interactionSource: 'MOTO', agreement: { id: 'AGR-1' } } },
      { input: { ...base, interactionSource: 'MOTO', installments: { planId: 'p1' } } },
      { input: { ...base, interactionSource: 'MOTO', enable3DS: true } },
      { input: { ...base, interactionSource: 'CONTAUTH' } },
      { input: { ...base, interactionSource: 'CONTAUTH', agreement: { id: '   ' } } },
      {
        input: {
          ...base,
          interactionSource: 'CONTAUTH',
          agreement: { id: 'AGR-1' },
          securityCode: '562',
        },
        forbidden: '562',
      },
      {
        input: {
          ...base,
          interactionSource: 'RECURRING',
          agreement: { id: 'AGR-1' },
          installments: { planId: 'p1' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'RECURRING',
          agreement: { id: 'AGR-1' },
          enable3DS: true,
        },
      },
      { input: { ...base, interactionSource: 'POS' } },
      {
        input: {
          ...base,
          interactionSource: 'MOTO',
          order: { reference: 'ORD-1', amount: 20, currency: 'EGP' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'MOTO',
          order: { reference: 'ORD-1', amount: '0', currency: 'EGP' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'MOTO',
          order: { reference: 'ORD-1', amount: '20', currency: 'SAR' },
        },
      },
      {
        input: {
          ...base,
          interactionSource: 'MOTO',
          reconciliation: { webhookUrl: 'ftp://bad.example.com/hook' },
        },
      },
      { input: { ...base, interactionSource: 'MOTO', connectedAccount: { merchantId: '' } } },
    ];

    for (const { input, forbidden } of invalidCases) {
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation check
      const err = await client.tokens.charge(input as any).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(KashierConfigError);
      if (forbidden && err instanceof KashierConfigError) {
        expect(err.message).not.toContain(forbidden);
        expect(JSON.stringify(err.toJSON())).not.toContain(forbidden);
      }
    }

    expect(fetchCalls).toBe(0);
  });

  it('enforces 0 default retries and zero Idempotency-Key on 503/429 fault injection, retrying only on explicit options.maxRetries > 0', async () => {
    for (const faultStatus of [503, 429] as const) {
      let attempts = 0;
      const seenHeaders: Headers[] = [];
      const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        attempts++;
        seenHeaders.push(new Headers(init?.headers));
        if (attempts === 1) {
          return new Response(
            JSON.stringify({
              messages: { en: faultStatus === 429 ? 'Too Many Requests' : 'Service Unavailable' },
            }),
            {
              status: faultStatus,
              headers: {
                'content-type': 'application/json',
                ...(faultStatus === 429 ? { 'retry-after': '0' } : {}),
              },
            },
          );
        }
        return new Response(
          JSON.stringify({
            status: 'SUCCESS',
            response: { status: 'CAPTURED', result: 'SUCCESS' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof globalThis.fetch;

      const client = new Kashier({
        merchantId: 'MID-RETRY',
        secretKey: 'ksk_test_retry_secret',
        paymentApiKey: 'retry-pay-key',
        mode: 'test',
        maxRetries: 2,
        fetch: mockFetch,
      });

      const params = {
        interactionSource: 'CONTAUTH' as const,
        cardToken: 'tok_retry',
        agreement: { id: 'AGR-RETRY' },
        order: { reference: 'ORD-RETRY', amount: '25.00', currency: 'EGP' as const },
        customer: { reference: 'CUST-RETRY' },
      };

      // Default: strictly 1 attempt (0 retries), throws KashierServerError / KashierRateLimitError
      const err = await client.tokens.charge(params).catch((e: unknown) => e);
      expect(attempts).toBe(1);
      expect(seenHeaders[0]?.has('idempotency-key')).toBe(false);
      expect(err).toBeInstanceOf(faultStatus === 429 ? KashierRateLimitError : KashierServerError);

      // Explicit opt-in options.maxRetries: 1 retries and succeeds
      attempts = 0;
      seenHeaders.length = 0;
      const res = await client.tokens.charge(params, { maxRetries: 1 });
      expect(attempts).toBe(2);
      expect(seenHeaders.every((h) => !h.has('idempotency-key'))).toBe(true);
      expect(res.response?.status).toBe('CAPTURED');
    }
  });

  it('returns HTTP 200 business declines without throwing and normalizes non-2xx errors with CVV/secrets redacted', async () => {
    const cvv = '8392';
    const paymentApiKey = 'secret-pay-key-for-redaction';

    // 1. HTTP 200 business decline (MEEZA_NOT_ALLOWED) returned without throwing
    const declineClient = new Kashier({
      merchantId: 'MID-DECLINE',
      secretKey: 'ksk_test_decline_secret',
      paymentApiKey,
      mode: 'test',
      fetch: (async () =>
        new Response(
          JSON.stringify({
            status: 'FAILURE',
            messages: { en: 'MEEZA_NOT_ALLOWED' },
            response: {
              status: 'FAILED',
              result: 'FAILURE',
              transactionResponseCode: 'MEEZA_NOT_ALLOWED',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )) as unknown as typeof globalThis.fetch,
    });

    const declined = await declineClient.tokens.charge({
      interactionSource: 'CONTAUTH',
      cardToken: 'tok_meeza',
      agreement: { id: 'AGR-MEEZA' },
      order: { reference: 'ORD-MEEZA', amount: '10', currency: 'EGP' },
      customer: { reference: 'CUST-MEEZA' },
    });
    expect(declined.status).toBe('FAILURE');
    expect(declineClient.tokens.isMeezaNotAllowed(declined)).toBe(true);
    expect(declineClient.tokens.getChargeOutcome(declined)).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
      requires3DS: false,
      isMeezaNotAllowed: true,
    });

    // 2. Non-2xx error normalization across status classes + CVV/secret redaction
    const errorMatrix = [
      {
        status: 400,
        body: { error: { cause: 'BAD_REQ', securityCode: cvv } },
        cls: KashierValidationError,
      },
      {
        status: 401,
        body: { messages: { en: 'Unauthorized' }, kashierHash: 'leaked_hash' },
        cls: KashierAuthError,
      },
      { status: 403, body: { message: 'Forbidden', cvv }, cls: KashierAuthError },
      {
        status: 404,
        body: { error: { cause: 'Unsupported Card Brand' } },
        cls: KashierNotFoundError,
      },
      {
        status: 409,
        body: { status: 'FAILURE', message: 'Duplicate order' },
        cls: KashierConflictError,
      },
      {
        status: 422,
        body: { more_info: [{ field: 'card', message: 'Invalid card', cvc: cvv }] },
        cls: KashierValidationError,
      },
      { status: 429, body: { messages: { en: 'Rate limit' } }, cls: KashierRateLimitError },
      { status: 500, body: { message: 'Internal error', cvv2: cvv }, cls: KashierServerError },
    ];

    for (const item of errorMatrix) {
      const errClient = new Kashier({
        merchantId: 'MID-ERR',
        secretKey: 'ksk_test_err_secret',
        paymentApiKey,
        mode: 'test',
        fetch: (async () =>
          new Response(JSON.stringify(item.body), {
            status: item.status,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof globalThis.fetch,
      });

      const err = await errClient.tokens
        .charge({
          interactionSource: 'ECOMMERCE',
          cardToken: 'tok_err',
          securityCode: cvv,
          order: { reference: 'ORD-ERR', amount: '15', currency: 'EGP' },
          customer: { reference: 'CUST-ERR' },
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(item.cls);
      if (item.status === 422) {
        const validationErr = err as KashierValidationError;
        expect(validationErr.moreInfo).toEqual([
          { field: 'card', message: 'Invalid card', cvc: '[REDACTED]' },
        ]);
      }
      const json = JSON.stringify((err as KashierApiError).toJSON());
      expect(json).not.toContain(cvv);
      expect(json).not.toContain(paymentApiKey);
      expect(json).not.toContain('leaked_hash');
    }
  });
});

describe('getTokenChargeOutcome & isMeezaNotAllowed pure fail-closed helpers', () => {
  it('classifies every truth-matrix outcome accurately and never throws on malformed/circular inputs', () => {
    const client = new Kashier({
      merchantId: 'MID-OUTCOME',
      secretKey: 'ksk_test_outcome_secret',
      paymentApiKey: 'outcome-pay-key',
      mode: 'test',
    });

    // Captured & Authorized
    const captured = getTokenChargeOutcome({
      status: 'SUCCESS',
      response: { status: 'CAPTURED', result: 'SUCCESS', transactionResponseCode: '00' },
    });
    expect(captured).toMatchObject({
      outcome: 'captured',
      isCaptured: true,
      requires3DS: false,
      redirectUrl: undefined,
      isMeezaNotAllowed: false,
      status: 'CAPTURED',
      transactionResponseCode: '00',
    });
    expect(client.tokens.getChargeOutcome({ response: { status: 'AUTHORIZED' } })).toMatchObject({
      outcome: 'captured',
      isCaptured: true,
    });

    // 3DS authentication_required via status, transactionResponseCode, or redirectUrl
    expect(
      getTokenChargeOutcome({
        response: {
          status: 'AUTHENTICATION_INITIATED',
          authentication: { redirectUrl: 'https://acs.example.com/3ds' },
        },
      }),
    ).toMatchObject({
      outcome: 'authentication_required',
      isCaptured: false,
      requires3DS: true,
      redirectUrl: 'https://acs.example.com/3ds',
      isMeezaNotAllowed: false,
    });
    expect(
      getTokenChargeOutcome({
        response: { transactionResponseCode: 'AUTHENTICATION_IN_PROGRESS' },
      }),
    ).toMatchObject({
      outcome: 'authentication_required',
      requires3DS: true,
    });
    expect(
      getTokenChargeOutcome({
        response: { authentication: { redirectUrl: 'https://acs.example.com/only-url' } },
      }),
    ).toMatchObject({
      outcome: 'authentication_required',
      requires3DS: true,
      redirectUrl: 'https://acs.example.com/only-url',
    });

    // Declined (generic)
    for (const payload of [
      { response: { status: 'FAILED' } },
      { response: { status: 'FAILURE' } },
      { response: { status: 'REJECTED' } },
      { response: { status: 'CAPTURED', result: 'FAILURE' } },
      { status: 'FAILURE' },
    ] satisfies PayWithTokenResult[]) {
      expect(getTokenChargeOutcome(payload)).toMatchObject({
        outcome: 'declined',
        isCaptured: false,
        requires3DS: false,
        isMeezaNotAllowed: false,
      });
    }

    // Pending / Initiated
    expect(getTokenChargeOutcome({ response: { status: 'PENDING' } })).toMatchObject({
      outcome: 'pending',
      isCaptured: false,
      requires3DS: false,
      isMeezaNotAllowed: false,
    });
    expect(getTokenChargeOutcome({ response: { status: 'INITIATED' } })).toMatchObject({
      outcome: 'pending',
    });

    // MEEZA_NOT_ALLOWED across HTTP 200 and KashierApiError placements
    const meezaInputs: unknown[] = [
      { status: 'FAILURE', response: { transactionResponseCode: 'MEEZA_NOT_ALLOWED' } },
      { response: { error: { cause: 'MEEZA_NOT_ALLOWED' } } },
      { messages: { en: 'Card rejected: MEEZA_NOT_ALLOWED for recurring' } },
      new KashierApiError('MEEZA_NOT_ALLOWED', {
        httpStatus: 400,
        endpoint: 'POST /v3/orders',
        code: 'MEEZA_NOT_ALLOWED',
      }),
      new KashierApiError('Declined', {
        httpStatus: 400,
        endpoint: 'POST /v3/orders',
        messages: { en: 'Error MEEZA_NOT_ALLOWED' },
      }),
      new KashierApiError('Declined', {
        httpStatus: 400,
        endpoint: 'POST /v3/orders',
        rawBody: { error: { cause: 'MEEZA_NOT_ALLOWED' } },
      }),
      {
        status: 'FAILURE',
        response: { status: 'FAILED', transactionResponseMessage: { en: 'MEEZA_NOT_ALLOWED' } },
      },
      {
        status: 'FAILURE',
        response: { status: 'DECLINED', transactionResponseMessage: 'MEEZA_NOT_ALLOWED' },
      },
      { status: 'FAILURE', messages: { ar: 'MEEZA_NOT_ALLOWED غير مسموح' } },
      new KashierApiError('Declined', {
        httpStatus: 400,
        endpoint: 'POST /v3/orders',
        moreInfo: [{ detail: 'MEEZA_NOT_ALLOWED' }],
      }),
      new KashierApiError('Declined', {
        httpStatus: 400,
        endpoint: 'POST /v3/orders',
        cause: new Error('Gateway returned MEEZA_NOT_ALLOWED'),
      }),
    ];
    for (const item of meezaInputs) {
      expect(isMeezaNotAllowed(item)).toBe(true);
      expect(client.tokens.isMeezaNotAllowed(item)).toBe(true);
      expect(getTokenChargeOutcome(item as PayWithTokenResult)).toMatchObject({
        outcome: 'declined',
        isCaptured: false,
        requires3DS: false,
        isMeezaNotAllowed: true,
      });
    }

    // Terminal statuses and KashierApiError/top-level FAILURE never misclassify as 3DS or captured
    expect(
      getTokenChargeOutcome({
        status: 'SUCCESS',
        response: {
          status: 'CAPTURED',
          result: 'SUCCESS',
          authentication: { redirectUrl: 'https://checkout.kashier.io/3ds/completed' },
        },
      }),
    ).toMatchObject({
      outcome: 'captured',
      isCaptured: true,
      requires3DS: false,
      redirectUrl: undefined,
    });
    expect(
      getTokenChargeOutcome({
        status: 'FAILURE',
        response: {
          status: 'FAILED',
          result: 'FAILURE',
          authentication: { redirectUrl: 'https://checkout.kashier.io/3ds/failed' },
        },
      }),
    ).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
      requires3DS: false,
    });
    expect(
      getTokenChargeOutcome({
        status: 'FAILURE',
        response: { status: 'CAPTURED' },
      }),
    ).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
      requires3DS: false,
    });
    expect(
      getTokenChargeOutcome(
        new KashierApiError('Invalid request', {
          httpStatus: 400,
          endpoint: 'POST /v3/orders',
          rawBody: {
            response: {
              status: 'CAPTURED',
              authentication: { redirectUrl: 'https://checkout.kashier.io/3ds/err' },
            },
          },
        }),
      ),
    ).toMatchObject({
      outcome: 'unknown',
      isCaptured: false,
      requires3DS: false,
    });
    expect(getTokenChargeOutcome({ response: { status: 'DECLINED' } })).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
    });
    // Empty response.authentication falls back to top-level authentication.redirectUrl
    expect(
      getTokenChargeOutcome({
        status: 'AUTHENTICATION_INITIATED',
        response: { authentication: {} },
        authentication: { redirectUrl: 'https://checkout.kashier.io/3ds/fallback' },
      } as unknown as PayWithTokenResult),
    ).toMatchObject({
      outcome: 'authentication_required',
      requires3DS: true,
      redirectUrl: 'https://checkout.kashier.io/3ds/fallback',
    });

    // Word-boundary check prevents false positives on prefixed/suffixed MEEZA_NOT_ALLOWED strings
    for (const nonMeeza of [
      'MEEZA_NOT_ALLOWED_V2',
      'NOT_MEEZA_NOT_ALLOWED',
      { messages: { en: 'ERR_MEEZA_NOT_ALLOWED_LEGACY' } },
    ]) {
      expect(isMeezaNotAllowed(nonMeeza)).toBe(false);
    }

    // Non-Meeza KashierApiError without FAILURE rawBody classifies fail-closed as unknown
    const serverErr = new KashierServerError('Gateway timeout', {
      httpStatus: 504,
      endpoint: 'POST /v3/orders',
    });
    expect(isMeezaNotAllowed(serverErr)).toBe(false);
    expect(getTokenChargeOutcome(serverErr).outcome).toBe('unknown');

    // Plain-object error snapshots (err.toJSON() and structural { code, rawBody }) preserve status/code and decline classification
    const declinedApiErr = new KashierNotFoundError('Unsupported Card Brand', {
      httpStatus: 404,
      endpoint: 'POST /v3/orders',
      code: 'UNSUPPORTED_CARD_BRAND',
      rawBody: {
        status: 'FAILURE',
        error: { cause: 'Unsupported Card Brand' },
      },
    });
    const declinedSnapshot = declinedApiErr.toJSON();
    expect(getTokenChargeOutcome(declinedSnapshot)).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
      requires3DS: false,
      isMeezaNotAllowed: false,
      status: 'FAILURE',
      transactionResponseCode: 'UNSUPPORTED_CARD_BRAND',
    });
    expect(
      getTokenChargeOutcome({
        code: 'INSUFFICIENT_FUNDS',
        rawBody: {
          response: {
            status: 'REJECTED',
            result: 'FAILURE',
          },
        },
      }),
    ).toMatchObject({
      outcome: 'declined',
      isCaptured: false,
      requires3DS: false,
      isMeezaNotAllowed: false,
      status: 'REJECTED',
      transactionResponseCode: 'INSUFFICIENT_FUNDS',
    });

    // Malformed, primitive, circular, and throwing-getter inputs never throw
    const circular: Record<string, unknown> = { status: 'WEIRD' };
    circular.self = circular;
    const hostile = Object.defineProperty({}, 'response', {
      get() {
        throw new Error('getter explosion');
      },
      enumerable: true,
    });

    for (const bad of [null, undefined, 42, true, '', 'not-meeza', [], {}, circular, hostile]) {
      expect(() => isMeezaNotAllowed(bad)).not.toThrow();
      expect(isMeezaNotAllowed(bad)).toBe(false);
      // biome-ignore lint/suspicious/noExplicitAny: intentional malformed input test
      expect(() => getTokenChargeOutcome(bad as any)).not.toThrow();
      // biome-ignore lint/suspicious/noExplicitAny: intentional malformed input test
      expect(getTokenChargeOutcome(bad as any).outcome).toBe('unknown');
    }
  });
});
