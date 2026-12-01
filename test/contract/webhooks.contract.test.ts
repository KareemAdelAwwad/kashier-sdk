import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  Kashier,
  KashierApiError,
  KashierAuthError,
  KashierConflictError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  type KashierTimeoutError,
  KashierValidationError,
  type ResendWebhookRecordResponse,
  type TelemetryErrorEvent,
  type TelemetryRequestEvent,
  type TelemetryResponseEvent,
  type TestWebhookResponse,
  type Webhook,
  type WebhookChannelEventSubscription,
  type WebhookDeliveryRecordsResponse,
  type WebhookEventCatalogEntry,
} from '../../src/index';

interface CapturedRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly body: unknown;
}

function captureFetch(
  handler: (req: CapturedRequest, callIndex: number) => Response | Promise<Response>,
): {
  readonly calls: CapturedRequest[];
  readonly fetch: typeof globalThis.fetch;
} {
  const calls: CapturedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const req: CapturedRequest = {
      method: init?.method ?? 'GET',
      url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    return handler(req, calls.length - 1);
  }) as typeof globalThis.fetch;
  return { calls, fetch: fetchImpl };
}

describe('Webhooks /v2/webhooks management offline contract tests (R3)', () => {
  it('lists webhooks and event catalog as raw arrays on api host with raw secretKey and rejects malformed non-array 200 with scrubbed rawBody', async () => {
    const secretKey = 'ksk_test_webhooks_list_secret_111';
    const paymentApiKey = 'pay_webhooks_list_222';
    const transferApiKey = 'transfer_webhooks_list_333';

    const webhookList: Webhook[] = [
      {
        _id: 'wh_001',
        merchantId: 'MID-TEST-REDACTED',
        name: 'Primary Payment Hook',
        url: 'https://merchant.example.com/webhooks/kashier',
        headers: { 'X-Hook-Version': '2' },
        events: ['pay', 'refund', 'TRANSFERRED'],
        mode: 'test',
        isActive: true,
        createdAt: '2026-11-29T10:00:00.000Z',
        updatedAt: '2026-11-29T10:00:00.000Z',
      },
    ];

    const eventCatalog: WebhookEventCatalogEntry[] = [
      { value: 'pay', label: 'Payment', resource: 'transaction' },
      { value: 'refund', label: 'Refund', resource: 'transaction' },
      { value: 'TRANSFERRED', label: 'Transferred', resource: 'transfer' },
      { value: 'FUTURE_EVENT', label: 'Future', resource: 'settlement' },
    ];

    let malformedMode = false;
    const { calls, fetch } = captureFetch((req) => {
      if (malformedMode) {
        return new Response(
          JSON.stringify({
            data: [],
            detail: `echo ${paymentApiKey} ${transferApiKey}`,
            secretKey,
            paymentApiKey,
            transferApiKey,
            Authorization: secretKey,
            'x-kashier-signature': 'deadbeef',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (req.url.endsWith('/v2/webhooks/events')) {
        return new Response(JSON.stringify(eventCatalog), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(webhookList), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const client = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
      fetch,
    });

    const listed = await client.webhooks.list();
    const events = await client.webhooks.listEvents();

    expect(listed).toEqual(webhookList);
    expect(events).toEqual(eventCatalog);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe('https://test-api.kashier.io/v2/webhooks');
    expect(calls[0]?.headers.get('authorization')).toBe(secretKey);
    expect(calls[0]?.headers.has('api-key')).toBe(false);
    expect(calls[1]?.method).toBe('GET');
    expect(calls[1]?.url).toBe('https://test-api.kashier.io/v2/webhooks/events');
    expect(calls[1]?.headers.get('authorization')).toBe(secretKey);

    // Malformed non-array 200 on list and listEvents throws KashierApiError(httpStatus: 200) with scrubbed rawBody
    malformedMode = true;
    for (const [fn, expectedEndpoint] of [
      [() => client.webhooks.list(), 'GET /v2/webhooks'],
      [() => client.webhooks.listEvents(), 'GET /v2/webhooks/events'],
    ] as const) {
      let caught: unknown;
      try {
        await fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierApiError);
      if (caught instanceof KashierApiError) {
        expect(caught.httpStatus).toBe(200);
        expect(caught.endpoint).toBe(expectedEndpoint);
        const serialized = JSON.stringify(caught.toJSON());
        for (const secret of [secretKey, paymentApiKey, transferApiKey, 'deadbeef']) {
          expect(serialized).not.toContain(secret);
        }
        expect(caught.rawBody).toEqual({
          data: [],
          detail: 'echo [REDACTED] [REDACTED]',
          secretKey: '[REDACTED]',
          paymentApiKey: '[REDACTED]',
          transferApiKey: '[REDACTED]',
          Authorization: '[REDACTED]',
          'x-kashier-signature': '[REDACTED]',
        });
      }
    }

    // Malformed { body: null } and { body: {} } on list / listEvents also throw KashierApiError(200)
    for (const badWrapped of [
      { body: null, message: 'OK' },
      { body: { id: 'wh_1' }, message: 'OK' },
    ]) {
      const wrappedClient = new Kashier({
        merchantId: 'MID-TEST-REDACTED',
        secretKey,
        paymentApiKey,
        transferApiKey,
        mode: 'test',
        fetch: (async () =>
          new Response(JSON.stringify(badWrapped), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof globalThis.fetch,
      });
      await expect(wrappedClient.webhooks.list()).rejects.toMatchObject({
        name: 'KashierApiError',
        httpStatus: 200,
      });
      await expect(wrappedClient.webhooks.listEvents()).rejects.toMatchObject({
        name: 'KashierApiError',
        httpStatus: 200,
      });
    }
  });

  it('creates, updates, and deletes webhooks with default client.mode, stripped undefined headers, partial update bodies, and encoded webhookId', async () => {
    const createdWebhook: Webhook = {
      _id: 'wh_created_1',
      name: 'Checkout Hook',
      url: 'https://merchant.example.com/hooks/pay',
      headers: { 'X-A': '1' },
      events: ['pay', 'refund', 'custom_future_event'],
      mode: 'live',
      isActive: true,
    };

    const { calls, fetch } = captureFetch((req) => {
      if (req.method === 'DELETE') {
        return new Response(JSON.stringify({ deleted: true, id: 'wh/123?a=1#b' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(createdWebhook), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const liveClient = new Kashier({
      merchantId: 'MID-LIVE-HOOK',
      secretKey: 'ksk_live_webhooks_crud_secret',
      paymentApiKey: 'live_pay_key',
      mode: 'live',
      fetch,
    });

    // 1. Create with omitted mode (defaults to client.mode = 'live') and undefined header entry stripped
    const created = await liveClient.webhooks.create({
      name: '  Checkout Hook  ',
      url: '  https://merchant.example.com/hooks/pay  ',
      events: ['pay', ' refund ', 'custom_future_event'],
      headers: { 'X-A': '1', 'X-B': undefined },
      isActive: true,
    });
    expect(created).toEqual(createdWebhook);

    // 2. Create with explicit mode override ('test')
    await liveClient.webhooks.create({
      name: 'Sandbox Override Hook',
      url: 'https://merchant.example.com/hooks/test',
      events: ['INITIATED'],
      mode: 'test',
    });

    // 3. Partial update with encoded webhookId and empty headers {} to clear custom headers
    await liveClient.webhooks.update('  wh/123?a=1#b  ', {
      headers: {},
      isActive: false,
    });

    // 4. Partial update stripping undefined headers while keeping defined ones + valid url/events/mode
    await liveClient.webhooks.update('wh_created_1', {
      name: 'Renamed Hook',
      url: '  https://merchant.example.com/hooks/v2  ',
      events: [' pay ', 'capture'],
      mode: 'test',
      headers: { 'X-Keep': 'yes', 'X-Drop': undefined },
    });

    // 5. Delete with encoded webhookId
    const deleted = await liveClient.webhooks.delete('wh/123?a=1#b');
    expect(deleted).toEqual({ deleted: true, id: 'wh/123?a=1#b' });

    expect(calls).toHaveLength(5);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toBe('https://api.kashier.io/v2/webhooks');
    expect(calls[0]?.headers.get('authorization')).toBe('ksk_live_webhooks_crud_secret');
    expect(calls[0]?.headers.has('idempotency-key')).toBe(false);
    expect(calls[0]?.body).toEqual({
      name: 'Checkout Hook',
      url: 'https://merchant.example.com/hooks/pay',
      events: ['pay', 'refund', 'custom_future_event'],
      mode: 'live',
      headers: { 'X-A': '1' },
      isActive: true,
    });

    expect(calls[1]?.body).toEqual({
      name: 'Sandbox Override Hook',
      url: 'https://merchant.example.com/hooks/test',
      events: ['INITIATED'],
      mode: 'test',
    });

    expect(calls[2]?.method).toBe('PUT');
    expect(calls[2]?.url).toBe('https://api.kashier.io/v2/webhooks/wh%2F123%3Fa%3D1%23b');
    expect(calls[2]?.headers.has('idempotency-key')).toBe(false);
    expect(calls[2]?.body).toEqual({
      headers: {},
      isActive: false,
    });

    expect(calls[3]?.method).toBe('PUT');
    expect(calls[3]?.url).toBe('https://api.kashier.io/v2/webhooks/wh_created_1');
    expect(calls[3]?.body).toEqual({
      name: 'Renamed Hook',
      url: 'https://merchant.example.com/hooks/v2',
      events: ['pay', 'capture'],
      mode: 'test',
      headers: { 'X-Keep': 'yes' },
    });

    expect(calls[4]?.method).toBe('DELETE');
    expect(calls[4]?.url).toBe('https://api.kashier.io/v2/webhooks/wh%2F123%3Fa%3D1%23b');
    expect(calls[4]?.headers.has('idempotency-key')).toBe(false);
    expect(calls[4]?.body).toBeUndefined();
  });

  it('preserves { success, body } on transaction/transfer delivery logs, handles resendRecord 200 and 429 (with/without Retry-After), and serializes test payloads', async () => {
    const txRecordsEnvelope: WebhookDeliveryRecordsResponse = {
      success: true,
      body: [
        {
          _id: 'rec_tx_1',
          resourceType: 'transaction',
          resourceId: 'TX/900',
          webhookId: null,
          eventType: 'pay',
          mode: 'test',
          url: 'https://merchant.example.com/webhooks/kashier',
          status: 'delivered',
          attempts: 1,
          payload: { event: 'pay' },
          responses: [{ status: 200, body: 'OK', date: '2026-11-30T00:00:00.000Z' }],
          isServerWebhook: true,
          isTest: false,
          createdAt: '2026-11-30T00:00:00.000Z',
          updatedAt: '2026-11-30T00:00:00.000Z',
        },
      ],
    };

    const transferRecordsEnvelope: WebhookDeliveryRecordsResponse = {
      success: true,
      body: [
        {
          id: 'rec_tr_1',
          resourceType: 'transfer',
          resourceId: 'TR/700',
          webhookId: 'wh_001',
          eventType: 'TRANSFERRED',
          mode: 'test',
          status: 'failed',
          attempts: 3,
          responses: [{ status: 500, body: 'Internal Error', date: '2026-11-30T00:01:00.000Z' }],
        },
      ],
    };

    const resendOk: ResendWebhookRecordResponse = {
      recordId: 'rec_cloned_2',
      clonedFromRecordId: 'rec_tr_1',
      status: 'delivered',
      attempts: 1,
      lastResponseStatus: 200,
    };

    const testOk: TestWebhookResponse = {
      success: true,
      statusCode: 200,
      responseBody: '{"received":true}',
      latencyMs: 42,
    };

    let resendMode: '200' | '429-with-header' | '429-no-header' = '200';
    const { calls, fetch } = captureFetch((req) => {
      if (req.url.includes('/records/transaction/')) {
        return new Response(JSON.stringify(txRecordsEnvelope), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (req.url.includes('/records/transfer/')) {
        return new Response(JSON.stringify(transferRecordsEnvelope), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (req.url.endsWith('/resend')) {
        if (resendMode === '429-with-header') {
          return new Response(JSON.stringify({ message: 'Too many resend attempts' }), {
            status: 429,
            headers: { 'content-type': 'application/json', 'Retry-After': '30' },
          });
        }
        if (resendMode === '429-no-header') {
          return new Response(JSON.stringify({ message: 'Rate limit exceeded' }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(resendOk), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(testOk), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const client = new Kashier({
      merchantId: 'MID-RECORDS',
      secretKey: 'ksk_test_records_secret',
      paymentApiKey: 'records_pay_key',
      mode: 'test',
      maxRetries: 2,
      fetch,
    });

    const txRes = await client.webhooks.listTransactionRecords('TX/900');
    const trRes = await client.webhooks.listTransferRecords('TR/700');
    expect(txRes).toEqual(txRecordsEnvelope);
    expect(trRes).toEqual(transferRecordsEnvelope);

    const resendRes = await client.webhooks.resendRecord('rec/1');
    expect(resendRes).toEqual(resendOk);

    // 429 with Retry-After -> KashierRateLimitError(retryAfterMs: 30_000) after exactly 1 attempt
    resendMode = '429-with-header';
    const before429A = calls.length;
    let err429A: unknown;
    try {
      await client.webhooks.resendRecord('rec_rate_1');
    } catch (err) {
      err429A = err;
    }
    expect(err429A).toBeInstanceOf(KashierRateLimitError);
    if (err429A instanceof KashierRateLimitError) {
      expect(err429A.httpStatus).toBe(429);
      expect(err429A.retryAfterMs).toBe(30_000);
    }
    expect(calls.length - before429A).toBe(1);

    // 429 without Retry-After -> KashierRateLimitError(retryAfterMs: undefined) after exactly 1 attempt
    resendMode = '429-no-header';
    const before429B = calls.length;
    let err429B: unknown;
    try {
      await client.webhooks.resendRecord('rec_rate_2');
    } catch (err) {
      err429B = err;
    }
    expect(err429B).toBeInstanceOf(KashierRateLimitError);
    if (err429B instanceof KashierRateLimitError) {
      expect(err429B.httpStatus).toBe(429);
      expect(err429B.retryAfterMs).toBeUndefined();
    }
    expect(calls.length - before429B).toBe(1);

    // test() with omitted params -> {}
    const test1 = await client.webhooks.test('wh/test');
    expect(test1).toEqual(testOk);

    // test() with all-undefined params -> {}
    const test2 = await client.webhooks.test('wh/test', {
      url: undefined,
      headers: undefined,
      event: undefined,
    });
    expect(test2).toEqual(testOk);

    // test() with ad-hoc url, headers (undefined stripped), and event
    const test3 = await client.webhooks.test('wh/test', {
      url: 'https://adhoc.example.com/receiver',
      headers: { 'X-Adhoc': '1', 'X-Skip': undefined },
      event: 'capture',
    });
    expect(test3).toEqual(testOk);

    expect(calls[0]?.url).toBe(
      'https://test-api.kashier.io/v2/webhooks/records/transaction/TX%2F900',
    );
    expect(calls[1]?.url).toBe('https://test-api.kashier.io/v2/webhooks/records/transfer/TR%2F700');
    expect(calls[2]?.url).toBe('https://test-api.kashier.io/v2/webhooks/records/rec%2F1/resend');
    expect(calls[2]?.body).toBeUndefined();
    expect(calls[5]?.url).toBe('https://test-api.kashier.io/v2/webhooks/wh%2Ftest/test');
    expect(calls[5]?.body).toEqual({});
    expect(calls[6]?.body).toEqual({});
    expect(calls[7]?.body).toEqual({
      url: 'https://adhoc.example.com/receiver',
      headers: { 'X-Adhoc': '1' },
      event: 'capture',
    });
  });

  it('enforces 0 default retries (and zero Idempotency-Key) on all 5 mutations under 503 and 429 fault injection, retrying only when options.maxRetries > 0', async () => {
    const mutationRunners: Array<{
      readonly label: string;
      readonly run: (
        client: Kashier,
        options?: { readonly maxRetries?: number | undefined },
      ) => Promise<unknown>;
    }> = [
      {
        label: 'create',
        run: (client, options) =>
          client.webhooks.create(
            { name: 'M', url: 'https://example.com/hook', events: ['pay'] },
            options,
          ),
      },
      {
        label: 'update',
        run: (client, options) => client.webhooks.update('wh_1', { isActive: false }, options),
      },
      {
        label: 'delete',
        run: (client, options) => client.webhooks.delete('wh_1', options),
      },
      {
        label: 'resendRecord',
        run: (client, options) => client.webhooks.resendRecord('rec_1', options),
      },
      {
        label: 'test',
        run: (client, options) => client.webhooks.test('wh_1', undefined, options),
      },
    ];

    for (const faultStatus of [503, 429] as const) {
      for (const mutation of mutationRunners) {
        // Default (no options.maxRetries, even though client.maxRetries = 2): stops after 1 attempt
        {
          let attempts = 0;
          const seenIdempotencyHeaders: boolean[] = [];
          const client = new Kashier({
            merchantId: 'MID-MUTATION-SAFETY',
            secretKey: 'ksk_test_mutation_safety_secret',
            paymentApiKey: 'mutation_pay_key',
            mode: 'test',
            maxRetries: 2,
            fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
              attempts++;
              seenIdempotencyHeaders.push(new Headers(init?.headers).has('idempotency-key'));
              if (attempts === 1) {
                return new Response(JSON.stringify({ message: `Fault ${faultStatus}` }), {
                  status: faultStatus,
                  headers: { 'content-type': 'application/json', 'Retry-After': '0' },
                });
              }
              return new Response(JSON.stringify({ _id: 'wh_1', success: true }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
              });
            }) as typeof globalThis.fetch,
          });

          const expectedErrorClass =
            faultStatus === 503 ? KashierServerError : KashierRateLimitError;
          await expect(mutation.run(client)).rejects.toBeInstanceOf(expectedErrorClass);
          expect(attempts, `${mutation.label} default attempts on ${faultStatus}`).toBe(1);
          expect(seenIdempotencyHeaders).toEqual([false]);
        }

        // Explicit options.maxRetries = 1: retries once and succeeds on attempt 2, still zero Idempotency-Key
        {
          let attempts = 0;
          const seenIdempotencyHeaders: boolean[] = [];
          const client = new Kashier({
            merchantId: 'MID-MUTATION-SAFETY',
            secretKey: 'ksk_test_mutation_safety_secret',
            paymentApiKey: 'mutation_pay_key',
            mode: 'test',
            maxRetries: 2,
            fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
              attempts++;
              seenIdempotencyHeaders.push(new Headers(init?.headers).has('idempotency-key'));
              if (attempts === 1) {
                return new Response(JSON.stringify({ message: `Fault ${faultStatus}` }), {
                  status: faultStatus,
                  headers: { 'content-type': 'application/json', 'Retry-After': '0' },
                });
              }
              return new Response(JSON.stringify({ _id: 'wh_1', success: true }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
              });
            }) as typeof globalThis.fetch,
          });

          await expect(mutation.run(client, { maxRetries: 1 })).resolves.toBeDefined();
          expect(attempts, `${mutation.label} opt-in retry attempts on ${faultStatus}`).toBe(2);
          expect(seenIdempotencyHeaders).toEqual([false, false]);
        }
      }
    }
  });

  it('automatically retries all 4 GET reads on transient 503 -> 200 and preserves protected Authorization header against caller spoofing', async () => {
    const secretKey = 'ksk_test_get_retry_secret_555';
    const getRunners: Array<{
      readonly label: string;
      readonly body: unknown;
      readonly run: (client: Kashier) => Promise<unknown>;
    }> = [
      {
        label: 'list',
        body: [],
        run: (client) =>
          client.webhooks.list({
            headers: { Authorization: 'Bearer spoofed', 'X-Trace-Id': 'trace-list' },
          }),
      },
      {
        label: 'listEvents',
        body: [],
        run: (client) =>
          client.webhooks.listEvents({
            headers: { authorization: 'spoofed-lower', 'X-Trace-Id': 'trace-events' },
          }),
      },
      {
        label: 'listTransactionRecords',
        body: { success: true, body: [] },
        run: (client) =>
          client.webhooks.listTransactionRecords('TX-1', {
            headers: { Authorization: 'Bearer spoofed', 'X-Trace-Id': 'trace-tx' },
          }),
      },
      {
        label: 'listTransferRecords',
        body: { success: true, body: [] },
        run: (client) =>
          client.webhooks.listTransferRecords('TR-1', {
            headers: { Authorization: 'Bearer spoofed', 'X-Trace-Id': 'trace-tr' },
          }),
      },
    ];

    for (const getter of getRunners) {
      let attempts = 0;
      const seenAuth: Array<string | null> = [];
      const seenTrace: Array<string | null> = [];

      const client = new Kashier({
        merchantId: 'MID-GET-RETRY',
        secretKey,
        paymentApiKey: 'get_retry_pay_key',
        mode: 'test',
        maxRetries: 1,
        fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
          attempts++;
          const h = new Headers(init?.headers);
          seenAuth.push(h.get('authorization'));
          seenTrace.push(h.get('x-trace-id'));
          if (attempts === 1) {
            return new Response(JSON.stringify({ message: 'Transient outage' }), {
              status: 503,
              headers: { 'content-type': 'application/json', 'Retry-After': '0' },
            });
          }
          return new Response(JSON.stringify(getter.body), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }) as typeof globalThis.fetch,
      });

      const result = await getter.run(client);
      expect(result).toEqual(getter.body);
      expect(attempts, `${getter.label} should retry once on 503`).toBe(2);
      expect(seenAuth).toEqual([secretKey, secretKey]);
      expect(seenTrace[0]).toMatch(/^trace-/);
    }

    // Trailing RequestOptions.signal abort is respected
    const abortController = new AbortController();
    abortController.abort(new Error('caller cancelled'));
    const abortClient = new Kashier({
      merchantId: 'MID-ABORT',
      secretKey,
      paymentApiKey: 'abort_pay_key',
      mode: 'test',
      fetch: (async () =>
        new Response('[]', { status: 200 })) as unknown as typeof globalThis.fetch,
    });
    await expect(
      abortClient.webhooks.list({ signal: abortController.signal }),
    ).rejects.toMatchObject({
      name: 'KashierTimeoutError',
      isCallerAbort: true,
    } satisfies Partial<KashierTimeoutError>);
  });

  it('normalizes all 8 Kashier error envelopes on /v2/webhooks and redacts all secrets across errors and telemetry hooks', async () => {
    const secretKey = 'ksk_test_envelope_secret_777';
    const paymentApiKey = 'pay_envelope_secret_888';
    const transferApiKey = 'transfer_envelope_secret_999';
    const leakedSig = 'b'.repeat(64);

    const envelopeCases = [
      {
        name: 'Shape 1 (ErrorEnvelope)',
        status: 400,
        body: {
          status: 'FAILURE',
          error: { cause: `INVALID_URL ${secretKey}` },
          messages: {
            en: `Invalid webhook url for ${paymentApiKey}`,
            ar: `رابط غير صالح ${transferApiKey}`,
          },
          Authorization: secretKey,
          'api-key': paymentApiKey,
          'x-kashier-signature': leakedSig,
        },
        expectedClass: KashierValidationError,
        expectedMessage: 'Invalid webhook url for [REDACTED]',
      },
      {
        name: 'Shape 2 (InputValidationError)',
        status: 422,
        body: {
          more_info: [{ field: 'events', message: `Unsupported event with ${secretKey}` }],
        },
        expectedClass: KashierValidationError,
        expectedMessage: 'Unsupported event with [REDACTED]',
      },
      {
        name: 'Shape 3 (MessageError)',
        status: 404,
        body: { message: `Webhook not found for ${secretKey}` },
        expectedClass: KashierNotFoundError,
        expectedMessage: 'Webhook not found for [REDACTED]',
      },
      {
        name: 'Shape 4 (AuthorizationError)',
        status: 401,
        body: {
          error: 'Authorization error',
          message: `Rejected key ${secretKey}`,
        },
        expectedClass: KashierAuthError,
        expectedMessage: 'Rejected key [REDACTED]',
      },
      {
        name: 'Shape 5 (FieldError)',
        status: 403,
        body: { error: `Forbidden for ${paymentApiKey}` },
        expectedClass: KashierAuthError,
        expectedMessage: 'Forbidden for [REDACTED]',
      },
      {
        name: 'Shape 6 (DuplicateKeyError)',
        status: 409,
        body: {
          status: 409,
          message: 'Maximum 5 webhooks per mode reached',
          code: 'WEBHOOK_LIMIT_EXCEEDED',
        },
        expectedClass: KashierConflictError,
        expectedMessage: 'Maximum 5 webhooks per mode reached',
      },
      {
        name: 'Shape 7 (TokenizationError / explanation fallback)',
        status: 400,
        body: {
          status: 'FAILURE',
          error: {
            cause: 'INVALID_WEBHOOK_CONFIG',
            explanation: `Webhook header rejected for ${transferApiKey}`,
          },
        },
        expectedClass: KashierValidationError,
        expectedMessage: 'Webhook header rejected for [REDACTED]',
      },
      {
        name: 'Shape 8 (InstantSettlementError / PosError)',
        status: 500,
        body: {
          status: 'FAILURE',
          error: {
            cause: 'UPSTREAM_WEBHOOK_DISPATCHER',
            code: 'WH_500',
            message: `Dispatcher failed with ${secretKey}`,
          },
          response: { detail: 'retry later' },
        },
        expectedClass: KashierServerError,
        expectedMessage: 'Dispatcher failed with [REDACTED]',
      },
    ] as const;

    const requestEvents: TelemetryRequestEvent[] = [];
    const responseEvents: TelemetryResponseEvent[] = [];
    const errorEvents: TelemetryErrorEvent[] = [];

    for (const testCase of envelopeCases) {
      const client = new Kashier({
        merchantId: 'MID-ENVELOPES',
        secretKey,
        paymentApiKey,
        transferApiKey,
        mode: 'test',
        maxRetries: 0,
        onRequest: (ev) => {
          requestEvents.push(ev);
        },
        onResponse: (ev) => {
          responseEvents.push(ev);
        },
        onError: (ev) => {
          errorEvents.push(ev);
        },
        fetch: (async () =>
          new Response(JSON.stringify(testCase.body), {
            status: testCase.status,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof globalThis.fetch,
      });

      let caught: unknown;
      try {
        await client.webhooks.create({
          name: 'Envelope Test',
          url: 'https://example.com/hook',
          events: ['pay'],
        });
      } catch (err) {
        caught = err;
      }

      expect(caught, testCase.name).toBeInstanceOf(testCase.expectedClass);
      if (caught instanceof KashierApiError) {
        expect(caught.message, testCase.name).toBe(testCase.expectedMessage);
        const jsonStr = JSON.stringify(caught.toJSON());
        const inspected = inspect(caught, { depth: 5 });
        for (const secret of [secretKey, paymentApiKey, transferApiKey, leakedSig]) {
          expect(caught.message).not.toContain(secret);
          expect(jsonStr).not.toContain(secret);
          expect(inspected).not.toContain(secret);
        }
      }
    }

    expect(requestEvents).toHaveLength(envelopeCases.length);
    expect(responseEvents).toHaveLength(0);
    expect(errorEvents).toHaveLength(envelopeCases.length);

    // Confirm telemetry events contain zero raw secrets
    const telemetrySnapshot = JSON.stringify({
      requestEvents,
      errorEvents: errorEvents.map((e) => ({
        method: e.method,
        hostRole: e.hostRole,
        path: e.path,
        attempt: e.attempt,
        errorClass: e.errorClass,
        httpStatus: e.httpStatus,
        error: e.error.toJSON(),
      })),
    });
    for (const secret of [secretKey, paymentApiKey, transferApiKey, leakedSig]) {
      expect(telemetrySnapshot).not.toContain(secret);
    }
  });
});

interface OqE04FixtureCase {
  readonly id: string;
  readonly method: string;
  readonly host: 'api';
  readonly path: string;
  readonly auth: 'secretKey';
  readonly requestBody?: unknown;
  readonly httpStatus: number;
  readonly outcome: 'ok' | 'api_error';
  readonly errorClass?: string;
  readonly errorMessage?: string;
  readonly responseHeaders: Record<string, string>;
  readonly responseBody: unknown;
}

interface OqE04FixtureFile {
  readonly id: string;
  readonly mode: 'test';
  readonly status: string;
  readonly cases: readonly OqE04FixtureCase[];
}

describe('Webhooks OQ-E04-1..OQ-E04-4 live wire fixture replay (AD-5 / OKR-3)', () => {
  const fixturePath = resolve('test/contract/fixtures/oq-e04-webhooks-wire-contracts.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as OqE04FixtureFile;

  function findCase(id: string): OqE04FixtureCase {
    const found = fixture.cases.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Missing OQ-E04 fixture case: ${id}`);
    }
    return found;
  }

  function makeFixtureResponse(target: OqE04FixtureCase): Response {
    const payload =
      typeof target.responseBody === 'string'
        ? target.responseBody
        : JSON.stringify(target.responseBody);
    return new Response(payload, {
      status: target.httpStatus,
      headers: target.responseHeaders,
    });
  }

  it('replays OQ-E04-1 wrapped { body, message } responses for list() and listEvents() with id and channel-scoped events', async () => {
    const listCase = findCase('oq-e04-1-list-webhooks');
    const eventsCase = findCase('oq-e04-1-list-events');
    const urls: string[] = [];

    const client = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey: 'ksk_test_oq_e04_list_secret',
      paymentApiKey: 'oq-e04-pay-key',
      mode: 'test',
      fetch: (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        urls.push(url);
        return makeFixtureResponse(url.endsWith('/v2/webhooks/events') ? eventsCase : listCase);
      }) as typeof globalThis.fetch,
    });

    const listed = await client.webhooks.list();
    const expectedWebhooks = (listCase.responseBody as { body: Webhook[] }).body;
    expect(listed).toEqual(expectedWebhooks);
    expect(listed).toHaveLength(2);
    expect(listed[0]?.id).toBe('507f1f77bcf86cd799439011');
    expect(listed[0]?.mode).toBe('live');
    expect(listed[1]?.id).toBe('507f1f77bcf86cd799439012');
    expect(listed[1]?.mode).toBe('test');
    const channelEvent = listed[0]?.events[3] as WebhookChannelEventSubscription | undefined;
    expect(channelEvent).toEqual({ event: 'pay', channel: 'all' });

    const catalog = await client.webhooks.listEvents();
    const expectedCatalog = (eventsCase.responseBody as { body: WebhookEventCatalogEntry[] }).body;
    expect(catalog).toEqual(expectedCatalog);
    expect(catalog).toHaveLength(9);
    expect(catalog.find((e) => e.value === 'pay')?.label).toBe('Transaction - Success');
    expect(catalog.find((e) => e.value === 'reversal')?.label).toBe('Transaction - Failed');

    expect(urls).toEqual([
      'https://test-api.kashier.io/v2/webhooks',
      'https://test-api.kashier.io/v2/webhooks/events',
    ]);
  });

  it('unwraps { body: Webhook, message } transport wrappers on create() and update() and rejects non-object 200 with scrubbed rawBody', async () => {
    const secretKey = 'ksk_test_oq_e04_wrap_secret';
    const paymentApiKey = 'oq_e04_wrap_pay_key';
    const wrappedWebhook: Webhook = {
      id: '507f1f77bcf86cd799439015',
      merchantId: 'MID-TEST-REDACTED',
      name: 'Wrapped Hook',
      url: 'https://example.com/webhooks/kashier',
      events: ['INITIATED', { event: 'pay', channel: 'all' }],
      headers: {},
      mode: 'test',
      isActive: true,
    };

    const transferApiKey = 'oq_e04_wrapped_transfer_key';
    let malformedPayload: unknown;
    const client = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
      fetch: (async () => {
        if (malformedPayload !== undefined) {
          return new Response(JSON.stringify(malformedPayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ body: wrappedWebhook, message: 'OK' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as unknown as typeof globalThis.fetch,
    });

    const created = await client.webhooks.create({
      name: 'Wrapped Hook',
      url: 'https://example.com/webhooks/kashier',
      events: ['pay'],
    });
    expect(created).toEqual(wrappedWebhook);

    const updated = await client.webhooks.update('507f1f77bcf86cd799439015', { isActive: false });
    expect(updated).toEqual(wrappedWebhook);

    const malformedBodies: unknown[] = [
      [secretKey, paymentApiKey, transferApiKey],
      { body: null, message: `bad ${paymentApiKey} ${transferApiKey}` },
      { body: [secretKey, paymentApiKey, transferApiKey], message: 'bad' },
    ];

    for (const payload of malformedBodies) {
      malformedPayload = payload;
      for (const invoke of [
        () =>
          client.webhooks.create({
            name: 'Malformed',
            url: 'https://example.com/webhooks/kashier',
            events: ['pay'],
          }),
        () => client.webhooks.update('507f1f77bcf86cd799439015', { isActive: false }),
      ]) {
        let caught: unknown;
        try {
          await invoke();
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(KashierApiError);
        if (caught instanceof KashierApiError) {
          expect(caught.httpStatus).toBe(200);
          const serialized = JSON.stringify(caught.toJSON());
          expect(serialized).not.toContain(secretKey);
          expect(serialized).not.toContain(paymentApiKey);
          expect(serialized).not.toContain(transferApiKey);
        }
      }
    }

    // 204 No Content on delete resolves {}, malformed 200 on delete/records/resend/test throws scrubbed KashierApiError(200)
    const noContentClient = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
      fetch: (async () =>
        new Response(null, { status: 204 })) as unknown as typeof globalThis.fetch,
    });
    expect(await noContentClient.webhooks.delete('wh_204')).toEqual({});

    const badRecordsClient = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
      fetch: (async () =>
        new Response(JSON.stringify({ body: 'not-array', note: paymentApiKey }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as unknown as typeof globalThis.fetch,
    });
    for (const invoke of [
      () => badRecordsClient.webhooks.listTransactionRecords('tx_1'),
      () => badRecordsClient.webhooks.listTransferRecords('tr_1'),
      () => badRecordsClient.webhooks.resendRecord('rec_1'),
      () => badRecordsClient.webhooks.test('wh_1'),
    ]) {
      await expect(invoke()).rejects.toMatchObject({ name: 'KashierApiError', httpStatus: 200 });
    }
  });

  it('replays OQ-E04-2 sandbox mutation kill-switch 400 envelopes with 0 retries and zero credential leakage', async () => {
    const secretKey = 'ksk_test_oq_e04_disabled_secret';
    const paymentApiKey = 'oq_e04_disabled_pay_key';
    const cases = [
      {
        fixtureCase: findCase('oq-e04-2-create-disabled'),
        run: (client: Kashier) =>
          client.webhooks.create({
            name: 'SDK Sandbox Test Webhook',
            url: 'https://example.com/kashier-sdk-sandbox-webhook',
            events: ['pay', 'refund'],
            mode: 'test',
            headers: { 'X-SDK-Sandbox': '1' },
            isActive: true,
          }),
      },
      {
        fixtureCase: findCase('oq-e04-2-update-disabled'),
        run: (client: Kashier) =>
          client.webhooks.update('600000000000000000000000', { isActive: false }),
      },
      {
        fixtureCase: findCase('oq-e04-2-delete-disabled'),
        run: (client: Kashier) => client.webhooks.delete('600000000000000000000000'),
      },
      {
        fixtureCase: findCase('oq-e04-2-resend-disabled'),
        run: (client: Kashier) => client.webhooks.resendRecord('600000000000000000000000'),
      },
    ];

    for (const entry of cases) {
      let attempts = 0;
      const client = new Kashier({
        merchantId: 'MID-TEST-REDACTED',
        secretKey,
        paymentApiKey,
        mode: 'test',
        maxRetries: 2,
        fetch: (async () => {
          attempts++;
          return makeFixtureResponse(entry.fixtureCase);
        }) as unknown as typeof globalThis.fetch,
      });

      let caught: unknown;
      try {
        await entry.run(client);
      } catch (err) {
        caught = err;
      }

      expect(attempts, entry.fixtureCase.id).toBe(1);
      expect(caught, entry.fixtureCase.id).toBeInstanceOf(KashierValidationError);
      const errObj = caught as KashierValidationError;
      expect(errObj.httpStatus).toBe(400);
      expect(errObj.message).toBe(entry.fixtureCase.errorMessage);
      const serialized = JSON.stringify(errObj.toJSON());
      expect(serialized).not.toContain(secretKey);
      expect(serialized).not.toContain(paymentApiKey);
    }
  });

  it('replays OQ-E04-3 & OQ-E04-4 Express HTML 404 normalization on undeployed sandbox routes with zero secret leakage', async () => {
    const secretKey = 'ksk_test_oq_e04_404_secret';
    const paymentApiKey = 'oq_e04_404_pay_key';
    const cases = [
      {
        fixtureCase: findCase('oq-e04-3-transaction-records-route-404'),
        run: (client: Kashier) =>
          client.webhooks.listTransactionRecords('SDK-NONEXISTENT-TX-000000000'),
      },
      {
        fixtureCase: findCase('oq-e04-3-transfer-records-route-404'),
        run: (client: Kashier) =>
          client.webhooks.listTransferRecords('SDK-NONEXISTENT-TR-000000000'),
      },
      {
        fixtureCase: findCase('oq-e04-4-test-webhook-route-404'),
        run: (client: Kashier) => client.webhooks.test('600000000000000000000000'),
      },
    ];

    for (const entry of cases) {
      let attempts = 0;
      const client = new Kashier({
        merchantId: 'MID-TEST-REDACTED',
        secretKey,
        paymentApiKey,
        mode: 'test',
        maxRetries: 2,
        fetch: (async () => {
          attempts++;
          return makeFixtureResponse(entry.fixtureCase);
        }) as unknown as typeof globalThis.fetch,
      });

      let caught: unknown;
      try {
        await entry.run(client);
      } catch (err) {
        caught = err;
      }

      expect(attempts, entry.fixtureCase.id).toBe(1);
      expect(caught, entry.fixtureCase.id).toBeInstanceOf(KashierNotFoundError);
      const errObj = caught as KashierNotFoundError;
      expect(errObj.httpStatus).toBe(404);
      const serialized = JSON.stringify(errObj.toJSON());
      expect(serialized).not.toContain(secretKey);
      expect(serialized).not.toContain(paymentApiKey);
    }
  });
});
