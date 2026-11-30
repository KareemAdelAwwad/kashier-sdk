import { describe, expect, it } from 'vitest';
import {
  getReconciliationStatus,
  isNotApplicableSentinel,
  isSafeToRetry,
  Kashier,
  KashierAuthError,
  KashierNotFoundError,
  normalizeSentinel,
  type SearchOrdersResponse,
  type TransactionDetails,
  type TransactionListResponse,
} from '../../src/index';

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
