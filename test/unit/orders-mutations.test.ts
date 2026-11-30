import { describe, expect, it } from 'vitest';
import {
  Kashier,
  KashierConfigError,
  KashierNetworkError,
  KashierServerError,
  KashierTimeoutError,
  ORDER_MUTATION_OPERATIONS,
  type OrderOperationResult,
  type TelemetryErrorEvent,
  type TelemetryRequestEvent,
  type TelemetryResponseEvent,
} from '../../src/index';

interface CapturedMutationRequest {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function createMutationClient(
  handler: (
    req: CapturedMutationRequest,
    attempt: number,
    init?: RequestInit,
  ) => Response | Promise<Response>,
  opts?: {
    mode?: 'test' | 'live';
    maxRetries?: number;
    secretKey?: string;
    onRequest?: (e: TelemetryRequestEvent) => void;
    onResponse?: (e: TelemetryResponseEvent) => void;
    onError?: (e: TelemetryErrorEvent) => void;
  },
) {
  const captured: CapturedMutationRequest[] = [];
  const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const req: CapturedMutationRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    captured.push(req);
    return handler(req, captured.length, init);
  }) as typeof globalThis.fetch;

  const client = new Kashier({
    merchantId: 'MID-MUTATIONS-UNIT',
    secretKey: opts?.secretKey ?? 'ksk_test_mutations_unit_secret_123',
    paymentApiKey: 'mutations-unit-pay-key',
    mode: opts?.mode ?? 'test',
    maxRetries: opts?.maxRetries ?? 2,
    fetch: fetchMock,
    onRequest: opts?.onRequest,
    onResponse: opts?.onResponse,
    onError: opts?.onError,
  });

  return { client, captured };
}

