import { describe, expect, it } from 'vitest';
import { Kashier, KashierApiError, KashierNotFoundError } from '../../src/index';
import { loadSandboxEnv } from './_env';

const { merchantId, secretKey, paymentApiKey, transferApiKey, hasSandboxCredentials } =
  loadSandboxEnv();

function assertNoCredentialLeak(value: unknown, secrets: readonly string[]): void {
  const serialized =
    value instanceof KashierApiError
      ? `${value.message}\n${value.stack ?? ''}\n${JSON.stringify(value.toJSON())}`
      : value instanceof Error
        ? `${value.name}: ${value.message}\n${value.stack ?? ''}`
        : JSON.stringify(value);

  for (const secret of secrets) {
    expect(serialized.includes(secret), 'Secret leaked in integration error payload').toBe(false);
  }
  expect(/ksk_(?:test|live)_/i.test(serialized), 'ksk_ key pattern leaked in error payload').toBe(
    false,
  );
}

describe.skipIf(!hasSandboxCredentials)(
  'Orders & Reconciliation opt-in sandbox integration suite (test-api & test-fep)',
  () => {
    const activeSecrets: string[] = [
      secretKey as string,
      paymentApiKey as string,
      ...(transferApiKey !== undefined ? [transferApiKey] : []),
    ];

    function createSandboxClient(): {
      client: Kashier;
      requestedUrls: string[];
    } {
      const requestedUrls: string[] = [];
      const guardedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (
          !url.startsWith('https://test-api.kashier.io/') &&
          !url.startsWith('https://test-fep.kashier.io/')
        ) {
          throw new Error(`Refusing non-sandbox request in integration test: ${url}`);
        }
        const headers = new Headers(init?.headers);
        expect(headers.has('idempotency-key')).toBe(false);
        const authHeader = headers.get('authorization') ?? '';
        expect(authHeader.startsWith('Bearer ')).toBe(false);
        requestedUrls.push(`${init?.method ?? 'GET'} ${url}`);
        return globalThis.fetch(input, init);
      }) as typeof globalThis.fetch;

      const client = new Kashier({
        merchantId: merchantId as string,
        secretKey: secretKey as string,
        paymentApiKey: paymentApiKey as string,
        transferApiKey,
        mode: 'test',
        fetch: guardedFetch,
      });

      return { client, requestedUrls };
    }

    it('verifies GET /v3/payment/orders empty-match and paginated envelopes on test-api.kashier.io (OQ-E03-1)', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const nonexistentSearch = 'SDK-NONEXISTENT-ORDER-000000000000';

      try {
        const emptyResponse = await client.orders.search({ search: nonexistentSearch });

        expect(emptyResponse.status).toBe('SUCCESS');
        expect(typeof emptyResponse.message).toBe('string');
        expect(Array.isArray(emptyResponse.data)).toBe(true);
        expect(emptyResponse.data).toEqual([]);
        expect(emptyResponse.pagination).toBeDefined();
        expect(emptyResponse.pagination?.total).toBe(0);
        expect(emptyResponse.pagination?.page).toBe(1);
        expect(typeof emptyResponse.pagination?.limit).toBe('number');
        expect(emptyResponse.pagination?.pages).toBe(0);

        const broadResponse = await client.orders.search({ search: '1', page: 1, limit: 2 });

        expect(broadResponse.status).toBe('SUCCESS');
        expect(Array.isArray(broadResponse.data)).toBe(true);
        expect(broadResponse.data.length).toBeLessThanOrEqual(2);
        expect(broadResponse.pagination).toBeDefined();
        expect(broadResponse.pagination?.page).toBe(1);
        expect(broadResponse.pagination?.limit).toBe(2);
        expect(typeof broadResponse.pagination?.total).toBe('number');
        expect(typeof broadResponse.pagination?.pages).toBe('number');

        const firstOrder = broadResponse.data[0];
        if (firstOrder !== undefined) {
          expect(typeof firstOrder.merchantOrderId).toBe('string');
          expect(typeof firstOrder.orderId).toBe('string');
          expect(typeof firstOrder.status).toBe('string');
          expect(Array.isArray(firstOrder.transactions)).toBe(true);

          const assessment = client.orders.getReconciliationStatus(firstOrder);
          expect(client.orders.isSafeToRetry(firstOrder)).toBe(assessment.safeToRetry);
        }

        expect([...new Set(requestedUrls)]).toEqual([
          `GET https://test-api.kashier.io/v3/payment/orders?search=${nonexistentSearch}`,
          'GET https://test-api.kashier.io/v3/payment/orders?search=1&page=1&limit=2',
        ]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('verifies GET /v2/aggregator/transactions list envelope, live getTransaction unwrap, and 404 normalization (OQ-E03-2)', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const nonexistentTxId = 'SDK-NONEXISTENT-TX-000000000';

      try {
        const noQueryList = await client.orders.listTransactions();

        expect(Array.isArray(noQueryList.body)).toBe(true);
        expect(noQueryList.pagination).toBeDefined();
        expect(typeof noQueryList.pagination?.total).toBe('number');
        expect(typeof noQueryList.pagination?.page).toBe('number');
        expect(typeof noQueryList.pagination?.limit).toBe('number');
        expect(typeof noQueryList.pagination?.pages).toBe('number');
        expect(typeof noQueryList.message).toBe('string');

        const pagedList = await client.orders.listTransactions({ page: 1, limit: 2 });

        expect(Array.isArray(pagedList.body)).toBe(true);
        expect(pagedList.body.length).toBeLessThanOrEqual(2);
        expect(pagedList.pagination?.page).toBe(1);
        expect(pagedList.pagination?.limit).toBe(2);

        const firstRecord = pagedList.body[0];
        let liveTxId: string | undefined;
        if (firstRecord !== undefined) {
          if (firstRecord.amount !== undefined) {
            expect(['number', 'string']).toContain(typeof firstRecord.amount);
          }
          liveTxId = firstRecord.transactionId ?? firstRecord.id ?? firstRecord._id;
        }

        if (liveTxId !== undefined) {
          const details = await client.orders.getTransaction(liveTxId);
          expect(details.transactionId).toBe(liveTxId);
          expect(typeof details.status).toBe('string');
          expect(typeof details.currency).toBe('string');
          expect('body' in details).toBe(false);
        }

        let notFoundErr: unknown;
        try {
          await client.orders.getTransaction(nonexistentTxId);
        } catch (err) {
          notFoundErr = err;
        }

        expect(notFoundErr).toBeInstanceOf(KashierApiError);
        expect(notFoundErr).toBeInstanceOf(KashierNotFoundError);
        expect((notFoundErr as KashierNotFoundError).httpStatus).toBe(404);
        assertNoCredentialLeak(notFoundErr, activeSecrets);

        expect([...new Set(requestedUrls)]).toEqual([
          'GET https://test-api.kashier.io/v2/aggregator/transactions',
          'GET https://test-api.kashier.io/v2/aggregator/transactions?limit=2&page=1',
          ...(liveTxId !== undefined
            ? [
                `GET https://test-api.kashier.io/v2/aggregator/transactions/${encodeURIComponent(liveTxId)}`,
              ]
            : []),
          `GET https://test-api.kashier.io/v2/aggregator/transactions/${nonexistentTxId}`,
        ]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('verifies GET /v3/payment/export async JSON acknowledgement or test-mode gating (OQ-E03-3)', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const filteredParams = {
        status: 'CAPTURED',
        startDate: '2026-11-01',
        endDate: '2026-11-30',
      } as const;

      for (const invoke of [
        () => client.orders.exportTransactions(),
        () => client.orders.exportTransactions(filteredParams),
      ]) {
        try {
          const exportAck = await invoke();

          expect(exportAck).toBeDefined();
          expect(typeof exportAck.messages?.en).toBe('string');
          expect((exportAck.messages?.en ?? '').length).toBeGreaterThan(0);
          expect(typeof exportAck.messages?.ar).toBe('string');
          expect((exportAck.messages?.ar ?? '').length).toBeGreaterThan(0);
        } catch (err) {
          assertNoCredentialLeak(err, activeSecrets);
          throw err;
        }
      }

      expect([...new Set(requestedUrls)]).toEqual([
        'GET https://test-api.kashier.io/v3/payment/export',
        'GET https://test-api.kashier.io/v3/payment/export?status=CAPTURED&startDate=2026-11-01&endDate=2026-11-30',
      ]);
    }, 30_000);

    it('verifies OQ-5 dual-host mutation routing and OQ-E03-4 reverse body acceptance with zero retries and zero secret leakage', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const nonexistentOrderId = 'PROBE-SDK-NONEXISTENT-ORDER-0000';

      const mutations = [
        {
          name: 'refund',
          expectedUrl: `PUT https://test-fep.kashier.io/v3/orders/${nonexistentOrderId}`,
          run: () =>
            client.orders.refund(nonexistentOrderId, {
              amount: 10,
              targetTransactionId: 'probe-tx-0000',
              reason: 'sdk-sandbox-probe',
            }),
        },
        {
          name: 'void',
          expectedUrl: `PUT https://test-fep.kashier.io/v3/orders/${nonexistentOrderId}`,
          run: () =>
            client.orders.void(nonexistentOrderId, {
              amount: 10,
              reason: 'sdk-sandbox-probe',
            }),
        },
        {
          name: 'capture',
          expectedUrl: `PUT https://test-fep.kashier.io/v3/orders/${nonexistentOrderId}`,
          run: () =>
            client.orders.capture(nonexistentOrderId, {
              amount: 10,
              autoVoid: true,
            }),
        },
        {
          name: 'reverse',
          expectedUrl: `PUT https://test-api.kashier.io/v3/payment/reversal/${nonexistentOrderId}`,
          run: () =>
            client.orders.reverse(nonexistentOrderId, {
              reason: 'sdk-sandbox-probe',
            }),
        },
      ];

      for (const mutation of mutations) {
        const beforeCount = requestedUrls.length;
        let thrown: unknown;
        try {
          await mutation.run();
        } catch (err) {
          thrown = err;
        }

        // Single-attempt order-lookup verification (503/network 0-retry enforcement is proven offline)
        expect(
          requestedUrls.length - beforeCount,
          `Expected exactly 1 HTTP attempt for ${mutation.name}`,
        ).toBe(1);
        expect(requestedUrls[beforeCount]).toBe(mutation.expectedUrl);

        // Must reach order lookup (404 Order not found), not 400 schema rejection
        expect(thrown, `Expected ${mutation.name} to throw KashierNotFoundError`).toBeInstanceOf(
          KashierNotFoundError,
        );
        const notFound = thrown as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        assertNoCredentialLeak(notFound, activeSecrets);
      }
    }, 30_000);
  },
);
