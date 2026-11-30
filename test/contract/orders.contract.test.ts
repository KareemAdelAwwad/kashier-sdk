import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getReconciliationStatus,
  isNotApplicableSentinel,
  isSafeToRetry,
  Kashier,
  KashierAuthError,
  KashierNotFoundError,
  KashierServerError,
  KashierValidationError,
  normalizeSentinel,
  type SearchOrdersResponse,
  type TransactionDetails,
  type TransactionListResponse,
} from '../../src/index';

interface Oq5FixtureCase {
  id: string;
  method: string;
  host: 'api' | 'fep';
  path: string;
  auth: string;
  requestBody: Record<string, unknown>;
  httpStatus: number;
  errorClass: string;
  errorMessage: string;
  responseHeaders: Record<string, string>;
  responseBody: unknown;
}

interface Oq5FixtureFile {
  id: string;
  cases: Oq5FixtureCase[];
}

describe('Orders & Transactions offline contract tests (R1–R3)', () => {
  it('preserves raw GET /v3/payment/orders envelope, single-i reconcilation, two-i merchantWebhookReconciliation, and NA sentinels', async () => {
    const captured: Array<{ url: string; method: string; headers: Headers }> = [];
    const wireResponse: SearchOrdersResponse = {
      status: 'SUCCESS',
      message: 'Orders retrieved successfully',
      data: [
        {
          merchantOrderId: 'ORD-DECLINE-001',
          orderId: 'NA',
          orderReference: 'NA',
          status: 'FAILED',
          transactions: [
            {
              operation: '3dsecure_verify',
              status: 'SUCCESS',
              transactionId: 'TX-3DS-001',
              reconcilation: 'NA',
              merchantWebhookReconciliation: 'NA',
              isSettled: false,
              settlementDate: 'NA',
              settlementWindowId: 'NA',
              settlementBatchId: 'NA',
            },
            {
              operation: 'pay',
              status: 'FAILURE',
              transactionId: 'TX-PAY-001',
              transactionResponseCode: '05',
              transactionResponseMessage: {
                en: 'Do not honor',
                ar: 'مرفوضة من البنك',
              },
              reconcilation: 'OK',
              merchantWebhookReconciliation: 'OK',
              isSettled: false,
              settlementDate: 'NA',
              settlementWindowId: 'NA',
              settlementBatchId: 'NA',
            },
          ],
        },
        {
          merchantOrderId: 'ORD-UNKNOWN-0537',
          orderId: 'KASH-ORD-0537',
          orderReference: 'REF-0537',
          status: 'UNKNOWN',
          reconcilation: 'NA',
          transactions: [
            {
              operation: 'pay',
              status: 'UNKNOWN',
              transactionId: 'TX-0537',
              reconcilation: 'NA',
            },
          ],
        },
      ],
      pagination: { total: 2, limit: 10, page: 1, pages: 1, lastPage: 1 },
    };

    const client = new Kashier({
      merchantId: 'MID-CONTRACT-1',
      secretKey: 'ksk_test_contract_orders_secret',
      paymentApiKey: 'contract-orders-pay-key',
      mode: 'test',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        captured.push({
          url,
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
        });
        return new Response(JSON.stringify(wireResponse), {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }) as typeof globalThis.fetch,
    });

    const result = await client.orders.search({ search: 'ORD-' });

    expect(captured).toHaveLength(1);
    expect(captured[0]?.method).toBe('GET');
    expect(captured[0]?.url).toBe('https://test-api.kashier.io/v3/payment/orders?search=ORD-');
    expect(captured[0]?.headers.get('authorization')).toBe('ksk_test_contract_orders_secret');
    expect(captured[0]?.headers.has('idempotency-key')).toBe(false);

    // Raw wire fidelity without double-nesting
    expect(result).toEqual(wireResponse);
    const [declinedOrder, unknownOrder] = result.data;
    expect(declinedOrder).toBeDefined();
    expect(unknownOrder).toBeDefined();
    if (!declinedOrder || !unknownOrder) {
      throw new Error('Expected two orders in response.');
    }

    expect(isNotApplicableSentinel(declinedOrder.orderId)).toBe(true);
    expect(normalizeSentinel(declinedOrder.orderId)).toBeUndefined();
    expect(declinedOrder.transactions[1]?.reconcilation).toBe('OK');
    expect(declinedOrder.transactions[1]?.merchantWebhookReconciliation).toBe('OK');

    // Companion reconciliation helpers classify HTTP 200 decline vs sandbox 05/37 UNKNOWN
    const declineAssessment = getReconciliationStatus(declinedOrder);
    expect(declineAssessment).toMatchObject({
      outcome: 'confirmed_failed',
      safeToRetry: true,
      isPaid: false,
      isTerminal: true,
      isReconciled: true,
      status: 'FAILED',
      reconcilation: 'OK',
    });
    expect(isSafeToRetry(declinedOrder)).toBe(true);

    const unknownAssessment = client.orders.getReconciliationStatus(unknownOrder);
    expect(unknownAssessment).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status: 'UNKNOWN',
      reconcilation: 'NA',
    });
    expect(client.orders.isSafeToRetry(unknownOrder)).toBe(false);
  });

  it('preserves raw GET /v2/aggregator/transactions envelope and unwraps GET /v2/aggregator/transactions/{id} on live host', async () => {
    const urls: string[] = [];
    const listEnvelope: TransactionListResponse = {
      body: [
        {
          _id: 'tx_mongo_1',
          transactionId: 'TX-LIVE-900',
          merchantOrderId: 'ORD-LIVE-900',
          amount: 250,
          currency: 'EGP',
          status: 'SUCCESS',
          method: 'card',
          channel: 'online',
          settlementDate: 'NA',
          sourceOfFunds: {
            cardInfo: { maskedCard: '512345******0008', cardBrand: 'MASTERCARD' },
          },
        },
      ],
      pagination: { total: 1, limit: 20, page: 1, pages: 1, lastPage: 1 },
      message: 'Transactions listed',
    };

    const detailBody: TransactionDetails = {
      transactionId: 'TX-LIVE-900',
      method: 'card',
      currency: 'EGP',
      paymentChannel: 'online',
      status: 'SUCCESS',
      paymentStatus: 'CAPTURED',
      merchantOrderId: 'ORD-LIVE-900',
      isReversed: false,
      isVoided: false,
      order: { orderId: 'KASH-900', orderReference: 'REF-900', feeTrxAmount: 5, feeVatAmount: 0.7 },
      sourceOfFunds: {
        maskedCard: '512345******0008',
        cardBrand: 'MASTERCARD',
        save: false,
      },
    };

    const client = new Kashier({
      merchantId: 'MID-LIVE-CONTRACT',
      secretKey: 'ksk_live_contract_orders_secret',
      paymentApiKey: 'live-orders-pay-key',
      mode: 'live',
      fetch: (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        urls.push(url);
        if (url.endsWith('/TX-LIVE-900')) {
          return new Response(JSON.stringify({ message: 'Found', body: detailBody }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(listEnvelope), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof globalThis.fetch,
    });

    const list = await client.orders.listTransactions({
      currency: 'EGP',
      sortType: 1,
      status: 'approved',
      page: 1,
      limit: 20,
    });
    expect(list).toEqual(listEnvelope);
    expect(list.body[0]?.settlementDate).toBe('NA');

    const detail = await client.orders.getTransaction('TX-LIVE-900');
    expect(detail).toEqual(detailBody);

    expect(urls).toEqual([
      'https://api.kashier.io/v2/aggregator/transactions?currency=EGP&sortType=1&limit=20&page=1&status=approved',
      'https://api.kashier.io/v2/aggregator/transactions/TX-LIVE-900',
    ]);
  });

  it('normalizes 401 and 404 errors on order/transaction reads without leaking secretKey', async () => {
    const secret = 'ksk_test_never_leak_in_order_errors';
    const client = new Kashier({
      merchantId: 'MID-ERR-CONTRACT',
      secretKey: secret,
      paymentApiKey: 'err-pay-key',
      mode: 'test',
      maxRetries: 0,
      fetch: (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/v3/payment/export')) {
          return new Response(JSON.stringify({ message: `Unauthorized for ${secret}` }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ message: 'Transaction not found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof globalThis.fetch,
    });

    await expect(client.orders.getTransaction('TX-404')).rejects.toBeInstanceOf(
      KashierNotFoundError,
    );

    let authErr: unknown;
    try {
      await client.orders.exportTransactions({ status: 'CAPTURED' });
    } catch (err) {
      authErr = err;
    }

    expect(authErr).toBeInstanceOf(KashierAuthError);
    const errObj = authErr as KashierAuthError;
    expect(errObj.message).not.toContain(secret);
    expect(JSON.stringify(errObj.toJSON())).not.toContain(secret);
  });
});

describe('Orders OQ-5 lifecycle mutation contract replay (AD-21 / OKR-3)', () => {
  const fixturePath = resolve('test/contract/fixtures/oq-5-order-mutations.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as Oq5FixtureFile;

  function findCase(id: string): Oq5FixtureCase {
    const found = fixture.cases.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Missing OQ-5 fixture case: ${id}`);
    }
    return found;
  }

  it('replays oq5-fep-refund, oq5-fep-void, oq5-fep-capture-autovoid, and oq5-api-reversal verbatim against recorded sandbox responses', async () => {
    const orderId = 'PROBE-SDK-NONEXISTENT-ORDER-0000';
    const secret = 'ksk_test_oq5_contract_secret';

    const replayCases = [
      {
        fixtureCase: findCase('oq5-fep-refund'),
        expectedBody: findCase('oq5-fep-refund').requestBody,
        invoke: (client: Kashier) =>
          client.orders.refund(orderId, {
            amount: 10,
            targetTransactionId: 'probe-tx-0000',
            reason: 'sdk-sandbox-probe',
          }),
      },
      {
        fixtureCase: findCase('oq5-fep-void'),
        expectedBody: findCase('oq5-fep-void').requestBody,
        invoke: (client: Kashier) =>
          client.orders.void(orderId, {
            amount: 10,
            reason: 'sdk-sandbox-probe',
          }),
      },
      {
        fixtureCase: findCase('oq5-fep-capture-autovoid'),
        expectedBody: findCase('oq5-fep-capture-autovoid').requestBody,
        invoke: (client: Kashier) =>
          client.orders.capture(orderId, {
            amount: 10,
            autoVoid: true,
          }),
      },
      {
        fixtureCase: findCase('oq5-api-reversal'),
        expectedBody: {
          apiOperation: 'REVERSAL',
          reason: 'sdk-sandbox-probe',
        },
        invoke: (client: Kashier) =>
          client.orders.reverse(orderId, {
            reason: 'sdk-sandbox-probe',
          }),
      },
    ];

    for (const { fixtureCase, expectedBody, invoke } of replayCases) {
      const captured: Array<{ url: string; method: string; headers: Headers; body: unknown }> = [];
      const expectedOrigin =
        fixtureCase.host === 'fep' ? 'https://test-fep.kashier.io' : 'https://test-api.kashier.io';

      const client = new Kashier({
        merchantId: 'MID-OQ5-CONTRACT',
        secretKey: secret,
        paymentApiKey: 'oq5-pay-key',
        mode: 'test',
        maxRetries: 2,
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          captured.push({
            url,
            method: init?.method ?? 'GET',
            headers: new Headers(init?.headers),
            body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
          });
          return new Response(JSON.stringify(fixtureCase.responseBody), {
            status: fixtureCase.httpStatus,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          });
        }) as typeof globalThis.fetch,
      });

      let caught: unknown;
      try {
        await invoke(client);
      } catch (err) {
        caught = err;
      }

      expect(captured).toHaveLength(1);
      expect(captured[0]?.method).toBe(fixtureCase.method);
      expect(captured[0]?.url).toBe(`${expectedOrigin}${fixtureCase.path}`);
      expect(captured[0]?.headers.get('authorization')).toBe(secret);
      expect(captured[0]?.headers.has('api-key')).toBe(false);
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(captured[0]?.body).toEqual(expectedBody);

      expect(caught).toBeInstanceOf(KashierNotFoundError);
      const errObj = caught as KashierNotFoundError;
      expect(errObj.httpStatus).toBe(fixtureCase.httpStatus);
      expect(errObj.message).toBe(fixtureCase.errorMessage);
      expect(JSON.stringify(errObj.toJSON())).not.toContain(secret);
    }
  });

  it('normalizes 400, 401, 404, and 500 error envelopes on mutations with zero secret leakage', async () => {
    const secret = 'ksk_test_oq5_error_normalization_secret';
    const oq5BadRequest = findCase('oq5-fep-reversal');
    const oq5NotFound = findCase('oq5-fep-refund');

    const errorCases = [
      {
        status: oq5BadRequest.httpStatus,
        body: oq5BadRequest.responseBody,
        expectedClass: KashierValidationError,
        expectedMessage: oq5BadRequest.errorMessage,
        invoke: (client: Kashier) => client.orders.refund('ORD-400', { amount: 10 }),
      },
      {
        status: 401,
        body: {
          status: 'FAILURE',
          messages: { en: `Unauthorized key ${secret}` },
          error: { cause: 'UNAUTHORIZED' },
        },
        expectedClass: KashierAuthError,
        expectedMessage: 'Unauthorized key [REDACTED]',
        invoke: (client: Kashier) => client.orders.void('ORD-401'),
      },
      {
        status: oq5NotFound.httpStatus,
        body: oq5NotFound.responseBody,
        expectedClass: KashierNotFoundError,
        expectedMessage: oq5NotFound.errorMessage,
        invoke: (client: Kashier) => client.orders.capture('ORD-404', { amount: 10 }),
      },
      {
        status: 500,
        body: {
          status: 'FAILURE',
          messages: { en: `Upstream processor crash ${secret}` },
          Authorization: secret,
        },
        expectedClass: KashierServerError,
        expectedMessage: 'Upstream processor crash [REDACTED]',
        invoke: (client: Kashier) => client.orders.reverse('ORD-500', { reason: 'pos-undo' }),
      },
    ];

    for (const { status, body, expectedClass, expectedMessage, invoke } of errorCases) {
      let attempts = 0;
      const client = new Kashier({
        merchantId: 'MID-OQ5-ERR',
        secretKey: secret,
        paymentApiKey: 'oq5-err-pay-key',
        mode: 'test',
        maxRetries: 2,
        fetch: (async () => {
          attempts += 1;
          return new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          });
        }) as unknown as typeof globalThis.fetch,
      });

      let caught: unknown;
      try {
        await invoke(client);
      } catch (err) {
        caught = err;
      }

      expect(attempts).toBe(1);
      expect(caught).toBeInstanceOf(expectedClass);
      const errObj = caught as InstanceType<typeof expectedClass>;
      expect(errObj.httpStatus).toBe(status);
      expect(errObj.message).toBe(expectedMessage);
      expect(errObj.message).not.toContain(secret);
      expect(JSON.stringify(errObj.toJSON())).not.toContain(secret);
    }
  });
});

interface OqE03FixtureCase {
  id: string;
  method: string;
  host: 'api' | 'fep';
  path: string;
  auth: string;
  requestQuery?: Record<string, string | number>;
  requestBody?: Record<string, unknown>;
  httpStatus: number;
  outcome: string;
  errorClass?: string;
  errorMessage?: string;
  responseHeaders: Record<string, string>;
  responseBody: unknown;
}

interface OqE03FixtureFile {
  id: string;
  mode: string;
  status: string;
  cases: OqE03FixtureCase[];
}

describe('Orders OQ-E03-1..OQ-E03-4 live wire fixture replay (AD-5 / OKR-3)', () => {
  const fixturePath = resolve('test/contract/fixtures/oq-e03-orders-wire-contracts.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as OqE03FixtureFile;

  function findCase(id: string): OqE03FixtureCase {
    const found = fixture.cases.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Missing OQ-E03 fixture case: ${id}`);
    }
    return found;
  }

  it('replays OQ-E03-1 search empty-match and paginated live wire fixtures with raw fidelity', async () => {
    const emptyCase = findCase('oq-e03-1-search-empty');
    const pagedCase = findCase('oq-e03-1-search-paginated');
    const urls: string[] = [];

    const client = new Kashier({
      merchantId: 'MID-OQ-E03-CONTRACT',
      secretKey: 'ksk_test_oq_e03_search_secret',
      paymentApiKey: 'oq-e03-pay-key',
      mode: 'test',
      fetch: (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        urls.push(url);
        const target = url.includes('SDK-NONEXISTENT-ORDER') ? emptyCase : pagedCase;
        return new Response(JSON.stringify(target.responseBody), {
          status: target.httpStatus,
          headers: target.responseHeaders,
        });
      }) as typeof globalThis.fetch,
    });

    const emptyResult = await client.orders.search({
      search: 'SDK-NONEXISTENT-ORDER-000000000000',
    });
    expect(emptyResult).toEqual(emptyCase.responseBody);
    expect(emptyResult.data).toEqual([]);
    expect(emptyResult.pagination).toEqual({ total: 0, page: 1, limit: 20, pages: 0 });

    const pagedResult = await client.orders.search({ search: '1', page: 1, limit: 2 });
    expect(pagedResult).toEqual(pagedCase.responseBody);
    const liveOrder = pagedResult.data[0];
    expect(liveOrder).toBeDefined();
    if (!liveOrder) {
      throw new Error('Expected live order in paginated OQ-E03-1 fixture');
    }
    expect(liveOrder.status).toBe('CAPTURED');
    expect(liveOrder.transactions[0]?.reconcilation).toBe('NA');
    expect(liveOrder.transactions[0]?.merchantWebhookReconciliation).toBe('NA');
    expect(getReconciliationStatus(liveOrder)).toMatchObject({
      outcome: 'confirmed_paid',
      safeToRetry: false,
      isPaid: true,
      isTerminal: true,
      isReconciled: false,
      reconcilation: 'Pending',
    });
    expect(isSafeToRetry(liveOrder)).toBe(false);

    expect(urls).toEqual([
      'https://test-api.kashier.io/v3/payment/orders?search=SDK-NONEXISTENT-ORDER-000000000000',
      'https://test-api.kashier.io/v3/payment/orders?search=1&page=1&limit=2',
    ]);
  });

  it('replays OQ-E03-2 listTransactions, getTransaction unwrap, and 404 normalization with zero secret leakage', async () => {
    const noQueryCase = findCase('oq-e03-2-list-transactions-no-query');
    const pagedCase = findCase('oq-e03-2-list-transactions-paginated');
    const liveDetailCase = findCase('oq-e03-2-get-transaction-live');
    const notFoundCase = findCase('oq-e03-2-get-transaction-not-found');
    const secret = 'ksk_test_oq_e03_tx_secret';

    const client = new Kashier({
      merchantId: 'MID-OQ-E03-CONTRACT',
      secretKey: secret,
      paymentApiKey: 'oq-e03-pay-key',
      mode: 'test',
      maxRetries: 0,
      fetch: (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith('/TX-43614842133')) {
          return new Response(JSON.stringify(liveDetailCase.responseBody), {
            status: liveDetailCase.httpStatus,
            headers: liveDetailCase.responseHeaders,
          });
        }
        if (url.endsWith('/SDK-NONEXISTENT-TX-000000000')) {
          return new Response(JSON.stringify(notFoundCase.responseBody), {
            status: notFoundCase.httpStatus,
            headers: notFoundCase.responseHeaders,
          });
        }
        const target = url.includes('limit=2') ? pagedCase : noQueryCase;
        return new Response(JSON.stringify(target.responseBody), {
          status: target.httpStatus,
          headers: target.responseHeaders,
        });
      }) as typeof globalThis.fetch,
    });

    const noQuery = await client.orders.listTransactions();
    expect(noQuery).toEqual(noQueryCase.responseBody);
    expect(noQuery.pagination).toEqual({ total: 33, page: 1, limit: 25, pages: 2, lastPage: 2 });
    expect(typeof noQuery.body[0]?.amount).toBe('number');
    expect(typeof noQuery.body[0]?.totalAuthorizedAmount).toBe('string');

    const paged = await client.orders.listTransactions({ page: 1, limit: 2 });
    expect(paged).toEqual(pagedCase.responseBody);
    expect(paged.pagination?.limit).toBe(2);

    const detail = await client.orders.getTransaction('TX-43614842133');
    expect(detail).toEqual((liveDetailCase.responseBody as { body: unknown }).body);
    expect(detail.transactionId).toBe('TX-43614842133');

    let caught: unknown;
    try {
      await client.orders.getTransaction('SDK-NONEXISTENT-TX-000000000');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(KashierNotFoundError);
    const errObj = caught as KashierNotFoundError;
    expect(errObj.httpStatus).toBe(404);
    expect(errObj.message).toBe(notFoundCase.errorMessage);
    expect(JSON.stringify(errObj.toJSON())).not.toContain(secret);
  });

  it('replays OQ-E03-3 exportTransactions JSON async ack and OQ-E03-4 reverse body acceptance', async () => {
    const exportNoQueryCase = findCase('oq-e03-3-export-no-query');
    const exportFilteredCase = findCase('oq-e03-3-export-filtered');
    const reverseCase = findCase('oq-e03-4-reverse-with-api-operation');
    const secret = 'ksk_test_oq_e03_export_reverse_secret';
    const captured: Array<{ method: string; url: string; body: unknown }> = [];

    const client = new Kashier({
      merchantId: 'MID-OQ-E03-CONTRACT',
      secretKey: secret,
      paymentApiKey: 'oq-e03-pay-key',
      mode: 'test',
      maxRetries: 2,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        captured.push({
          method: init?.method ?? 'GET',
          url,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        if (url.includes('/v3/payment/export')) {
          const target = url.includes('status=CAPTURED') ? exportFilteredCase : exportNoQueryCase;
          return new Response(JSON.stringify(target.responseBody), {
            status: target.httpStatus,
            headers: target.responseHeaders,
          });
        }
        return new Response(JSON.stringify(reverseCase.responseBody), {
          status: reverseCase.httpStatus,
          headers: reverseCase.responseHeaders,
        });
      }) as typeof globalThis.fetch,
    });

    const exportAck = await client.orders.exportTransactions();
    expect(exportAck).toEqual(exportNoQueryCase.responseBody);
    expect(typeof exportAck.messages?.en).toBe('string');
    expect(typeof exportAck.messages?.ar).toBe('string');

    const exportFilteredAck = await client.orders.exportTransactions({
      status: 'CAPTURED',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(exportFilteredAck).toEqual(exportFilteredCase.responseBody);
    expect(typeof exportFilteredAck.messages?.en).toBe('string');
    expect(typeof exportFilteredAck.messages?.ar).toBe('string');

    let caught: unknown;
    try {
      await client.orders.reverse('PROBE-SDK-NONEXISTENT-ORDER-0000', {
        reason: 'sdk-sandbox-probe',
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(KashierNotFoundError);
    const errObj = caught as KashierNotFoundError;
    expect(errObj.httpStatus).toBe(404);
    expect(errObj.message).toBe(reverseCase.errorMessage);
    expect(JSON.stringify(errObj.toJSON())).not.toContain(secret);

    expect(captured).toEqual([
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/export',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/export?status=CAPTURED&startDate=2026-11-01&endDate=2026-11-30',
        body: undefined,
      },
      {
        method: 'PUT',
        url: 'https://test-api.kashier.io/v3/payment/reversal/PROBE-SDK-NONEXISTENT-ORDER-0000',
        body: reverseCase.requestBody,
      },
    ]);
  });
});
