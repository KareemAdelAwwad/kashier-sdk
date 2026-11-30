import { describe, expect, it } from 'vitest';
import {
  Kashier,
  KashierApiError,
  KashierConfigError,
  type SearchOrdersParams,
} from '../../src/index';

interface CapturedRequest {
  url: string;
  method: string;
  headers: Headers;
}

function createMockClient(
  handler: (req: CapturedRequest, attempt: number) => Response | Promise<Response>,
  opts?: {
    mode?: 'test' | 'live';
    maxRetries?: number;
    secretKey?: string;
    paymentApiKey?: string;
    transferApiKey?: string;
  },
) {
  const captured: CapturedRequest[] = [];
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const req: CapturedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
    };
    captured.push(req);
    return handler(req, captured.length);
  }) as typeof globalThis.fetch;

  const client = new Kashier({
    merchantId: 'MID-ORDERS-UNIT',
    secretKey: opts?.secretKey ?? 'ksk_test_orders_unit_secret_123',
    paymentApiKey: opts?.paymentApiKey ?? 'orders-unit-pay-key',
    ...(opts?.transferApiKey !== undefined ? { transferApiKey: opts.transferApiKey } : {}),
    mode: opts?.mode ?? 'test',
    maxRetries: opts?.maxRetries ?? 2,
    fetch: fetchMock,
  });

  return { client, captured };
}

