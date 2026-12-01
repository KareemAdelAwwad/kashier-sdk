import { describe, expect, it } from 'vitest';
import {
  FEE_INTERACTION_SOURCES,
  getMinimumInstallmentAmount,
  type InstallmentBank,
  type InstallmentBankPlanGroup,
  Kashier,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierTimeoutError,
  KashierValidationError,
  normalizeInstallmentBank,
} from '../../src/index';
import * as webhooksSubpath from '../../src/webhooks/index';

interface CapturedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
}

const TEST_SECRET = 'ksk_test_reference_secret_12345';
const LIVE_SECRET = 'ksk_live_reference_secret_67890';
const PAY_API_KEY = 'pay_api_reference_secret_abcde';

function createMockFetch(
  handler: (call: CapturedCall, callIndex: number) => Response | Promise<Response>,
): { readonly fetch: typeof globalThis.fetch; readonly calls: CapturedCall[] } {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const call: CapturedCall = { url, method, headers };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as typeof globalThis.fetch;

  return { fetch: fetchImpl, calls };
}

function jsonResponse(payload: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('client.reference resource', () => {
  it('exports frozen FEE_INTERACTION_SOURCES and preserves webhooks subpath isolation', () => {
    expect(FEE_INTERACTION_SOURCES).toEqual(['POS', 'ECOMMERCE']);
    expect(Object.isFrozen(FEE_INTERACTION_SOURCES)).toBe(true);
    expect(Object.keys(webhooksSubpath)).toHaveLength(15);
    expect('FEE_INTERACTION_SOURCES' in webhooksSubpath).toBe(false);
    expect('getMinimumInstallmentAmount' in webhooksSubpath).toBe(false);
    expect('normalizeInstallmentBank' in webhooksSubpath).toBe(false);
    expect('createReferenceResource' in webhooksSubpath).toBe(false);
    expect('requireTrimmedString' in webhooksSubpath).toBe(false);
  });

  it('wires all 5 /v2/constants/* routes on api host with auth: none and strips spoofed auth headers', async () => {
    const { fetch, calls } = createMockFetch((call) => {
      if (call.url.endsWith('/v2/constants/banks')) {
        return jsonResponse({
          short: [{ code: 'CIB', name: 'CIB' }],
          long: [{ code: 'CIB', name: 'Commercial International Bank', country: 'EG' }],
        });
      }
      if (call.url.endsWith('/v2/constants/cities')) {
        return jsonResponse([{ code: 'CAI', name: 'Cairo', arName: 'القاهرة' }]);
      }
      if (call.url.endsWith('/v2/constants/countries')) {
        return jsonResponse([{ isoCode: 'EG', name: 'Egypt', currency: 'EGP' }]);
      }
      if (call.url.endsWith('/v2/constants/industries')) {
        return jsonResponse([
          {
            code: 'RETAIL',
            name: 'Retail',
            sectors: [{ code: 'APPAREL', name: 'Apparel' }],
          },
        ]);
      }
      if (call.url.endsWith('/v2/constants/payment-method-definition')) {
        return jsonResponse({ card: { enabled: true }, wallet: { enabled: true } });
      }
      return jsonResponse({ unexpected: call.url }, 500);
    });

    const client = new Kashier({
      merchantId: 'MID-REF-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    expect(Object.isFrozen(client.reference)).toBe(true);

    const spoofedHeaders = {
      Authorization: 'Bearer spoofed_token',
      'api-key': 'spoofed_api_key',
      'Kashier-Hash': 'spoofed_hash',
      'X-Trace-Id': 'trace-const-1',
    };

    const banks = await client.reference.listBanks({ headers: spoofedHeaders });
    const cities = await client.reference.listCities({ headers: spoofedHeaders });
    const countries = await client.reference.listCountries({ headers: spoofedHeaders });
    const industries = await client.reference.listIndustries({ headers: spoofedHeaders });
    const defs = await client.reference.getPaymentMethodDefinitions({ headers: spoofedHeaders });

    expect(banks.short?.[0]?.code).toBe('CIB');
    expect(cities[0]?.name).toBe('Cairo');
    expect(countries[0]?.isoCode).toBe('EG');
    expect(industries[0]?.sectors?.[0]?.code).toBe('APPAREL');
    expect(defs.card).toEqual({ enabled: true });

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://test-api.kashier.io/v2/constants/banks',
      'GET https://test-api.kashier.io/v2/constants/cities',
      'GET https://test-api.kashier.io/v2/constants/countries',
      'GET https://test-api.kashier.io/v2/constants/industries',
      'GET https://test-api.kashier.io/v2/constants/payment-method-definition',
    ]);

    for (const call of calls) {
      expect(call.headers.has('authorization')).toBe(false);
      expect(call.headers.has('api-key')).toBe(false);
      expect(call.headers.has('kashier-hash')).toBe(false);
      expect(call.headers.get('x-trace-id')).toBe('trace-const-1');
    }
  });

  it('wires calculateFees, listDiscounts, and unwrapped getExchangeRate on api host with raw secretKey auth', async () => {
    const { fetch, calls } = createMockFetch((call) => {
      if (call.url.includes('/v2/payment-fees/calculate')) {
        return jsonResponse({
          amount: 100.5,
          totalAmount: 103.25,
          fees: 2.75,
          currency: 'EGP',
          interactionSource: 'ECOMMERCE',
        });
      }
      if (call.url.endsWith('/v2/discounts')) {
        return jsonResponse({
          data: [{ _id: 'disc-1', code: 'SAVE10', percentage: 10, isActive: true }],
        });
      }
      if (call.url.includes('/v3/payment/exchange-rate')) {
        return jsonResponse({
          success: true,
          timestamp: 1733068800,
          base: 'USD',
          date: '2026-12-01',
          rates: { EGP: 49.25, EUR: 0.92 },
        });
      }
      return jsonResponse({ unexpected: call.url }, 500);
    });

    const liveClient = new Kashier({
      merchantId: 'MID-REF-LIVE',
      secretKey: LIVE_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'live',
      fetch,
    });

    const feeFromNum = await liveClient.reference.calculateFees({
      amount: 100.5,
      interactionSource: 'ECOMMERCE',
      apiVersion: undefined,
    });
    const feeFromStr = await liveClient.reference.calculateFees({
      amount: ' 250.75 ',
      interactionSource: 'POS',
      apiVersion: ' 2 ',
    });
    const discounts = await liveClient.reference.listDiscounts();
    const rateAll = await liveClient.reference.getExchangeRate();
    const ratePair = await liveClient.reference.getExchangeRate({ from: ' usd ', to: ' egp ' });
    const rateUndefined = await liveClient.reference.getExchangeRate({
      from: undefined,
      to: undefined,
    });

    expect(feeFromNum.fees).toBe(2.75);
    expect(feeFromStr.totalAmount).toBe(103.25);
    expect(discounts.data[0]?.code).toBe('SAVE10');
    expect(rateAll).toEqual({
      success: true,
      timestamp: 1733068800,
      base: 'USD',
      date: '2026-12-01',
      rates: { EGP: 49.25, EUR: 0.92 },
    });
    expect(ratePair.rates.EGP).toBe(49.25);
    expect(rateUndefined.base).toBe('USD');

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://api.kashier.io/v2/payment-fees/calculate?amount=100.5&interactionSource=ECOMMERCE',
      'GET https://api.kashier.io/v2/payment-fees/calculate?amount=250.75&interactionSource=POS&apiVersion=2',
      'GET https://api.kashier.io/v2/discounts',
      'GET https://api.kashier.io/v3/payment/exchange-rate',
      'GET https://api.kashier.io/v3/payment/exchange-rate?from=USD&to=EGP',
      'GET https://api.kashier.io/v3/payment/exchange-rate',
    ]);

    for (const call of calls) {
      expect(call.headers.get('authorization')).toBe(LIVE_SECRET);
      expect(call.headers.get('authorization')?.startsWith('Bearer ')).toBe(false);
      expect(call.headers.has('api-key')).toBe(false);
      expect(call.headers.has('kashier-hash')).toBe(false);
    }
  });

  it('wires getInstallmentBanks and getInstallmentPlans with auth: none, auto-injected mid, default EGP, and raw wire keys', async () => {
    const rawBank: InstallmentBank = {
      fiId: 'FI-CIB',
      bankName: 'CIB',
      minimunInstallmentAmount: 500,
      banknSystemID: 'SYS-CIB-01',
    };
    const rawPlanGroup: InstallmentBankPlanGroup = {
      fiId: 'FI-CIB',
      bankName: 'CIB',
      'Minimum installment amount': 500,
      'Bank system ID': 'SYS-CIB-01',
      'Supported BINs': ['411111', '520000'],
      plans: [
        {
          'Merchant Plan ID': 'PLAN-6M',
          'Installment amount per month': 250,
          'Supported BINs': ['411111'],
        },
      ],
    };

    const { fetch, calls } = createMockFetch((call) => {
      if (call.url.includes('/merchant/installments/banks/plans')) {
        return jsonResponse({ status: 'SUCCESS', body: [rawBank] });
      }
      if (call.url.includes('/merchant/installments/plans')) {
        return jsonResponse({ status: 'SUCCESS', body: [rawPlanGroup] });
      }
      return jsonResponse({ unexpected: call.url }, 500);
    });

    const client = new Kashier({
      merchantId: 'MID-INST-DEFAULT',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    const banksAutoMid = await client.reference.getInstallmentBanks(
      { amount: 1500, clientType: undefined },
      { headers: { Authorization: 'Bearer spoofed' } },
    );
    const banksCustomMid = await client.reference.getInstallmentBanks({
      amount: '2500.50',
      mid: ' MID-OVERRIDE ',
      clientType: ' web ',
    });
    const plansByFiId = await client.reference.getInstallmentPlans({
      amount: 1500,
      fiId: ' FI-CIB ',
    });
    const plansByCardBin = await client.reference.getInstallmentPlans({
      amount: '3000',
      cardBin: ' 411111 ',
      currency: 'EGP',
      mid: 'MID-BIN',
      clientType: 'mobile',
    });

    expect(banksAutoMid.body?.[0]?.minimunInstallmentAmount).toBe(500);
    expect(banksAutoMid.body?.[0]?.banknSystemID).toBe('SYS-CIB-01');
    expect(banksCustomMid.status).toBe('SUCCESS');
    expect(plansByFiId.body?.[0]?.['Minimum installment amount']).toBe(500);
    expect(plansByFiId.body?.[0]?.plans?.[0]?.['Merchant Plan ID']).toBe('PLAN-6M');
    expect(plansByCardBin.body?.[0]?.['Supported BINs']).toEqual(['411111', '520000']);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://test-api.kashier.io/merchant/installments/banks/plans?mid=MID-INST-DEFAULT&amount=1500',
      'GET https://test-api.kashier.io/merchant/installments/banks/plans?mid=MID-OVERRIDE&amount=2500.50&clientType=web',
      'GET https://test-api.kashier.io/merchant/installments/plans?mid=MID-INST-DEFAULT&amount=1500&currency=EGP&fiId=FI-CIB',
      'GET https://test-api.kashier.io/merchant/installments/plans?mid=MID-BIN&amount=3000&currency=EGP&cardBin=411111&clientType=mobile',
    ]);

    for (const call of calls) {
      expect(call.headers.has('authorization')).toBe(false);
      expect(call.headers.has('api-key')).toBe(false);
      expect(call.headers.has('kashier-hash')).toBe(false);
    }
  });

  it('rejects invalid calculateFees, getExchangeRate, getInstallmentBanks, and getInstallmentPlans inputs pre-flight with KashierConfigError', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({}));
    const client = new Kashier({
      merchantId: 'MID-VAL-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    const badToken = 'SECRET_INPUT_MUST_NOT_ECHO_999';
    const cases: Array<() => Promise<unknown>> = [
      // calculateFees
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.reference.calculateFees(null as any),
      () => client.reference.calculateFees({ amount: 0, interactionSource: 'POS' }),
      () => client.reference.calculateFees({ amount: -10, interactionSource: 'POS' }),
      () => client.reference.calculateFees({ amount: Number.NaN, interactionSource: 'POS' }),
      () =>
        client.reference.calculateFees({
          amount: Number.POSITIVE_INFINITY,
          interactionSource: 'POS',
        }),
      () => client.reference.calculateFees({ amount: '0', interactionSource: 'POS' }),
      () => client.reference.calculateFees({ amount: '0.00', interactionSource: 'POS' }),
      () => client.reference.calculateFees({ amount: '-5', interactionSource: 'POS' }),
      () => client.reference.calculateFees({ amount: badToken, interactionSource: 'POS' }),
      () =>
        client.reference.calculateFees({
          amount: 100,
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          interactionSource: 'INVALID' as any,
        }),
      () =>
        client.reference.calculateFees({
          amount: 100,
          interactionSource: 'ECOMMERCE',
          apiVersion: '   ',
        }),

      // getExchangeRate
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.reference.getExchangeRate('USD' as any),
      () => client.reference.getExchangeRate({ from: 'US' }),
      () => client.reference.getExchangeRate({ from: 'EGPP' }),
      () => client.reference.getExchangeRate({ from: '123' }),
      () => client.reference.getExchangeRate({ to: badToken }),
      () => client.reference.getExchangeRate({ to: '   ' }),

      // getInstallmentBanks
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.reference.getInstallmentBanks(null as any),
      () => client.reference.getInstallmentBanks({ amount: 0 }),
      () => client.reference.getInstallmentBanks({ amount: -50 }),
      () => client.reference.getInstallmentBanks({ amount: badToken }),
      () => client.reference.getInstallmentBanks({ amount: 1000, mid: '   ' }),
      () => client.reference.getInstallmentBanks({ amount: 1000, clientType: '   ' }),

      // getInstallmentPlans
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.reference.getInstallmentPlans(null as any),
      () => client.reference.getInstallmentPlans({ amount: 0, fiId: 'FI-1' }),
      () =>
        client.reference.getInstallmentPlans({
          amount: 1000,
          fiId: 'FI-1',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          currency: 'USD' as any,
        }),
      () =>
        client.reference.getInstallmentPlans({
          amount: 1000,
          fiId: 'FI-1',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          currency: 'egp' as any,
        }),
      () =>
        client.reference.getInstallmentPlans({
          amount: 1000,
          fiId: 'FI-1',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          currency: null as any,
        }),
      // Missing both fiId and cardBin
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.reference.getInstallmentPlans({ amount: 1000 } as any),
      // Passing BOTH fiId and cardBin
      () =>
        client.reference.getInstallmentPlans({
          amount: 1000,
          fiId: 'FI-1',
          cardBin: '411111',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
        } as any),
      () => client.reference.getInstallmentPlans({ amount: 1000, fiId: '   ' }),
      () => client.reference.getInstallmentPlans({ amount: 1000, cardBin: '   ' }),
      () => client.reference.getInstallmentPlans({ amount: 1000, fiId: 'FI-1', mid: '   ' }),
      () => client.reference.getInstallmentPlans({ amount: 1000, fiId: 'FI-1', clientType: '   ' }),
      // Scientific-notation numeric amounts rejected consistently with string inputs
      () => client.reference.calculateFees({ amount: 1e-7, interactionSource: 'ECOMMERCE' }),
      () => client.reference.getInstallmentBanks({ amount: 1e21 }),
    ];

    for (const run of cases) {
      let caught: unknown;
      try {
        await run();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (caught instanceof KashierConfigError) {
        expect(caught.message).not.toContain(badToken);
      }
    }

    expect(calls).toHaveLength(0);
  });

  it('provides pure sync AD-5 installment helpers via both root kashier-sdk and client.reference without mutating inputs', () => {
    const client = new Kashier({
      merchantId: 'MID-HELP-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch: createMockFetch(() => jsonResponse({})).fetch,
    });

    const step1Bank: InstallmentBank = Object.freeze({
      fiId: 'FI-1',
      bankName: 'Bank A',
      minimunInstallmentAmount: 1000,
      banknSystemID: 'SYS-1',
    });
    const step2Group: InstallmentBankPlanGroup = Object.freeze({
      fiId: 'FI-2',
      bankName: 'Bank B',
      'Minimum installment amount': 750,
      'Bank system ID': 'SYS-2',
    });

    // Step 1 typo key
    expect(getMinimumInstallmentAmount(step1Bank)).toBe(1000);
    expect(client.reference.getMinimumInstallmentAmount(step1Bank)).toBe(1000);

    // Step 2 spaced key
    expect(getMinimumInstallmentAmount(step2Group)).toBe(750);
    expect(client.reference.getMinimumInstallmentAmount(step2Group)).toBe(750);

    // Nullish, missing, negative, array, and non-finite inputs return undefined without throwing;
    // null/NaN minimunInstallmentAmount falls back to 'Minimum installment amount'
    expect(getMinimumInstallmentAmount(null)).toBeUndefined();
    expect(getMinimumInstallmentAmount(undefined)).toBeUndefined();
    expect(client.reference.getMinimumInstallmentAmount(null)).toBeUndefined();
    expect(getMinimumInstallmentAmount({})).toBeUndefined();
    expect(getMinimumInstallmentAmount({ minimunInstallmentAmount: -500 })).toBeUndefined();
    expect(
      // biome-ignore lint/suspicious/noExplicitAny: runtime resilience test
      getMinimumInstallmentAmount([500] as any),
    ).toBeUndefined();
    expect(
      getMinimumInstallmentAmount({
        // biome-ignore lint/suspicious/noExplicitAny: runtime fallback test
        minimunInstallmentAmount: null as any,
        'Minimum installment amount': 650,
      }),
    ).toBe(650);
    expect(
      getMinimumInstallmentAmount({
        minimunInstallmentAmount: Number.NaN,
        'Minimum installment amount': 700,
      }),
    ).toBe(700);
    expect(
      // biome-ignore lint/suspicious/noExplicitAny: runtime resilience test
      normalizeInstallmentBank([] as any),
    ).toEqual({
      minimumInstallmentAmount: undefined,
      bankSystemId: undefined,
    });
    expect(getMinimumInstallmentAmount({ minimunInstallmentAmount: Number.NaN })).toBeUndefined();
    expect(
      getMinimumInstallmentAmount({ minimunInstallmentAmount: Number.POSITIVE_INFINITY }),
    ).toBeUndefined();
    expect(
      // biome-ignore lint/suspicious/noExplicitAny: runtime resilience test
      getMinimumInstallmentAmount({ 'Minimum installment amount': '500' as any }),
    ).toBeUndefined();

    // normalizeInstallmentBank preserves raw fields, adds clean camelCase views, and never mutates input
    const normalizedRoot = normalizeInstallmentBank(step1Bank);
    const normalizedBound = client.reference.normalizeInstallmentBank(step1Bank);

    expect(normalizedRoot).toEqual({
      fiId: 'FI-1',
      bankName: 'Bank A',
      minimunInstallmentAmount: 1000,
      banknSystemID: 'SYS-1',
      minimumInstallmentAmount: 1000,
      bankSystemId: 'SYS-1',
    });
    expect(normalizedBound).toEqual(normalizedRoot);
    expect(normalizedRoot).not.toBe(step1Bank);
    expect('minimumInstallmentAmount' in step1Bank).toBe(false);
    expect('bankSystemId' in step1Bank).toBe(false);

    // Bank with missing typo fields produces undefined normalized fields without throwing
    const normalizedEmpty = normalizeInstallmentBank({ bankName: 'Minimal Bank' });
    expect(normalizedEmpty.minimumInstallmentAmount).toBeUndefined();
    expect(normalizedEmpty.bankSystemId).toBeUndefined();

    // Nullish inputs do not throw and return undefined normalized fields
    // biome-ignore lint/suspicious/noExplicitAny: runtime resilience test
    expect(normalizeInstallmentBank(null as any)).toEqual({
      minimumInstallmentAmount: undefined,
      bankSystemId: undefined,
    });
    // biome-ignore lint/suspicious/noExplicitAny: runtime resilience test
    expect(client.reference.normalizeInstallmentBank(undefined as any)).toEqual({
      minimumInstallmentAmount: undefined,
      bankSystemId: undefined,
    });
  });

  it('inherits safe GET retries and honors caller AbortSignal and maxRetries overrides', async () => {
    let attempts = 0;
    const { fetch } = createMockFetch(() => {
      attempts++;
      if (attempts === 1) {
        return jsonResponse({ message: 'Temporarily unavailable' }, 503, { 'retry-after': '0' });
      }
      return jsonResponse({
        success: true,
        timestamp: 1733068800,
        base: 'USD',
        date: '2026-12-01',
        rates: { EGP: 50 },
      });
    });

    const client = new Kashier({
      merchantId: 'MID-RETRY-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      maxRetries: 1,
      fetch,
    });

    const res = await client.reference.getExchangeRate({ from: 'USD', to: 'EGP' });
    expect(res.rates.EGP).toBe(50);
    expect(attempts).toBe(2);

    // Caller abort rejects immediately with KashierTimeoutError
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    await expect(client.reference.listBanks({ signal: controller.signal })).rejects.toBeInstanceOf(
      KashierTimeoutError,
    );
  });

  it('normalizes all 8 Kashier error envelopes on reference routes and scrubs secrets', async () => {
    const envelopes: Array<{
      readonly status: number;
      readonly body: unknown;
      readonly contentType?: string;
      readonly expectedClass: abstract new (...args: never[]) => Error;
    }> = [
      {
        status: 400,
        body: { messages: { en: `Bad currency with ${TEST_SECRET}` }, status: 'FAILURE' },
        expectedClass: KashierValidationError,
      },
      {
        status: 401,
        body: { error: { cause: 'INVALID_KEY', explanation: `Rejected ${TEST_SECRET}` } },
        expectedClass: KashierAuthError,
      },
      {
        status: 403,
        body: { message: `Forbidden for ${TEST_SECRET}` },
        expectedClass: KashierAuthError,
      },
      {
        status: 404,
        body: { message: 'Endpoint not found' },
        expectedClass: KashierNotFoundError,
      },
      {
        status: 409,
        body: { error: `Conflict with ${PAY_API_KEY}` },
        expectedClass: KashierConflictError,
      },
      {
        status: 429,
        body: { message: 'Rate limit exceeded' },
        expectedClass: KashierRateLimitError,
      },
      {
        status: 500,
        body: { errors: [{ msg: `Server crash ${TEST_SECRET}` }] },
        expectedClass: KashierServerError,
      },
      {
        status: 502,
        body: `<html><body>Bad Gateway ${TEST_SECRET}</body></html>`,
        contentType: 'text/html',
        expectedClass: KashierServerError,
      },
    ];

    for (const env of envelopes) {
      const { fetch } = createMockFetch(() =>
        typeof env.body === 'string'
          ? new Response(env.body, {
              status: env.status,
              headers: { 'content-type': env.contentType ?? 'text/plain' },
            })
          : jsonResponse(env.body, env.status),
      );

      const client = new Kashier({
        merchantId: 'MID-ERR-1',
        secretKey: TEST_SECRET,
        paymentApiKey: PAY_API_KEY,
        mode: 'test',
        maxRetries: 0,
        fetch,
      });

      let caught: unknown;
      try {
        await client.reference.getExchangeRate({ from: 'USD', to: 'EGP' });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(env.expectedClass);
      const serialized = JSON.stringify(
        caught && typeof caught === 'object' && 'toJSON' in caught
          ? (caught as { toJSON(): unknown }).toJSON()
          : caught,
      );
      expect(serialized).not.toContain(TEST_SECRET);
      expect(serialized).not.toContain(PAY_API_KEY);
      if (caught instanceof Error) {
        expect(caught.message).not.toContain(TEST_SECRET);
        expect(caught.message).not.toContain(PAY_API_KEY);
      }
    }
  });
});
