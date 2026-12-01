import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import * as sdk from '../../src/index';
import {
  create3dsResumeHash,
  createOrderHash,
  createTokenizationHash,
  Kashier,
  KashierConfigError,
} from '../../src/index';

describe('Kashier client instantiation and isolation', () => {
  it('supports concurrent isolated test and live clients with trimmed credentials and optional hooks', async () => {
    const customFetch = (async () =>
      new Response('{}', { status: 200 })) as unknown as typeof globalThis.fetch;
    const onRequest = () => {};
    const onResponse = () => {};
    const onError = () => {};

    const tenantTest = new Kashier({
      merchantId: '  mid-0-1  ',
      secretKey: '  ksk_test_tenantA_secret_999  ',
      paymentApiKey: '  11111  ',
      transferApiKey: '  transfer_secret_A  ',
      mode: 'test',
      timeoutMs: 5000,
      maxRetries: 3,
      fetch: customFetch,
      onRequest,
      onResponse,
      onError,
    });

    const tenantLive = new Kashier({
      merchantId: '  MID-LIVE-2  ',
      secretKey: '  ksk_live_tenantB_secret_888  ',
      paymentApiKey: '  live_pay_key_B  ',
      mode: 'live',
      maxRetries: 0,
    });

    const legacyClient = new Kashier({
      merchantId: 'MID-LEGACY',
      secretKey: 'legacy_unprefixed_secret_key',
      paymentApiKey: 'legacy_pay_key',
      mode: 'live',
    });

    expect(tenantTest.mode).toBe('test');
    expect(tenantTest.merchantId).toBe('mid-0-1');
    expect(tenantLive.mode).toBe('live');
    expect(tenantLive.merchantId).toBe('MID-LIVE-2');
    expect(legacyClient.mode).toBe('live');
    expect(Object.isFrozen(tenantTest.crypto)).toBe(true);

    // Verify trimmed merchantId and paymentApiKey match official Kashier-Hash vector
    const hashA = await tenantTest.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
    });
    expect(hashA).toBe('606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec');

    // Concurrent client produces an independent hash using its own credentials
    const hashB = await tenantLive.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
    });
    expect(hashB).not.toBe(hashA);

    // Bound 3DS, tokenization, and customerReference hashes match standalone helpers exactly
    const hashWithCustomer = await tenantTest.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
      customerReference: 'CUST-42',
    });
    expect(hashWithCustomer).toBe(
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
    const resumeHash = await tenantTest.crypto.create3dsResumeHash({ kashierOrderId: 'ORD-77' });
    expect(resumeHash).toBe(
      await create3dsResumeHash({ merchantId: 'mid-0-1', kashierOrderId: 'ORD-77' }, '11111'),
    );
    const tokenHash = await tenantTest.crypto.createTokenizationHash({
      customerReference: 'CUST-1',
    });
    expect(tokenHash).toBe(
      await createTokenizationHash({ merchantId: 'mid-0-1', customerReference: 'CUST-1' }, '11111'),
    );
  });

  it('never exposes secrets via Object.keys, JSON.stringify, or util.inspect', () => {
    const secretKey = 'ksk_test_super_secret_value_12345';
    const paymentApiKey = 'pay_api_super_secret_67890';
    const transferApiKey = 'transfer_api_super_secret_abcde';

    const client = new Kashier({
      merchantId: 'MID-999',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
    });

    expect(Object.keys(client).sort()).toEqual([
      'crypto',
      'customers',
      'merchantId',
      'mode',
      'orders',
      'paymentLinks',
      'reference',
      'sessions',
      'tokens',
      'webhooks',
    ]);
    expect(Object.getOwnPropertyNames(client).sort()).toEqual([
      'crypto',
      'customers',
      'merchantId',
      'mode',
      'orders',
      'paymentLinks',
      'reference',
      'sessions',
      'tokens',
      'webhooks',
    ]);
    expect(Object.isFrozen(client.customers)).toBe(true);
    expect(Object.keys(client.customers).sort()).toEqual([
      'create',
      'delete',
      'export',
      'exportBatch',
      'get',
      'list',
      'listAuditLogs',
      'listPaymentLinks',
      'update',
    ]);
    expect(Object.isFrozen(client.paymentLinks)).toBe(true);
    expect(Object.keys(client.paymentLinks).sort()).toEqual([
      'create',
      'createAndShare',
      'delete',
      'export',
      'get',
      'getStatistics',
      'list',
      'listEvents',
      'reshare',
      'share',
      'update',
    ]);
    expect(Object.isFrozen(client.reference)).toBe(true);
    expect(Object.keys(client.reference).sort()).toEqual([
      'calculateFees',
      'getExchangeRate',
      'getInstallmentBanks',
      'getInstallmentPlans',
      'getMinimumInstallmentAmount',
      'getPaymentMethodDefinitions',
      'listBanks',
      'listCities',
      'listCountries',
      'listDiscounts',
      'listIndustries',
      'normalizeInstallmentBank',
    ]);
    expect(Object.isFrozen(client.sessions)).toBe(true);
    expect(Object.keys(client.sessions).sort()).toEqual([
      'create',
      'getStatus',
      'list',
      'parseRedirectParams',
      'verifyRedirectSignature',
    ]);
    expect(Object.isFrozen(client.orders)).toBe(true);
    expect(Object.keys(client.orders).sort()).toEqual([
      'capture',
      'exportTransactions',
      'getReconciliationStatus',
      'getTransaction',
      'isSafeToRetry',
      'listTransactions',
      'refund',
      'reverse',
      'search',
      'void',
    ]);
    expect(Object.isFrozen(client.tokens)).toBe(true);
    expect(Object.keys(client.tokens).sort()).toEqual([
      'charge',
      'create',
      'delete',
      'deleteByCustomer',
      'export',
      'get',
      'getChargeOutcome',
      'isMeezaNotAllowed',
      'list',
      'listByCustomer',
    ]);
    expect(Object.isFrozen(client.webhooks)).toBe(true);
    expect(Object.keys(client.webhooks).sort()).toEqual([
      'create',
      'delete',
      'getPayoutFinalityStatus',
      'isPayoutFinal',
      'list',
      'listEvents',
      'listTransactionRecords',
      'listTransferRecords',
      'parsePayment',
      'parsePayout',
      'resendRecord',
      'test',
      'update',
      'verify',
      'verifyAndParse',
      'verifyPayment',
      'verifyPayout',
    ]);

    const serialized = JSON.stringify(client);
    const inspected = inspect(client, { depth: 5, showHidden: true });
    const inspectedCustomers = inspect(client.customers, { depth: 5, showHidden: true });
    const inspectedPaymentLinks = inspect(client.paymentLinks, { depth: 5, showHidden: true });
    const inspectedReference = inspect(client.reference, { depth: 5, showHidden: true });
    const inspectedSessions = inspect(client.sessions, { depth: 5, showHidden: true });
    const inspectedOrders = inspect(client.orders, { depth: 5, showHidden: true });
    const inspectedTokens = inspect(client.tokens, { depth: 5, showHidden: true });
    const inspectedWebhooks = inspect(client.webhooks, { depth: 5, showHidden: true });

    for (const secret of [secretKey, paymentApiKey, transferApiKey]) {
      expect(serialized).not.toContain(secret);
      expect(inspected).not.toContain(secret);
      expect(inspectedCustomers).not.toContain(secret);
      expect(inspectedPaymentLinks).not.toContain(secret);
      expect(inspectedReference).not.toContain(secret);
      expect(inspectedSessions).not.toContain(secret);
      expect(inspectedOrders).not.toContain(secret);
      expect(inspectedTokens).not.toContain(secret);
      expect(inspectedWebhooks).not.toContain(secret);
    }
  });

  it('isolates concurrent test and live client.sessions instances with independent transport and credentials', async () => {
    const testCalls: Array<{ url: string; headers: Headers; body: unknown }> = [];
    const liveCalls: Array<{ url: string; headers: Headers; body: unknown }> = [];

    const testFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      testCalls.push({
        url,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return new Response(
        JSON.stringify({
          _id: 'sess-test-1',
          sessionUrl: 'https://payments.kashier.io/session/sess-test-1?mode=test',
          status: 'CREATED',
          merchantId: 'MID-TENANT-TEST',
          expireAt: '2026-12-01T00:00:00.000Z',
          failureAttempts: 0,
          capturedAmount: 0,
          refundedAmount: 0,
          paymentParams: {
            amount: 50,
            currency: 'EGP',
            order: 'ORD-TEST-1',
            merchantRedirect: 'https://test.example.com/cb',
          },
          history: [],
          webhookNotifications: [],
          createdAt: '2026-11-29T00:00:00.000Z',
          updatedAt: '2026-11-29T00:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const liveFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      liveCalls.push({
        url,
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return new Response(
        JSON.stringify({
          _id: 'sess-live-1',
          sessionUrl: 'https://payments.kashier.io/session/sess-live-1',
          status: 'CREATED',
          merchantId: 'MID-TENANT-LIVE',
          expireAt: '2026-12-01T00:00:00.000Z',
          failureAttempts: 0,
          capturedAmount: 0,
          refundedAmount: 0,
          paymentParams: {
            amount: 99,
            currency: 'USD',
            order: 'ORD-LIVE-1',
            merchantRedirect: 'https://live.example.com/cb',
          },
          history: [],
          webhookNotifications: [],
          createdAt: '2026-11-29T00:00:00.000Z',
          updatedAt: '2026-11-29T00:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const testClient = new Kashier({
      merchantId: 'MID-TENANT-TEST',
      secretKey: 'ksk_test_tenant_isolated_secret',
      paymentApiKey: 'test-pay-key-isolated',
      mode: 'test',
      fetch: testFetch,
    });

    const liveClient = new Kashier({
      merchantId: 'MID-TENANT-LIVE',
      secretKey: 'ksk_live_tenant_isolated_secret',
      paymentApiKey: 'live-pay-key-isolated',
      mode: 'live',
      fetch: liveFetch,
    });

    const [testSession, liveSession] = await Promise.all([
      testClient.sessions.create({
        amount: '50',
        currency: 'EGP',
        order: 'ORD-TEST-1',
        expireAt: '2026-12-01T00:00:00.000Z',
        merchantRedirect: 'https://test.example.com/cb',
        customer: { email: 'test@example.com' },
      }),
      liveClient.sessions.create({
        amount: '99',
        currency: 'USD',
        order: 'ORD-LIVE-1',
        expireAt: '2026-12-01T00:00:00.000Z',
        merchantRedirect: 'https://live.example.com/cb',
        customer: { email: 'live@example.com' },
      }),
    ]);

    expect(testSession._id).toBe('sess-test-1');
    expect(liveSession._id).toBe('sess-live-1');

    expect(testCalls).toHaveLength(1);
    expect(testCalls[0]?.url).toBe('https://test-api.kashier.io/v3/payment/sessions');
    expect(testCalls[0]?.headers.get('authorization')).toBe('ksk_test_tenant_isolated_secret');
    expect(testCalls[0]?.headers.get('api-key')).toBe('test-pay-key-isolated');
    expect((testCalls[0]?.body as Record<string, unknown> | undefined)?.merchantId).toBe(
      'MID-TENANT-TEST',
    );

    expect(liveCalls).toHaveLength(1);
    expect(liveCalls[0]?.url).toBe('https://api.kashier.io/v3/payment/sessions');
    expect(liveCalls[0]?.headers.get('authorization')).toBe('ksk_live_tenant_isolated_secret');
    expect(liveCalls[0]?.headers.get('api-key')).toBe('live-pay-key-isolated');
    expect((liveCalls[0]?.body as Record<string, unknown> | undefined)?.merchantId).toBe(
      'MID-TENANT-LIVE',
    );
  });

  it('isolates concurrent test and live client.orders instances with independent transport and credentials', async () => {
    const testCalls: Array<{ url: string; headers: Headers }> = [];
    const liveCalls: Array<{ url: string; headers: Headers }> = [];

    const testFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      testCalls.push({ url, headers: new Headers(init?.headers) });
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          data: [
            {
              merchantOrderId: 'ORD-TEST-1',
              orderId: 'KASH-TEST-1',
              status: 'CAPTURED',
              reconcilation: 'OK',
              transactions: [],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const liveFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      liveCalls.push({ url, headers: new Headers(init?.headers) });
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          data: [
            {
              merchantOrderId: 'ORD-LIVE-1',
              orderId: 'KASH-LIVE-1',
              status: 'CAPTURED',
              reconcilation: 'OK',
              transactions: [],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const testClient = new Kashier({
      merchantId: 'MID-ORDERS-TEST',
      secretKey: 'ksk_test_orders_isolated_secret',
      paymentApiKey: 'test-orders-pay-key',
      mode: 'test',
      fetch: testFetch,
    });

    const liveClient = new Kashier({
      merchantId: 'MID-ORDERS-LIVE',
      secretKey: 'ksk_live_orders_isolated_secret',
      paymentApiKey: 'live-orders-pay-key',
      mode: 'live',
      fetch: liveFetch,
    });

    const [testRes, liveRes] = await Promise.all([
      testClient.orders.search({ search: 'ORD-TEST-1' }),
      liveClient.orders.search({ search: 'ORD-LIVE-1' }),
    ]);

    expect(testRes.data[0]?.merchantOrderId).toBe('ORD-TEST-1');
    expect(liveRes.data[0]?.merchantOrderId).toBe('ORD-LIVE-1');

    expect(testCalls).toHaveLength(1);
    expect(testCalls[0]?.url).toBe(
      'https://test-api.kashier.io/v3/payment/orders?search=ORD-TEST-1',
    );
    expect(testCalls[0]?.headers.get('authorization')).toBe('ksk_test_orders_isolated_secret');
    expect(testCalls[0]?.headers.has('api-key')).toBe(false);

    expect(liveCalls).toHaveLength(1);
    expect(liveCalls[0]?.url).toBe('https://api.kashier.io/v3/payment/orders?search=ORD-LIVE-1');
    expect(liveCalls[0]?.headers.get('authorization')).toBe('ksk_live_orders_isolated_secret');
    expect(liveCalls[0]?.headers.has('api-key')).toBe(false);
  });

  it('fails fast with KashierConfigError on invalid credentials, mode mismatches, or bad options without echoing secrets', () => {
    const testSecret = 'ksk_test_do_not_echo_this_secret';
    const liveSecret = 'ksk_live_do_not_echo_this_secret';

    const invalidCases: Array<{ config: Record<string, unknown>; forbidden?: string }> = [
      { config: { merchantId: '', secretKey: testSecret, paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: '   ', secretKey: testSecret, paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: 'MID', secretKey: '   ', paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: 'MID', secretKey: testSecret, paymentApiKey: '   ', mode: 'test' } },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          transferApiKey: '   ',
          mode: 'test',
        },
      },
      {
        config: { merchantId: 'MID', secretKey: testSecret, paymentApiKey: 'pk', mode: 'staging' },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: `  ${testSecret}  `,
          paymentApiKey: 'pk',
          mode: 'live',
        },
        forbidden: testSecret,
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: `  ${liveSecret}  `,
          paymentApiKey: 'pk',
          mode: 'test',
        },
        forbidden: liveSecret,
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: 0,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: -100,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: Number.NaN,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: Number.POSITIVE_INFINITY,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          maxRetries: -1,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          maxRetries: 1.5,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          fetch: 'not-a-fn',
        },
      },
    ];

    for (const { config, forbidden } of invalidCases) {
      let caught: unknown;
      try {
        // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
        new Kashier(config as any);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (forbidden && caught instanceof KashierConfigError) {
        expect(caught.message).not.toContain(forbidden);
        expect(JSON.stringify(caught.toJSON())).not.toContain(forbidden);
      }
    }
  });

  it('exports the exact contract.yaml public value surface with no default singleton', () => {
    const expectedExports = [
      'CARD_BRANDS',
      'CUSTOMER_COMMUNICATION_CHANNELS',
      'DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS',
      'FEE_INTERACTION_SOURCES',
      'KASHIER_CHECKOUT_ORIGIN',
      'Kashier',
      'KashierApiError',
      'KashierAuthError',
      'KashierConfigError',
      'KashierConflictError',
      'KashierError',
      'KashierNetworkError',
      'KashierNotFoundError',
      'KashierRateLimitError',
      'KashierServerError',
      'KashierSignatureError',
      'KashierTimeoutError',
      'KashierValidationError',
      'ORDER_MUTATION_OPERATIONS',
      'PAYMENT_LINK_SHARE_OPERATIONS',
      'PAYMENT_LINK_STATES',
      'PAYMENT_LINK_STATUSES',
      'PAYMENT_LINK_TYPES',
      'PAYMENT_LINK_VIRTUAL_CURRENCIES',
      'PAYMENT_WEBHOOK_EVENTS',
      'PAYOUT_WEBHOOK_STATUSES',
      'RECONCILED_ORDER_STATUSES',
      'RECONCILED_TRANSACTION_STATUSES',
      'RECONCILIATION_STATUSES',
      'RECURRING_INTERACTION_SOURCES',
      'REDIRECT_SIGNATURE_FIELDS',
      'SESSION_STATUSES',
      'TOKEN_CHARGE_ERROR_CODES',
      'TOKEN_CHARGE_OUTCOMES',
      'WEBHOOK_SUBSCRIBABLE_EVENTS',
      'create3dsResumeHash',
      'createOrderHash',
      'createTokenizationHash',
      'getMinimumInstallmentAmount',
      'getPayoutFinalityStatus',
      'getReconciliationStatus',
      'getTokenChargeOutcome',
      'hmacSha256Hex',
      'isKashierIframeMessage',
      'isMeezaNotAllowed',
      'isNotApplicableSentinel',
      'isPayoutFinal',
      'isSafeToRetry',
      'normalizeInstallmentBank',
      'normalizeSentinel',
      'parsePaymentWebhook',
      'parsePayoutWebhook',
      'parseRedirectParams',
      'parseWebhook',
      'verifyHmacSha256Hex',
      'verifyPaymentWebhook',
      'verifyPayoutWebhook',
      'verifyRedirectSignature',
      'verifyWebhook',
    ];
    expect(expectedExports).toHaveLength(59);
    expect(Object.keys(sdk).sort()).toEqual(expectedExports);
    expect('default' in sdk).toBe(false);
    expect('createCustomersResource' in sdk).toBe(false);
    expect('createPaymentLinksResource' in sdk).toBe(false);
    expect('createReferenceResource' in sdk).toBe(false);
    expect('createOrdersResource' in sdk).toBe(false);
    expect('createSessionsResource' in sdk).toBe(false);
    expect('createTokensResource' in sdk).toBe(false);
    expect('createCustomerTokenOps' in sdk).toBe(false);
    expect('createMerchantTokenOps' in sdk).toBe(false);
    expect('createPayWithTokenOp' in sdk).toBe(false);
    expect('createWebhooksResource' in sdk).toBe(false);
    expect('requireTrimmedString' in sdk).toBe(false);
    expect('requirePathSegment' in sdk).toBe(false);
    expect('requireHttpUrl' in sdk).toBe(false);
    expect('requireHttpsUrl' in sdk).toBe(false);
    expect('HttpClient' in sdk).toBe(false);
    expect('MerchantCredentials' in sdk).toBe(false);
  });
});
