import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_COMMUNICATION_CHANNELS,
  Kashier,
  KashierAuthError,
  KashierConfigError,
  KashierConflictError,
  KashierNetworkError,
  KashierNotFoundError,
  KashierRateLimitError,
  KashierServerError,
  KashierTimeoutError,
  KashierValidationError,
  type TelemetryErrorEvent,
  type TelemetryRequestEvent,
} from '../../src/index';
import * as webhooksSubpath from '../../src/webhooks/index';

interface CapturedCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: unknown;
}

const TEST_SECRET = 'ksk_test_customers_secret_12345';
const LIVE_SECRET = 'ksk_live_customers_secret_67890';
const PAY_API_KEY = 'pay_api_customers_secret_abcde';

function createMockFetch(
  handler: (call: CapturedCall, callIndex: number) => Response | Promise<Response>,
): { readonly fetch: typeof globalThis.fetch; readonly calls: CapturedCall[] } {
  const calls: CapturedCall[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const call: CapturedCall = { url, method, headers, body };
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

describe('client.customers resource', () => {
  it('exports frozen CUSTOMER_COMMUNICATION_CHANNELS and preserves webhooks subpath isolation', () => {
    expect(CUSTOMER_COMMUNICATION_CHANNELS).toEqual(['sms', 'email']);
    expect(Object.isFrozen(CUSTOMER_COMMUNICATION_CHANNELS)).toBe(true);
    expect(Object.keys(webhooksSubpath)).toHaveLength(15);
    expect('CUSTOMER_COMMUNICATION_CHANNELS' in webhooksSubpath).toBe(false);
    expect('createCustomersResource' in webhooksSubpath).toBe(false);
    expect('requireTrimmedString' in webhooksSubpath).toBe(false);
  });

  it('wires all 9 /v2/customers* routes on api host with raw secretKey auth and strips undefined keys', async () => {
    const sampleProfile = {
      _id: '507f1f77bcf86cd799439046',
      customerId: 'C-1234567890123',
      merchantId: 'MID-TEST-1',
      name: 'John Doe',
      phoneNumber: '01000000000',
      emailAddress: 'john.doe@example.com',
      preferredCommunicationChannel: 'sms',
      customFields: [{ name: 'tier', value: 'gold' }],
      labels: ['vip'],
    };

    const { fetch, calls } = createMockFetch((call) => {
      if (call.method === 'POST' && call.url.endsWith('/v2/customers')) {
        return jsonResponse({ body: sampleProfile, message: 'success' });
      }
      if (call.method === 'GET' && call.url.includes('/v2/customers?')) {
        return jsonResponse({
          body: {
            customers: [sampleProfile],
            totalCustomers: 1,
            limit: 20,
            page: 1,
            totalPages: 1,
            hasPrevPage: false,
            hasNextPage: false,
            prevPage: null,
            nextPage: null,
          },
          message: 'success',
        });
      }
      if (call.method === 'GET' && call.url.endsWith('/v2/customers/C-1234567890123')) {
        return jsonResponse({
          body: {
            ...sampleProfile,
            timeLine: [
              {
                _id: 'tl-1',
                customerId: sampleProfile._id,
                operation: 'created',
                actionBy: { email: 'admin@example.com', fullName: 'Admin' },
                updatedFields: [],
                updatedAt: '2026-06-01T10:00:00Z',
              },
            ],
          },
          message: 'Customer retrieved successfully',
        });
      }
      if (call.method === 'PUT' && call.url.endsWith('/v2/customers/C-1234567890123')) {
        // OpenAPI double-wrapped PUT response
        return jsonResponse({
          body: {
            message: 'Customer updated successfully',
            body: { ...sampleProfile, name: 'John Updated' },
          },
          message: 'success',
        });
      }
      if (call.method === 'DELETE' && call.url.endsWith('/v2/customers/C-1234567890123')) {
        return jsonResponse({ message: 'Customer deleted successfully' });
      }
      if (
        call.method === 'GET' &&
        call.url.includes('/v2/customers/C-1234567890123/payment-links')
      ) {
        return jsonResponse({
          body: {
            paymentLinks: [
              {
                _id: 'pl-1',
                paymentLinkId: 'PL-100',
                totalAmount: 250,
                currency: 'EGP',
                paymentStatus: 'unpaid',
              },
            ],
            page: 1,
            limit: 10,
            total: 1,
          },
          message: 'success',
        });
      }
      if (call.method === 'GET' && call.url.includes('/v2/customers/audit-logs/C-1234567890123')) {
        return jsonResponse({
          body: [
            {
              _id: 'tl-1',
              customerId: sampleProfile._id,
              operation: 'updated',
              updatedAt: '2026-06-02T10:00:00Z',
            },
          ],
          message: 'success',
        });
      }
      if (call.method === 'GET' && call.url.includes('/v2/customers/export-async')) {
        return jsonResponse({ message: 'Export scheduled' });
      }
      if (call.method === 'POST' && call.url.endsWith('/v2/customers/export-batch-async')) {
        return jsonResponse({ message: 'Batch export scheduled' });
      }
      return jsonResponse({ message: 'unexpected' }, 500);
    });

    const client = new Kashier({
      merchantId: 'MID-TEST-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    // 1. create
    const created = await client.customers.create(
      {
        name: '  John Doe  ',
        phoneNumber: ' 01000000000 ',
        emailAddress: undefined,
        countryCode: '+20',
        preferredCommunicationChannel: 'sms',
        customFields: [{ name: ' tier ', value: 'gold' }],
        labels: [' vip '],
      },
      {
        headers: {
          Authorization: 'Bearer attacker-override',
          'api-key': 'attacker-key',
          'X-Request-Id': 'req-1',
        },
      },
    );
    expect(created.body.customerId).toBe('C-1234567890123');
    expect(calls[0]?.url).toBe('https://test-api.kashier.io/v2/customers');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.headers.get('authorization')).toBe(TEST_SECRET);
    expect(calls[0]?.headers.has('api-key')).toBe(false);
    expect(calls[0]?.headers.has('kashier-hash')).toBe(false);
    expect(calls[0]?.headers.has('idempotency-key')).toBe(false);
    expect(calls[0]?.headers.get('x-request-id')).toBe('req-1');
    expect(calls[0]?.body).toEqual({
      name: 'John Doe',
      phoneNumber: '01000000000',
      countryCode: '+20',
      preferredCommunicationChannel: 'sms',
      customFields: [{ name: 'tier', value: 'gold' }],
      labels: ['vip'],
    });
    expect(Object.hasOwn(calls[0]?.body as Record<string, unknown>, 'emailAddress')).toBe(false);

    // 2. list
    const listed = await client.customers.list({
      page: 1,
      limit: 20,
      search: '  John  ',
      sortBy: 'name',
      sortType: -1,
      startDate: '2026-06-01',
      endDate: new Date('2026-06-30T00:00:00.000Z'),
    });
    expect(listed.body.totalCustomers).toBe(1);
    const listUrl = new URL(calls[1]?.url ?? '');
    expect(listUrl.origin).toBe('https://test-api.kashier.io');
    expect(listUrl.pathname).toBe('/v2/customers');
    expect(listUrl.searchParams.get('page')).toBe('1');
    expect(listUrl.searchParams.get('limit')).toBe('20');
    expect(listUrl.searchParams.get('search')).toBe('John');
    expect(listUrl.searchParams.get('sortBy')).toBe('name');
    expect(listUrl.searchParams.get('sortType')).toBe('-1');
    expect(listUrl.searchParams.get('startDate')).toBe('2026-06-01');
    expect(listUrl.searchParams.get('endDate')).toBe('2026-06-30T00:00:00.000Z');

    // 3. get
    const fetched = await client.customers.get('  C-1234567890123  ');
    expect(fetched.body.timeLine).toHaveLength(1);
    expect(calls[2]?.url).toBe('https://test-api.kashier.io/v2/customers/C-1234567890123');
    expect(calls[2]?.method).toBe('GET');

    // 4. update (normalizes nested { body: { message, body } } envelope)
    const updated = await client.customers.update('C-1234567890123', {
      name: 'John Updated',
      preferredCommunicationChannel: 'email',
    });
    expect(updated.body.name).toBe('John Updated');
    expect(updated.message).toBe('Customer updated successfully');
    expect(calls[3]?.method).toBe('PUT');
    expect(calls[3]?.body).toEqual({
      name: 'John Updated',
      preferredCommunicationChannel: 'email',
    });
    expect(calls[3]?.headers.has('idempotency-key')).toBe(false);

    // 5. delete
    const deleted = await client.customers.delete('C-1234567890123');
    expect(deleted.message).toBe('Customer deleted successfully');
    expect(calls[4]?.method).toBe('DELETE');
    expect(calls[4]?.headers.has('idempotency-key')).toBe(false);

    // 6. listPaymentLinks
    const links = await client.customers.listPaymentLinks('C-1234567890123', {
      page: 1,
      limit: 10,
    });
    expect(links.body?.paymentLinks?.[0]?.paymentLinkId).toBe('PL-100');
    expect(calls[5]?.url).toBe(
      'https://test-api.kashier.io/v2/customers/C-1234567890123/payment-links?page=1&limit=10',
    );

    // 7. listAuditLogs
    const auditLogs = await client.customers.listAuditLogs('C-1234567890123', {
      page: 2,
      limit: 5,
    });
    expect(auditLogs.body).toHaveLength(1);
    expect(calls[6]?.url).toBe(
      'https://test-api.kashier.io/v2/customers/audit-logs/C-1234567890123?page=2&limit=5',
    );

    // 8. export
    const exported = await client.customers.export({
      search: 'John',
      sortBy: 'emailAddress',
      sortType: 1,
      startDate: '2026-06-01',
      endDate: '2026-06-30',
    });
    expect(exported.message).toBe('Export scheduled');
    const exportUrl = new URL(calls[7]?.url ?? '');
    expect(exportUrl.pathname).toBe('/v2/customers/export-async');
    expect(exportUrl.searchParams.get('search')).toBe('John');
    expect(exportUrl.searchParams.get('sortBy')).toBe('emailAddress');
    expect(exportUrl.searchParams.get('sortType')).toBe('1');
    expect(exportUrl.searchParams.get('startDate')).toBe('2026-06-01');
    expect(exportUrl.searchParams.get('endDate')).toBe('2026-06-30');

    // 9. exportBatch
    const batch = await client.customers.exportBatch({
      customerIds: [' 507f1f77bcf86cd799439050 ', '507f1f77bcf86cd799439051'],
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      search: undefined,
    });
    expect(batch.message).toBe('Batch export scheduled');
    expect(calls[8]?.method).toBe('POST');
    expect(calls[8]?.url).toBe('https://test-api.kashier.io/v2/customers/export-batch-async');
    expect(calls[8]?.headers.has('idempotency-key')).toBe(false);
    expect(calls[8]?.body).toEqual({
      customerIds: ['507f1f77bcf86cd799439050', '507f1f77bcf86cd799439051'],
      startDate: '2026-06-01',
      endDate: '2026-06-30',
    });
    expect(Object.hasOwn(calls[8]?.body as Record<string, unknown>, 'search')).toBe(false);
  });

  it('uses live api origin in live mode and handles single-wrapped update + 204 delete', async () => {
    const { fetch, calls } = createMockFetch((call) => {
      if (call.method === 'PUT') {
        return jsonResponse({
          body: { _id: 'cust-1', customerId: 'C-LIVE-1', name: 'Live User' },
          message: 'ok',
        });
      }
      return new Response(null, { status: 204 });
    });

    const client = new Kashier({
      merchantId: 'MID-LIVE-1',
      secretKey: LIVE_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'live',
      fetch,
    });

    const updated = await client.customers.update('C-LIVE-1', { name: 'Live User' });
    expect(updated.body.customerId).toBe('C-LIVE-1');
    expect(updated.message).toBe('ok');
    expect(calls[0]?.url).toBe('https://api.kashier.io/v2/customers/C-LIVE-1');
    expect(calls[0]?.headers.get('authorization')).toBe(LIVE_SECRET);

    const deleted = await client.customers.delete('C-LIVE-1');
    expect(deleted).toEqual({});
  });

  it('defaults POST/PUT/DELETE to 0 retries, retries mutations only with explicit options.maxRetries > 0, and retries GET safely', async () => {
    const { fetch: mutFetch, calls: mutCalls } = createMockFetch(() =>
      jsonResponse({ message: 'Transient failure' }, 503),
    );
    const client = new Kashier({
      merchantId: 'MID-RETRY',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      maxRetries: 2,
      fetch: mutFetch,
    });

    await expect(client.customers.create({ name: 'Alice' })).rejects.toBeInstanceOf(
      KashierServerError,
    );
    await expect(client.customers.update('C-1', { name: 'Alice' })).rejects.toBeInstanceOf(
      KashierServerError,
    );
    await expect(client.customers.delete('C-1')).rejects.toBeInstanceOf(KashierServerError);
    await expect(client.customers.exportBatch({ customerIds: ['C-1'] })).rejects.toBeInstanceOf(
      KashierServerError,
    );
    expect(mutCalls).toHaveLength(4);
    for (const call of mutCalls) {
      expect(call.headers.has('idempotency-key')).toBe(false);
    }

    // Explicit per-call maxRetries > 0 retries mutation
    const { fetch: explicitRetryFetch, calls: explicitCalls } = createMockFetch((_, idx) =>
      idx === 0
        ? jsonResponse({ message: 'Retry me' }, 503)
        : jsonResponse({ body: { _id: '1', customerId: 'C-1', name: 'Alice' } }),
    );
    const retryClient = new Kashier({
      merchantId: 'MID-RETRY',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch: explicitRetryFetch,
    });
    const created = await retryClient.customers.create({ name: 'Alice' }, { maxRetries: 1 });
    expect(created.body.customerId).toBe('C-1');
    expect(explicitCalls).toHaveLength(2);

    // GET inherits safe retries
    const { fetch: getFetch, calls: getCalls } = createMockFetch((_, idx) =>
      idx === 0
        ? jsonResponse({ message: 'Temporary 503' }, 503)
        : jsonResponse({ body: { customers: [] }, message: 'ok' }),
    );
    const getClient = new Kashier({
      merchantId: 'MID-RETRY',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      maxRetries: 1,
      fetch: getFetch,
    });
    const listRes = await getClient.customers.list();
    expect(listRes.body.customers).toEqual([]);
    expect(getCalls).toHaveLength(2);
  });

  it('honors RequestOptions AbortSignal', async () => {
    const { fetch, calls } = createMockFetch(
      () =>
        new Promise<Response>(() => {
          // Never resolves
        }),
    );
    const client = new Kashier({
      merchantId: 'MID-ABORT',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    const controller = new AbortController();
    controller.abort();
    await expect(client.customers.list(undefined, { signal: controller.signal })).rejects.toThrow(
      KashierTimeoutError,
    );
    expect(calls).toHaveLength(0);
  });

  it('rejects invalid path IDs, customer fields, pagination, sortType, and date ranges pre-flight without calling fetch or echoing PII/secrets', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({}));
    const client = new Kashier({
      merchantId: 'MID-VAL',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    const badIds = ['', '   ', '.', '..', '../admin', 'cust/1', 'cust\\1', 'id\u0000', 'id\ud800'];
    for (const badId of badIds) {
      await expect(client.customers.get(badId)).rejects.toBeInstanceOf(KashierConfigError);
      await expect(client.customers.update(badId, { name: 'Valid' })).rejects.toBeInstanceOf(
        KashierConfigError,
      );
      await expect(client.customers.delete(badId)).rejects.toBeInstanceOf(KashierConfigError);
      await expect(client.customers.listPaymentLinks(badId)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
      await expect(client.customers.listAuditLogs(badId)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
    }

    const secretPii = 'secret-pii-value-do-not-echo';
    const invalidCalls: Array<() => Promise<unknown>> = [
      () => client.customers.create({ name: '' }),
      () => client.customers.create({ name: '   ' }),
      () =>
        client.customers.create({
          name: 'John',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          preferredCommunicationChannel: 'whatsapp' as any,
        }),
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.customers.create({ name: 'John', customFields: 'not-array' as any }),
      () => client.customers.create({ name: 'John', customFields: [{ name: '  ', value: 'v' }] }),
      () =>
        client.customers.create({
          name: 'John',
          // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
          customFields: [{ name: 'k', value: 123 as any }],
        }),
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.customers.create({ name: 'John', labels: 'vip' as any }),
      () => client.customers.create({ name: 'John', labels: [''] }),
      () => client.customers.list({ page: 0 }),
      () => client.customers.list({ limit: -1 }),
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.customers.list({ sortType: 2 as any }),
      () => client.customers.list({ startDate: '2026-06-20', endDate: '2026-06-01' }),
      () => client.customers.listPaymentLinks('C-1', { page: 0 }),
      () => client.customers.listAuditLogs('C-1', { limit: 1.5 }),
      () => client.customers.export({ startDate: '2026-06-20', endDate: '2026-06-01' }),
      // biome-ignore lint/suspicious/noExplicitAny: runtime validation test
      () => client.customers.exportBatch({ customerIds: 'C-1' as any }),
      () => client.customers.exportBatch({ customerIds: ['C-1', '   '] }),
      () => client.customers.exportBatch({ startDate: '2026-06-20', endDate: '2026-06-01' }),
      () => client.customers.get(`${secretPii}/../admin`),
    ];

    for (const invoke of invalidCalls) {
      let caught: unknown;
      try {
        await invoke();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (caught instanceof KashierConfigError) {
        expect(caught.message).not.toContain(secretPii);
        expect(JSON.stringify(caught.toJSON())).not.toContain(secretPii);
      }
    }

    expect(calls).toHaveLength(0);
  });

  it('normalizes all 8 Kashier error envelopes and network failures while redacting secrets in message, toJSON, and telemetry', async () => {
    const requestEvents: TelemetryRequestEvent[] = [];
    const errorEvents: TelemetryErrorEvent[] = [];

    const errorCases = [
      {
        status: 400,
        body: { messages: { en: `Bad customer with ${TEST_SECRET}`, ar: 'خطأ' } },
        expectedClass: KashierValidationError,
      },
      {
        status: 401,
        body: { message: `Unauthorized ${TEST_SECRET}`, Authorization: TEST_SECRET },
        expectedClass: KashierAuthError,
      },
      {
        status: 403,
        body: { error: `Forbidden ${TEST_SECRET}` },
        expectedClass: KashierAuthError,
      },
      {
        status: 404,
        body: { error: { message: `Not found ${TEST_SECRET}`, code: 'NOT_FOUND' } },
        expectedClass: KashierNotFoundError,
      },
      {
        status: 409,
        body: { error: { explanation: `Duplicate customer ${TEST_SECRET}`, cause: 'CONFLICT' } },
        expectedClass: KashierConflictError,
      },
      {
        status: 422,
        body: { more_info: [{ message: `Invalid field ${TEST_SECRET}` }] },
        expectedClass: KashierValidationError,
      },
      {
        status: 429,
        body: { response: { message: `Rate limited ${TEST_SECRET}` } },
        headers: { 'retry-after': '12' },
        expectedClass: KashierRateLimitError,
      },
      {
        status: 500,
        body: { response: { error: `Server error ${TEST_SECRET}` } },
        expectedClass: KashierServerError,
      },
    ];

    for (const tc of errorCases) {
      requestEvents.length = 0;
      errorEvents.length = 0;
      const { fetch } = createMockFetch(() => jsonResponse(tc.body, tc.status, tc.headers));
      const client = new Kashier({
        merchantId: 'MID-ERR',
        secretKey: TEST_SECRET,
        paymentApiKey: PAY_API_KEY,
        mode: 'test',
        maxRetries: 0,
        fetch,
        onRequest: (e) => {
          requestEvents.push(e);
        },
        onError: (e) => {
          errorEvents.push(e);
        },
      });

      let caught: unknown;
      try {
        await client.customers.create({ name: 'Test' });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(tc.expectedClass);
      const errJson = JSON.stringify((caught as KashierValidationError).toJSON());
      expect((caught as Error).message).not.toContain(TEST_SECRET);
      expect(errJson).not.toContain(TEST_SECRET);
      expect(requestEvents).toHaveLength(1);
      expect(JSON.stringify(requestEvents[0])).not.toContain(TEST_SECRET);
      expect(errorEvents).toHaveLength(1);
      expect(JSON.stringify(errorEvents[0])).not.toContain(TEST_SECRET);
    }

    // Network error redaction
    requestEvents.length = 0;
    errorEvents.length = 0;
    const netClient = new Kashier({
      merchantId: 'MID-NET',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      maxRetries: 0,
      fetch: (async () => {
        throw new TypeError(`connect ECONNREFUSED using ${TEST_SECRET}`);
      }) as unknown as typeof globalThis.fetch,
      onRequest: (e) => {
        requestEvents.push(e);
      },
      onError: (e) => {
        errorEvents.push(e);
      },
    });

    let netErr: unknown;
    try {
      await netClient.customers.create({ name: 'Test' });
    } catch (err) {
      netErr = err;
    }
    expect(netErr).toBeInstanceOf(KashierNetworkError);
    expect((netErr as Error).message).not.toContain(TEST_SECRET);
    expect(JSON.stringify((netErr as KashierNetworkError).toJSON())).not.toContain(TEST_SECRET);
    expect(JSON.stringify(errorEvents[0])).not.toContain(TEST_SECRET);
  });
});