describe('OrdersResource read & export unit tests', () => {
  describe('search()', () => {
    it('whitelists the 6 allowed query keys, strips unknown/undefined keys, serializes Date, and preserves raw HTTP 200 declines', async () => {
      const responsePayload = {
        status: 'SUCCESS',
        message: 'Orders fetched',
        data: [
          {
            merchantOrderId: 'ORD-200-DECLINE',
            orderId: 'NA',
            orderReference: 'NA',
            status: 'FAILED',
            reconcilation: 'OK',
            transactions: [
              {
                operation: 'pay',
                status: 'FAILURE',
                transactionId: 'TX-DECLINE-1',
                reconcilation: 'OK',
                merchantWebhookReconciliation: 'OK',
                settlementDate: 'NA',
              },
            ],
          },
        ],
        pagination: { total: 1, limit: 10, page: 1, pages: 1, lastPage: 1 },
      };

      const { client, captured } = createMockClient(
        () =>
          new Response(JSON.stringify(responsePayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );

      const start = new Date('2026-11-01T00:00:00.000Z');
      const end = new Date('2026-11-30T23:59:59.000Z');

      const paramsWithExtra = {
        search: '  ORD-200-DECLINE  ',
        status: 'FAILED',
        startDate: start,
        endDate: end,
        page: 1,
        limit: 10,
        unknownParam: 'must-not-leak',
      } as SearchOrdersParams;

      const result = await client.orders.search(paramsWithExtra, {
        headers: {
          Authorization: 'spoofed-auth-header',
          'X-Trace-Id': 'trace-search-1',
        },
      });

      expect(result).toEqual(responsePayload);
      expect(result.data[0]?.reconcilation).toBe('OK');
      expect(result.data[0]?.orderId).toBe('NA');
      expect(captured).toHaveLength(1);

      const url = new URL(captured[0]?.url ?? '');
      expect(url.origin).toBe('https://test-api.kashier.io');
      expect(url.pathname).toBe('/v3/payment/orders');
      expect(Array.from(url.searchParams.keys()).sort()).toEqual([
        'endDate',
        'limit',
        'page',
        'search',
        'startDate',
        'status',
      ]);
      expect(url.searchParams.get('search')).toBe('ORD-200-DECLINE');
      expect(url.searchParams.get('status')).toBe('FAILED');
      expect(url.searchParams.get('startDate')).toBe('2026-11-01T00:00:00.000Z');
      expect(url.searchParams.get('endDate')).toBe('2026-11-30T23:59:59.000Z');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('limit')).toBe('10');
      expect(url.searchParams.has('unknownParam')).toBe(false);

      // Authorization header is strictly protected against options.headers override
      expect(captured[0]?.headers.get('authorization')).toBe('ksk_test_orders_unit_secret_123');
      expect(captured[0]?.headers.get('x-trace-id')).toBe('trace-search-1');
    });

    it('returns empty data: [] matches without throwing', async () => {
      const { client } = createMockClient(
        () =>
          new Response(JSON.stringify({ status: 'SUCCESS', data: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );

      const res = await client.orders.search({ search: 'NONEXISTENT' });
      expect(res.data).toEqual([]);
    });

    it('rejects invalid search params pre-flight with KashierConfigError without invoking fetch', async () => {
      const { client, captured } = createMockClient(() => new Response('{}', { status: 200 }));

      const invalidCases: unknown[] = [
        null,
        undefined,
        'ORD-1',
        {},
        { search: '' },
        { search: '   ' },
        { search: 'a'.repeat(101) },
        { search: 'ORD', status: '   ' },
        { search: 'ORD', startDate: new Date('invalid') },
        { search: 'ORD', startDate: '2026-02-30' },
        { search: 'ORD', endDate: 'not-a-date' },
        {
          search: 'ORD',
          startDate: '2026-11-30T00:00:00Z',
          endDate: '2026-11-01T00:00:00Z',
        },
        { search: 'ORD', page: 0 },
        { search: 'ORD', page: 1.5 },
        { search: 'ORD', limit: -5 },
      ];

      for (const bad of invalidCases) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
        await expect(client.orders.search(bad as any)).rejects.toBeInstanceOf(KashierConfigError);
      }
      expect(captured).toHaveLength(0);
    });
  });

  describe('listTransactions()', () => {
    it('omits query string when params are omitted or all undefined', async () => {
      const { client, captured } = createMockClient(
        () =>
          new Response(JSON.stringify({ body: [], message: 'OK' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );

      const r1 = await client.orders.listTransactions();
      const r2 = await client.orders.listTransactions({
        currency: undefined,
        page: undefined,
        limit: undefined,
      });

      expect(r1.body).toEqual([]);
      expect(r2.body).toEqual([]);
      expect(captured[0]?.url).toBe('https://test-api.kashier.io/v2/aggregator/transactions');
      expect(captured[1]?.url).toBe('https://test-api.kashier.io/v2/aggregator/transactions');
    });

    it('whitelists all 12 OpenAPI params, stringifies numeric amounts, and strips unknown keys', async () => {
      const { client, captured } = createMockClient(
        () =>
          new Response(
            JSON.stringify({
              body: [{ transactionId: 'TX-1', amount: 150, currency: 'EGP' }],
              pagination: { total: 1, page: 2, limit: 25 },
              message: 'Success',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      );

      const listParamsWithExtra = {
        currency: 'EGP',
        sortBy: 'createdAt',
        sortType: -1 as const,
        limit: 25,
        page: 2,
        status: 'approved',
        search: 'ORD-1',
        amountFrom: 0,
        amountTo: 500.5,
        channel: 'online',
        type: 'payment',
        method: 'card',
        extra: 'drop-me',
      };
      const res = await client.orders.listTransactions(listParamsWithExtra);

      expect(res.body).toHaveLength(1);
      expect(res.pagination?.total).toBe(1);

      const url = new URL(captured[0]?.url ?? '');
      expect(url.pathname).toBe('/v2/aggregator/transactions');
      expect(Array.from(url.searchParams.keys()).sort()).toEqual([
        'amountFrom',
        'amountTo',
        'channel',
        'currency',
        'limit',
        'method',
        'page',
        'search',
        'sortBy',
        'sortType',
        'status',
        'type',
      ]);
      expect(url.searchParams.get('sortType')).toBe('-1');
      expect(url.searchParams.get('amountFrom')).toBe('0');
      expect(url.searchParams.get('amountTo')).toBe('500.5');
      expect(url.searchParams.has('extra')).toBe(false);

      await client.orders.listTransactions({
        amountFrom: '  10.50  ',
        amountTo: ' 250 ',
      });
      const strUrl = new URL(captured[1]?.url ?? '');
      expect(strUrl.searchParams.get('amountFrom')).toBe('10.50');
      expect(strUrl.searchParams.get('amountTo')).toBe('250');
    });

    it('rejects invalid listTransactions params pre-flight with KashierConfigError', async () => {
      const { client, captured } = createMockClient(() => new Response('{}', { status: 200 }));

      const invalidCases: unknown[] = [
        null,
        'invalid',
        { page: 0 },
        { limit: -1 },
        { sortType: 0 },
        { sortType: 2 },
        { amountFrom: -1 },
        { amountFrom: Number.NaN },
        { amountTo: Number.POSITIVE_INFINITY },
        { amountTo: '   ' },
        { amountFrom: '-50' },
        { amountFrom: 'abc' },
        { amountTo: 'NaN' },
        { amountFrom: 500, amountTo: 100 },
        { amountFrom: '500', amountTo: '100' },
        { currency: '  ' },
        { status: '' },
        { method: '   ' },
      ];

      for (const bad of invalidCases) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
        await expect(client.orders.listTransactions(bad as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }
      expect(captured).toHaveLength(0);
    });
  });

  describe('getTransaction()', () => {
    it('URL-encodes transactionId and unwraps outer { body, message } envelope', async () => {
      const { client, captured } = createMockClient(
        () =>
          new Response(
            JSON.stringify({
              message: 'Transaction fetched',
              body: {
                transactionId: 'TX/2026#1',
                status: 'SUCCESS',
                currency: 'EGP',
                order: { orderId: 'ORD-1', orderReference: 'REF-1' },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      );

      const details = await client.orders.getTransaction('  TX/2026#1  ');
      expect(details.transactionId).toBe('TX/2026#1');
      expect(details.order?.orderId).toBe('ORD-1');
      expect(captured[0]?.url).toBe(
        'https://test-api.kashier.io/v2/aggregator/transactions/TX%2F2026%231',
      );
    });

    it('rejects blank, non-string, and "." / ".." traversal IDs pre-flight', async () => {
      const { client, captured } = createMockClient(() => new Response('{}', { status: 200 }));

      for (const bad of ['', '   ', '.', '..', null, undefined, 123]) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid ID test
        await expect(client.orders.getTransaction(bad as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }
      expect(captured).toHaveLength(0);
    });

    it('throws KashierApiError(200) with scrubbed rawBody when response lacks plain-object body', async () => {
      const secret = 'ksk_test_leak_guard_secret_xyz';
      const payKey = 'non_ksk_pay_key_sentinel_999';
      const transferKey = 'non_ksk_transfer_key_sentinel_888';
      const { client } = createMockClient(
        () =>
          new Response(
            JSON.stringify({
              message: 'Unexpected shape',
              body: null,
              leakedSecret: secret,
              leakedPayKey: payKey,
              leakedTransferKey: transferKey,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        { secretKey: secret, paymentApiKey: payKey, transferApiKey: transferKey },
      );

      let caught: unknown;
      try {
        await client.orders.getTransaction('TX-MALFORMED');
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(KashierApiError);
      const apiErr = caught as KashierApiError;
      expect(apiErr.httpStatus).toBe(200);
      expect(apiErr.endpoint).toBe('GET /v2/aggregator/transactions/TX-MALFORMED');
      const rawJson = JSON.stringify(apiErr.rawBody);
      const errJson = JSON.stringify(apiErr.toJSON());
      for (const token of [secret, payKey, transferKey]) {
        expect(rawJson).not.toContain(token);
        expect(errJson).not.toContain(token);
      }
    });

    it('accepts same-day date-only startDate with timezone-naive endDate consistently across timezones', async () => {
      const { client, captured } = createMockClient(
        () =>
          new Response(JSON.stringify({ status: 'SUCCESS', data: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );

      await client.orders.search({
        search: 'ORD-TZ',
        startDate: '2026-11-01',
        endDate: '2026-11-01T00:00:00',
      });
      expect(captured).toHaveLength(1);
    });
  });

  describe('exportTransactions()', () => {
    it('omits query when empty, whitelists 3 keys, and parses JSON email ack', async () => {
      const { client, captured } = createMockClient(
        () =>
          new Response(
            JSON.stringify({
              messages: {
                en: 'Export queued and will be sent via email.',
                ar: 'تم جدولة التصدير',
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      );

      const r1 = await client.orders.exportTransactions();
      expect(r1.messages?.en).toBe('Export queued and will be sent via email.');
      expect(captured[0]?.url).toBe('https://test-api.kashier.io/v3/payment/export');

      const exportParamsWithExtra = {
        status: 'CAPTURED',
        startDate: new Date('2026-11-01T00:00:00.000Z'),
        endDate: '2026-11-15',
        format: 'csv',
      };
      const r2 = await client.orders.exportTransactions(exportParamsWithExtra);
      expect(r2.messages?.ar).toBe('تم جدولة التصدير');

      const url = new URL(captured[1]?.url ?? '');
      expect(url.pathname).toBe('/v3/payment/export');
      expect(Array.from(url.searchParams.keys()).sort()).toEqual([
        'endDate',
        'startDate',
        'status',
      ]);
      expect(url.searchParams.has('format')).toBe(false);
    });

    it('rejects invalid exportTransactions params pre-flight with KashierConfigError', async () => {
      const { client, captured } = createMockClient(() => new Response('{}', { status: 200 }));

      for (const bad of [
        null,
        { status: '   ' },
        { startDate: new Date('invalid') },
        { startDate: '2026-12-01', endDate: '2026-11-01' },
      ]) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
        await expect(client.orders.exportTransactions(bad as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }
      expect(captured).toHaveLength(0);
    });
  });

  describe('safe GET retry policy', () => {
    it('retries transient 503 on GET orders.search using config.maxRetries', async () => {
      const { client, captured } = createMockClient(
        (_req, attempt) => {
          if (attempt === 1) {
            return new Response(JSON.stringify({ message: 'Temporary outage' }), {
              status: 503,
              headers: { 'content-type': 'application/json', 'retry-after': '0' },
            });
          }
          return new Response(JSON.stringify({ status: 'SUCCESS', data: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
        { maxRetries: 2 },
      );

      const res = await client.orders.search({ search: 'ORD-RETRY' });
      expect(res.data).toEqual([]);
      expect(captured).toHaveLength(2);
    });
  });
});