describe('OrdersResource lifecycle mutations unit tests (AD-21 / OQ-5)', () => {
  it('exports frozen ORDER_MUTATION_OPERATIONS matching contract.yaml', () => {
    expect(Object.isFrozen(ORDER_MUTATION_OPERATIONS)).toBe(true);
    expect(ORDER_MUTATION_OPERATIONS).toEqual(['REFUND', 'VOID', 'CAPTURE', 'REVERSAL']);
  });

  describe('refund() and void() on PUT fep/v3/orders/{orderId}', () => {
    it.each([
      { method: 'refund' as const, apiOperation: 'REFUND' as const },
      { method: 'void' as const, apiOperation: 'VOID' as const },
    ])(
      '$method() routes to PUT fep/v3/orders/{encoded} for full and partial requests with secretKey auth and no Idempotency-Key',
      async ({ method, apiOperation }) => {
        const { client, captured } = createMutationClient(
          () =>
            new Response(
              JSON.stringify({
                status: 'SUCCESS',
                transactionId: 'TX-MUT-1',
                response: {
                  status: 'SUCCESS',
                  apiOperation,
                  orderId: 'ORD/2026#1',
                  amount: 50,
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
        );

        const fullResult = await client.orders[method]('  ORD/2026#1  ');
        expect(fullResult.status).toBe('SUCCESS');
        expect(fullResult.response?.apiOperation).toBe(apiOperation);

        const partialResult = await client.orders[method]('ORD/2026#1', {
          amount: 25.5,
          targetTransactionId: '  TX-ORIG-99  ',
          reason: '  Customer requested  ',
        });
        expect(partialResult.transactionId).toBe('TX-MUT-1');

        expect(captured).toHaveLength(2);
        expect(captured[0]?.method).toBe('PUT');
        expect(captured[0]?.url).toBe('https://test-fep.kashier.io/v3/orders/ORD%2F2026%231');
        expect(captured[0]?.headers.get('authorization')).toBe(
          'ksk_test_mutations_unit_secret_123',
        );
        expect(captured[0]?.headers.has('api-key')).toBe(false);
        expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
        expect(captured[0]?.body).toEqual({
          apiOperation,
          transaction: {},
        });

        expect(captured[1]?.method).toBe('PUT');
        expect(captured[1]?.url).toBe('https://test-fep.kashier.io/v3/orders/ORD%2F2026%231');
        expect(captured[1]?.body).toEqual({
          apiOperation,
          reason: 'Customer requested',
          transaction: {
            amount: 25.5,
            targetTransactionId: 'TX-ORIG-99',
          },
        });
      },
    );

    it.each(['SUCCESS', 'FAILURE', 'PENDING'] as const)(
      'returns HTTP 200 business outcome %s without throwing on refund() and void()',
      async (outcomeStatus) => {
        const wirePayload: OrderOperationResult = {
          status: outcomeStatus,
          response: {
            status: outcomeStatus,
            gatewayCode: outcomeStatus === 'FAILURE' ? 'INSUFFICIENT_BALANCE' : 'APPROVED',
          },
          messages: { en: `Outcome ${outcomeStatus}` },
        };
        const { client } = createMutationClient(
          () =>
            new Response(JSON.stringify(wirePayload), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
        );

        await expect(client.orders.refund('ORD-1')).resolves.toEqual(wirePayload);
        await expect(client.orders.void('ORD-1')).resolves.toEqual(wirePayload);
      },
    );

    it.each(['refund', 'void'] as const)(
      '%s() rejects invalid orderId and params pre-flight with KashierConfigError without calling fetch',
      async (method) => {
        const { client, captured } = createMutationClient(
          () => new Response('{}', { status: 200 }),
        );

        for (const badId of ['', '   ', '.', '..', null, undefined, 42]) {
          // biome-ignore lint/suspicious/noExplicitAny: intentional invalid ID test
          await expect(client.orders[method](badId as any)).rejects.toBeInstanceOf(
            KashierConfigError,
          );
        }

        const invalidParams: unknown[] = [
          null,
          'not-an-object',
          [],
          { amount: 0 },
          { amount: -10 },
          { amount: Number.NaN },
          { amount: Number.POSITIVE_INFINITY },
          { amount: '10' },
          { targetTransactionId: '' },
          { targetTransactionId: '   ' },
          { targetTransactionId: 123 },
          { reason: '' },
          { reason: '   ' },
          { reason: 123 },
        ];

        for (const badParams of invalidParams) {
          // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
          await expect(client.orders[method]('ORD-1', badParams as any)).rejects.toBeInstanceOf(
            KashierConfigError,
          );
        }

        expect(captured).toHaveLength(0);
      },
    );
  });

  describe('capture() on PUT fep/v3/orders/{orderId}', () => {
    it('routes full, partial, and autoVoid true/false captures to PUT fep/v3/orders/{encoded}', async () => {
      const { client, captured } = createMutationClient(
        () =>
          new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: { apiOperation: 'CAPTURE', status: 'SUCCESS' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        { mode: 'live', secretKey: 'ksk_live_capture_secret_123' },
      );

      await client.orders.capture('ORD/CAP#1');
      await client.orders.capture('ORD/CAP#1', { amount: 40, autoVoid: true });
      await client.orders.capture('ORD/CAP#1', { amount: 15, autoVoid: false });

      expect(captured).toHaveLength(3);
      expect(captured[0]?.method).toBe('PUT');
      expect(captured[0]?.url).toBe('https://fep.kashier.io/v3/orders/ORD%2FCAP%231');
      expect(captured[0]?.headers.get('authorization')).toBe('ksk_live_capture_secret_123');
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(captured[0]?.body).toEqual({
        apiOperation: 'CAPTURE',
        transaction: {},
      });

      expect(captured[1]?.body).toEqual({
        apiOperation: 'CAPTURE',
        transaction: { amount: 40 },
        autoVoid: true,
      });

      expect(captured[2]?.body).toEqual({
        apiOperation: 'CAPTURE',
        transaction: { amount: 15 },
        autoVoid: false,
      });
    });

    it.each(['SUCCESS', 'FAILURE', 'PENDING'] as const)(
      'returns HTTP 200 business outcome %s without throwing on capture()',
      async (outcomeStatus) => {
        const wirePayload: OrderOperationResult = {
          status: outcomeStatus,
          response: { apiOperation: 'CAPTURE', status: outcomeStatus },
        };
        const { client } = createMutationClient(
          () =>
            new Response(JSON.stringify(wirePayload), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
        );

        await expect(client.orders.capture('ORD-CAP')).resolves.toEqual(wirePayload);
      },
    );

    it('rejects invalid orderId, amount, and non-boolean autoVoid pre-flight without calling fetch', async () => {
      const { client, captured } = createMutationClient(() => new Response('{}', { status: 200 }));

      for (const badId of ['', '   ', '.', '..', null, undefined]) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid ID test
        await expect(client.orders.capture(badId as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }

      const invalidParams: unknown[] = [
        null,
        [],
        'bad',
        { amount: 0 },
        { amount: -5 },
        { amount: Number.NaN },
        { amount: Number.POSITIVE_INFINITY },
        { amount: '20' },
        { autoVoid: 'true' },
        { autoVoid: 1 },
        { autoVoid: null },
      ];

      for (const badParams of invalidParams) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
        await expect(client.orders.capture('ORD-1', badParams as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }

      expect(captured).toHaveLength(0);
    });
  });

  describe('reverse() on PUT api/v3/payment/reversal/{orderId}', () => {
    it('routes strictly to PUT api/v3/payment/reversal/{encoded} and injects apiOperation: REVERSAL', async () => {
      const { client, captured } = createMutationClient(
        () =>
          new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: { apiOperation: 'REVERSAL', status: 'SUCCESS' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        { mode: 'live', secretKey: 'ksk_live_reverse_secret_123' },
      );

      const r1 = await client.orders.reverse('  ORD/REV#1  ');
      const r2 = await client.orders.reverse('ORD/REV#1', { reason: '  POS terminal cancel  ' });

      expect(r1.status).toBe('SUCCESS');
      expect(r2.status).toBe('SUCCESS');

      expect(captured).toHaveLength(2);
      expect(captured[0]?.method).toBe('PUT');
      expect(captured[0]?.url).toBe('https://api.kashier.io/v3/payment/reversal/ORD%2FREV%231');
      expect(captured[0]?.headers.get('authorization')).toBe('ksk_live_reverse_secret_123');
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(captured[0]?.body).toEqual({
        apiOperation: 'REVERSAL',
      });

      expect(captured[1]?.body).toEqual({
        apiOperation: 'REVERSAL',
        reason: 'POS terminal cancel',
      });
    });

    it.each(['SUCCESS', 'FAILURE', 'PENDING'] as const)(
      'returns HTTP 200 business outcome %s without throwing on reverse()',
      async (outcomeStatus) => {
        const wirePayload: OrderOperationResult = {
          status: outcomeStatus,
          response: { apiOperation: 'REVERSAL', status: outcomeStatus },
        };
        const { client } = createMutationClient(
          () =>
            new Response(JSON.stringify(wirePayload), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
        );

        await expect(client.orders.reverse('ORD-REV')).resolves.toEqual(wirePayload);
      },
    );

    it('rejects invalid orderId and params pre-flight without calling fetch', async () => {
      const { client, captured } = createMutationClient(() => new Response('{}', { status: 200 }));

      for (const badId of ['', '   ', '.', '..', null, undefined]) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid ID test
        await expect(client.orders.reverse(badId as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }

      for (const badParams of [
        null,
        [],
        'bad',
        { reason: '' },
        { reason: '   ' },
        { reason: 99 },
      ]) {
        // biome-ignore lint/suspicious/noExplicitAny: intentional invalid params test
        await expect(client.orders.reverse('ORD-1', badParams as any)).rejects.toBeInstanceOf(
          KashierConfigError,
        );
      }

      expect(captured).toHaveLength(0);
    });
  });

  describe('0-retry fault injection, RequestOptions, and secret redaction (INV-4, INV-5)', () => {
    const mutationRunners = [
      {
        name: 'refund',
        run: (client: Kashier, options?: Parameters<Kashier['orders']['refund']>[2]) =>
          client.orders.refund('ORD-FAULT', { amount: 10 }, options),
      },
      {
        name: 'void',
        run: (client: Kashier, options?: Parameters<Kashier['orders']['void']>[2]) =>
          client.orders.void('ORD-FAULT', { amount: 10 }, options),
      },
      {
        name: 'capture',
        run: (client: Kashier, options?: Parameters<Kashier['orders']['capture']>[2]) =>
          client.orders.capture('ORD-FAULT', { amount: 10, autoVoid: true }, options),
      },
      {
        name: 'reverse',
        run: (client: Kashier, options?: Parameters<Kashier['orders']['reverse']>[2]) =>
          client.orders.reverse('ORD-FAULT', { reason: 'pos-undo' }, options),
      },
    ] as const;

    it.each(mutationRunners)(
      '$name executes strictly 1 HTTP attempt on 503->200 when maxRetries is omitted, and retries only with explicit options.maxRetries > 0',
      async ({ run }) => {
        const { client: defaultClient, captured: defaultCaptured } = createMutationClient(
          (_req, attempt) => {
            if (attempt === 1) {
              return new Response(JSON.stringify({ message: 'Transient 503' }), {
                status: 503,
                headers: { 'content-type': 'application/json', 'retry-after': '0' },
              });
            }
            return new Response(JSON.stringify({ status: 'SUCCESS' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          },
          { maxRetries: 2 },
        );

        await expect(run(defaultClient)).rejects.toBeInstanceOf(KashierServerError);
        expect(defaultCaptured).toHaveLength(1);

        const { client: retryClient, captured: retryCaptured } = createMutationClient(
          (_req, attempt) => {
            if (attempt === 1) {
              return new Response(JSON.stringify({ message: 'Transient 503' }), {
                status: 503,
                headers: { 'content-type': 'application/json', 'retry-after': '0' },
              });
            }
            return new Response(JSON.stringify({ status: 'SUCCESS' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          },
          { maxRetries: 2 },
        );

        const res = await run(retryClient, { maxRetries: 1 });
        expect(res.status).toBe('SUCCESS');
        expect(retryCaptured).toHaveLength(2);
      },
    );

    it.each(mutationRunners)(
      '$name executes strictly 1 HTTP attempt on network failure when maxRetries is omitted',
      async ({ run }) => {
        const { client, captured } = createMutationClient(
          () => {
            throw new TypeError('Simulated network drop');
          },
          { maxRetries: 3 },
        );

        await expect(run(client)).rejects.toBeInstanceOf(KashierNetworkError);
        expect(captured).toHaveLength(1);
      },
    );

    it('protects Authorization against options.headers spoofing, honors signal and timeoutMs, and redacts secrets in errors and telemetry', async () => {
      const secret = 'ksk_test_super_sensitive_mutation_key';
      const reqEvents: TelemetryRequestEvent[] = [];
      const resEvents: TelemetryResponseEvent[] = [];
      const errEvents: TelemetryErrorEvent[] = [];

      const { client, captured } = createMutationClient(
        (req) => {
          if (req.url.includes('ORD-ERR')) {
            return new Response(
              JSON.stringify({
                messages: { en: `Internal failure for ${secret}` },
                Authorization: secret,
              }),
              { status: 500, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(JSON.stringify({ status: 'SUCCESS' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
        {
          secretKey: secret,
          onRequest: (e) => reqEvents.push(e),
          onResponse: (e) => resEvents.push(e),
          onError: (e) => errEvents.push(e),
        },
      );

      await client.orders.refund(
        'ORD-OK',
        { amount: 10 },
        {
          headers: {
            Authorization: 'Bearer spoofed-token',
            'X-Correlation-Id': 'corr-mut-1',
          },
        },
      );

      expect(captured[0]?.headers.get('authorization')).toBe(secret);
      expect(captured[0]?.headers.get('x-correlation-id')).toBe('corr-mut-1');
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(JSON.stringify(reqEvents)).not.toContain(secret);
      expect(JSON.stringify(resEvents)).not.toContain(secret);

      let caught: unknown;
      try {
        await client.orders.reverse('ORD-ERR', { reason: 'fail-test' });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(KashierServerError);
      const serverErr = caught as KashierServerError;
      expect(serverErr.message).not.toContain(secret);
      expect(JSON.stringify(serverErr.toJSON())).not.toContain(secret);
      expect(errEvents).toHaveLength(1);
      expect(JSON.stringify(errEvents)).not.toContain(secret);

      // Caller AbortSignal cancellation
      const controller = new AbortController();
      controller.abort(new Error('caller cancelled'));
      await expect(
        client.orders.void('ORD-ABORT', undefined, { signal: controller.signal }),
      ).rejects.toBeInstanceOf(KashierTimeoutError);

      // Per-request timeoutMs enforcement
      const { client: slowClient } = createMutationClient(
        (_req, _attempt, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(init.signal?.reason ?? new Error('aborted'));
            });
          }),
      );

      await expect(
        slowClient.orders.capture('ORD-SLOW', { amount: 5 }, { timeoutMs: 25 }),
      ).rejects.toBeInstanceOf(KashierTimeoutError);
    });
  });
});
