import { describe, expect, it } from 'vitest';
import {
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
  PAYMENT_LINK_SHARE_OPERATIONS,
  PAYMENT_LINK_STATES,
  PAYMENT_LINK_STATUSES,
  PAYMENT_LINK_TYPES,
  PAYMENT_LINK_VIRTUAL_CURRENCIES,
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

const TEST_SECRET = 'ksk_test_payment_links_secret_12345';
const LIVE_SECRET = 'ksk_live_payment_links_secret_67890';
const PAY_API_KEY = 'pay_api_payment_links_secret_abcde';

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

describe('client.paymentLinks resource', () => {
  it('exports frozen PAYMENT_LINK_* constants and preserves webhooks subpath isolation', () => {
    expect(PAYMENT_LINK_TYPES).toEqual(['simple', 'professional', 'FIXED_AMOUNT', 'ITEMIZED']);
    expect(PAYMENT_LINK_STATES).toEqual(['submitted', 'draft']);
    expect(PAYMENT_LINK_STATUSES).toEqual(['PAID', 'UNPAID', 'OVERDUE', 'EXPIRED']);
    expect(PAYMENT_LINK_VIRTUAL_CURRENCIES).toEqual([
      'USD_VIRTUAL',
      'EUR_VIRTUAL',
      'GBP_VIRTUAL',
      'SAR_VIRTUAL',
      'AED_VIRTUAL',
    ]);
    expect(PAYMENT_LINK_SHARE_OPERATIONS).toEqual(['email', 'sms']);

    expect(Object.isFrozen(PAYMENT_LINK_TYPES)).toBe(true);
    expect(Object.isFrozen(PAYMENT_LINK_STATES)).toBe(true);
    expect(Object.isFrozen(PAYMENT_LINK_STATUSES)).toBe(true);
    expect(Object.isFrozen(PAYMENT_LINK_VIRTUAL_CURRENCIES)).toBe(true);
    expect(Object.isFrozen(PAYMENT_LINK_SHARE_OPERATIONS)).toBe(true);

    expect(Object.keys(webhooksSubpath)).toHaveLength(15);
    expect('PAYMENT_LINK_TYPES' in webhooksSubpath).toBe(false);
    expect('PAYMENT_LINK_STATES' in webhooksSubpath).toBe(false);
    expect('PAYMENT_LINK_STATUSES' in webhooksSubpath).toBe(false);
    expect('PAYMENT_LINK_VIRTUAL_CURRENCIES' in webhooksSubpath).toBe(false);
    expect('PAYMENT_LINK_SHARE_OPERATIONS' in webhooksSubpath).toBe(false);
    expect('createPaymentLinksResource' in webhooksSubpath).toBe(false);
  });

  it('wires all 11 /v2/payment-link* routes on api host with raw secretKey auth, USD_VIRTUAL, invoiceItems, and PUT wrapper', async () => {
    const sampleVirtualLink = {
      _id: '507f1f77bcf86cd799439056',
      paymentLinkId: 'PL-1000000001',
      paymentRequestId: 'PR-1000000001',
      merchantId: 'MID-TEST-1',
      description: 'Annual SaaS Invoice',
      currency: 'EGP',
      totalAmount: 2000,
      totalAmountWithoutFees: 1900,
      paymentType: 'simple',
      paymentStatus: 'unpaid',
      state: 'submitted',
      dueDate: '2030-01-01T00:00:00.000Z',
      isManualCapture: false,
      isSuspendedPayment: false,
      isDeleted: false,
      invoiceItems: [{ description: 'Pro Plan', unitPrice: 20, quantity: 2, subTotal: 40 }],
      extraFees: [{ name: 'VAT', rate: 5 }],
      labels: ['enterprise', 'q4'],
      virtualAmount: 40,
      virtualCurrency: 'USD_VIRTUAL',
      virtualExchangeRate: 50,
      virtualRateRecordedAt: '2026-12-01T10:00:00.000Z',
    };

    const { fetch, calls } = createMockFetch((call) => {
      if (call.method === 'POST' && call.url.endsWith('/v2/payment-link')) {
        return jsonResponse({ message: 'Payment link created', data: sampleVirtualLink });
      }
      if (call.method === 'POST' && call.url.endsWith('/v2/payment-link/create-and-share')) {
        return jsonResponse({
          message: 'Payment link created and shared',
          data: sampleVirtualLink,
        });
      }
      if (call.method === 'GET' && call.url.includes('/v2/payment-link?')) {
        return jsonResponse({
          message: 'Payment links retrieved successfully',
          data: [sampleVirtualLink],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          exchangeRateServiceAvailable: true,
        });
      }
      if (call.method === 'GET' && call.url.endsWith('/v2/payment-link/PL-1000000001')) {
        return jsonResponse({
          message: 'Payment link retrieved successfully',
          data: { ...sampleVirtualLink, createdByUserId: 'usr-1' },
          exchangeRateServiceAvailable: true,
          history: { records: [{ event: 'CREATED', userInfo: { name: 'Admin' } }] },
        });
      }
      if (call.method === 'PUT' && call.url.endsWith('/v2/payment-link/PL-1000000001')) {
        return jsonResponse({
          message: 'Payment link updated',
          data: { ...sampleVirtualLink, description: 'Updated Invoice' },
        });
      }
      if (call.method === 'DELETE' && call.url.endsWith('/v2/payment-link/PL-1000000001')) {
        return jsonResponse({ message: 'Payment link deleted' });
      }
      if (call.method === 'POST' && call.url.endsWith('/v2/payment-link/share')) {
        return jsonResponse({ message: 'Payment link shared' });
      }
      if (call.method === 'POST' && call.url.endsWith('/v2/payment-link/re-share')) {
        return jsonResponse({ message: 'Payment links re-shared' });
      }
      if (call.method === 'GET' && call.url.includes('/v2/payment-link/statistics')) {
        return jsonResponse({ totalCount: 12, paidCount: 8, unpaidCount: 4 });
      }
      if (call.method === 'GET' && call.url.includes('/v2/payment-link/PL-1000000001/events')) {
        return jsonResponse({
          message: 'Events retrieved',
          records: [{ event: 'CREATED', metadata: { timestamp: '2026-12-01T10:00:00.000Z' } }],
        });
      }
      if (call.method === 'POST' && call.url.includes('/v2/payment-link/export')) {
        return jsonResponse({ message: 'Export queued' });
      }
      return jsonResponse({ message: 'Unexpected route' }, 404);
    });

    const client = new Kashier({
      merchantId: 'MID-TEST-1',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    expect(Object.isFrozen(client.paymentLinks)).toBe(true);

    // 1. create (itemized + USD_VIRTUAL + extraFees + dueDate Date + runtime undefined stripped)
    const created = await client.paymentLinks.create({
      totalAmount: 40,
      currency: 'USD_VIRTUAL',
      customer: {
        name: '  Jane Doe  ',
        id: 'C-12345',
        emailAddress: undefined,
        phoneNumber: undefined,
      },
      description: 'Annual SaaS Invoice',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
      isSuspendedPayment: undefined,
      dueDate: new Date('2030-01-01T00:00:00.000Z'),
      referenceId: '  INV-2026-01  ',
      invoiceItems: [{ description: 'Pro Plan', unitPrice: 20, quantity: 2, subTotal: 40 }],
      extraFees: [{ name: 'VAT', rate: 5, flatFee: undefined }],
      labels: ['  enterprise ', 'q4'],
    });
    expect(created.data.virtualAmount).toBe(40);
    expect(created.data.virtualCurrency).toBe('USD_VIRTUAL');
    expect(created.data.virtualExchangeRate).toBe(50);
    expect(created.data.virtualRateRecordedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(calls[0]?.url).toBe('https://test-api.kashier.io/v2/payment-link');
    expect(calls[0]?.body).toEqual({
      totalAmount: 40,
      currency: 'USD_VIRTUAL',
      customer: { name: 'Jane Doe', id: 'C-12345' },
      description: 'Annual SaaS Invoice',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
      dueDate: '2030-01-01T00:00:00.000Z',
      referenceId: 'INV-2026-01',
      items: [{ description: 'Pro Plan', unitPrice: 20, quantity: 2, subTotal: 40 }],
      extraFees: [{ name: 'VAT', rate: 5 }],
      labels: ['enterprise', 'q4'],
    });

    // 2. createAndShare (with legacy items alias mapped to wire `items` & emailAddress contact)
    const createdAndShared = await client.paymentLinks.createAndShare({
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'Jane Doe', emailAddress: 'jane@example.com' },
      description: 'Invoice #2',
      paymentType: 'ITEMIZED',
      state: 'submitted',
      isManualCapture: true,
      items: [{ description: 'Setup', unitPrice: 100, quantity: 1, subTotal: 100 }],
    });
    expect(createdAndShared.data.paymentLinkId).toBe('PL-1000000001');
    expect(calls[1]?.url).toBe('https://test-api.kashier.io/v2/payment-link/create-and-share');
    expect(calls[1]?.body).toEqual({
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'Jane Doe', emailAddress: 'jane@example.com' },
      description: 'Invoice #2',
      paymentType: 'ITEMIZED',
      state: 'submitted',
      isManualCapture: true,
      items: [{ description: 'Setup', unitPrice: 100, quantity: 1, subTotal: 100 }],
    });

    // 3. list (whitelisted filters + runtime undefined stripped)
    const listed = await client.paymentLinks.list({
      currency: 'USD_VIRTUAL',
      state: 'submitted',
      paymentStatus: 'UNPAID',
      paymentType: 'ITEMIZED',
      startDueDate: '2026-01-01',
      endDueDate: '2026-12-31',
      startDate: new Date('2026-01-01T00:00:00.000Z'),
      endDate: '2026-12-31T23:59:59.000Z',
      startAmountRange: 10,
      endAmountRange: '500.50',
      search: 'PL-1000000001',
      page: 1,
      limit: 20,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.exchangeRateServiceAvailable).toBe(true);
    const listUrl = new URL(calls[2]?.url ?? '');
    expect(listUrl.pathname).toBe('/v2/payment-link');
    expect(listUrl.searchParams.get('currency')).toBe('USD_VIRTUAL');
    expect(listUrl.searchParams.get('state')).toBe('submitted');
    expect(listUrl.searchParams.get('paymentStatus')).toBe('UNPAID');
    expect(listUrl.searchParams.get('paymentType')).toBe('ITEMIZED');
    expect(listUrl.searchParams.get('startDueDate')).toBe('2026-01-01');
    expect(listUrl.searchParams.get('endDueDate')).toBe('2026-12-31');
    expect(listUrl.searchParams.get('startDate')).toBe('2026-01-01T00:00:00.000Z');
    expect(listUrl.searchParams.get('endDate')).toBe('2026-12-31T23:59:59.000Z');
    expect(listUrl.searchParams.get('startAmountRange')).toBe('10');
    expect(listUrl.searchParams.get('endAmountRange')).toBe('500.50');
    expect(listUrl.searchParams.get('search')).toBe('PL-1000000001');
    expect(listUrl.searchParams.get('page')).toBe('1');
    expect(listUrl.searchParams.get('limit')).toBe('20');

    // 4. get
    const detail = await client.paymentLinks.get('  PL-1000000001  ');
    expect(detail.data.createdByUserId).toBe('usr-1');
    expect(calls[3]?.url).toBe('https://test-api.kashier.io/v2/payment-link/PL-1000000001');

    // 5. update (wraps editable fields in { paymentLink: { ... } })
    const updated = await client.paymentLinks.update('PL-1000000001', {
      description: 'Updated Invoice',
      totalAmount: 55,
      customer: { name: '  Jane Updated  ', phoneNumber: ' 01000000000 ' },
      paymentType: 'professional',
      state: 'submitted',
      isManualCapture: true,
      dueDate: undefined,
      labels: ['updated'],
    });
    expect(updated.data.description).toBe('Updated Invoice');
    expect(calls[4]?.method).toBe('PUT');
    expect(calls[4]?.url).toBe('https://test-api.kashier.io/v2/payment-link/PL-1000000001');
    expect(calls[4]?.body).toEqual({
      paymentLink: {
        description: 'Updated Invoice',
        totalAmount: 55,
        customer: { name: 'Jane Updated', phoneNumber: '01000000000' },
        paymentType: 'professional',
        state: 'submitted',
        isManualCapture: true,
        labels: ['updated'],
      },
    });

    // 6. delete
    const deleted = await client.paymentLinks.delete('PL-1000000001');
    expect(deleted.message).toBe('Payment link deleted');
    expect(calls[5]?.method).toBe('DELETE');
    expect(calls[5]?.url).toBe('https://test-api.kashier.io/v2/payment-link/PL-1000000001');

    // 7. share
    const shared = await client.paymentLinks.share({
      operation: 'email',
      urlIdentifier: '  PL-1000000001  ',
      key: '  jane@example.com  ',
    });
    expect(shared.message).toBe('Payment link shared');
    expect(calls[6]?.url).toBe('https://test-api.kashier.io/v2/payment-link/share');
    expect(calls[6]?.body).toEqual({
      operation: 'email',
      urlIdentifier: 'PL-1000000001',
      key: 'jane@example.com',
    });

    // 8. reshare
    const reshared = await client.paymentLinks.reshare({
      paymentLinkIds: ['  PL-1000000001  ', 'PL-1000000002'],
    });
    expect(reshared.message).toBe('Payment links re-shared');
    expect(calls[7]?.url).toBe('https://test-api.kashier.io/v2/payment-link/re-share');
    expect(calls[7]?.body).toEqual({
      paymentLinkIds: ['PL-1000000001', 'PL-1000000002'],
    });

    // 9. getStatistics
    const stats = await client.paymentLinks.getStatistics({
      currency: 'EGP',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      search: undefined,
    });
    expect(stats.totalCount).toBe(12);
    const statsUrl = new URL(calls[8]?.url ?? '');
    expect(statsUrl.pathname).toBe('/v2/payment-link/statistics');
    expect(statsUrl.searchParams.get('currency')).toBe('EGP');
    expect(statsUrl.searchParams.has('search')).toBe(false);

    // 10. listEvents
    const events = await client.paymentLinks.listEvents('PL-1000000001', { page: 2, limit: 15 });
    expect(events.records).toHaveLength(1);
    const eventsUrl = new URL(calls[9]?.url ?? '');
    expect(eventsUrl.pathname).toBe('/v2/payment-link/PL-1000000001/events');
    expect(eventsUrl.searchParams.get('page')).toBe('2');
    expect(eventsUrl.searchParams.get('limit')).toBe('15');

    // 11. export (POST with whitelisted filter query params, no body)
    const exported = await client.paymentLinks.export({
      page: 1,
      limit: 50,
      sortBy: 'creationDate',
      sortType: -1,
      paymentType: 'FIXED_AMOUNT',
      paymentStatus: 'PAID',
      currency: 'EGP',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      endDueDate: '2027-01-01',
      startAmountRange: 0,
      endAmountRange: 1000,
      search: 'PL-',
    });
    expect(exported.message).toBe('Export queued');
    const exportUrl = new URL(calls[10]?.url ?? '');
    expect(calls[10]?.method).toBe('POST');
    expect(exportUrl.pathname).toBe('/v2/payment-link/export');
    expect(exportUrl.searchParams.get('page')).toBe('1');
    expect(exportUrl.searchParams.get('limit')).toBe('50');
    expect(exportUrl.searchParams.get('sortBy')).toBe('creationDate');
    expect(exportUrl.searchParams.get('sortType')).toBe('-1');
    expect(exportUrl.searchParams.get('paymentType')).toBe('FIXED_AMOUNT');
    expect(exportUrl.searchParams.get('paymentStatus')).toBe('PAID');
    expect(exportUrl.searchParams.get('currency')).toBe('EGP');
    expect(exportUrl.searchParams.get('startDate')).toBe('2026-01-01');
    expect(exportUrl.searchParams.get('endDate')).toBe('2026-12-31');
    expect(exportUrl.searchParams.get('endDueDate')).toBe('2027-01-01');
    expect(exportUrl.searchParams.get('startAmountRange')).toBe('0');
    expect(exportUrl.searchParams.get('endAmountRange')).toBe('1000');
    expect(exportUrl.searchParams.get('search')).toBe('PL-');
    expect(calls[10]?.body).toBeUndefined();

    // 12. createAndShare with phoneNumber only (SMS delivery, no emailAddress)
    const smsShared = await client.paymentLinks.createAndShare({
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'Jane Doe', phoneNumber: ' 01000000000 ' },
      description: 'SMS Invoice',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
    });
    expect(smsShared.data.paymentLinkId).toBe('PL-1000000001');
    expect((calls[11]?.body as Record<string, unknown> | undefined)?.customer).toEqual({
      name: 'Jane Doe',
      phoneNumber: '01000000000',
    });

    // Every single one of the 12 calls uses raw secretKey auth and zero Idempotency-Key
    expect(calls).toHaveLength(12);
    for (const call of calls) {
      expect(call.headers.get('authorization')).toBe(TEST_SECRET);
      expect(call.headers.get('authorization')).not.toMatch(/^Bearer /i);
      expect(call.headers.has('api-key')).toBe(false);
      expect(call.headers.has('idempotency-key')).toBe(false);
    }
  });

  it('handles HTTP 204 No Content on delete() and routes live mode to api.kashier.io', async () => {
    const { fetch, calls } = createMockFetch(() => new Response(null, { status: 204 }));
    const liveClient = new Kashier({
      merchantId: 'MID-LIVE-1',
      secretKey: LIVE_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'live',
      fetch,
    });

    const result = await liveClient.paymentLinks.delete('PL-LIVE-1');
    expect(result).toEqual({});
    expect(calls[0]?.url).toBe('https://api.kashier.io/v2/payment-link/PL-LIVE-1');
    expect(calls[0]?.headers.get('authorization')).toBe(LIVE_SECRET);
  });

  it('enforces 0 default retries on all POST/PUT/DELETE mutations, honors explicit options.maxRetries > 0, and inherits GET retries', async () => {
    const baseCreate = {
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'John', emailAddress: 'john@example.com' },
      description: 'Test',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
    } as const;

    // All 7 mutations default to 0 retries even when client maxRetries is 2
    const mutationRunners: Array<(client: Kashier) => Promise<unknown>> = [
      (c) => c.paymentLinks.create(baseCreate),
      (c) => c.paymentLinks.createAndShare(baseCreate),
      (c) => c.paymentLinks.update('PL-1', { description: 'New' }),
      (c) => c.paymentLinks.delete('PL-1'),
      (c) => c.paymentLinks.share({ operation: 'sms', urlIdentifier: 'PL-1', key: '01000000000' }),
      (c) => c.paymentLinks.reshare({ paymentLinkIds: ['PL-1'] }),
      (c) => c.paymentLinks.export({ currency: 'EGP' }),
    ];

    for (const run of mutationRunners) {
      const { fetch, calls } = createMockFetch(() => jsonResponse({ message: 'Transient' }, 503));
      const client = new Kashier({
        merchantId: 'MID-RETRY',
        secretKey: TEST_SECRET,
        paymentApiKey: PAY_API_KEY,
        mode: 'test',
        maxRetries: 2,
        fetch,
      });

      await expect(run(client)).rejects.toBeInstanceOf(KashierServerError);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.headers.has('idempotency-key')).toBe(false);
    }

    // Explicit options.maxRetries > 0 retries a mutation
    {
      let attempt = 0;
      const { fetch, calls } = createMockFetch(() => {
        attempt++;
        if (attempt === 1) {
          return jsonResponse({ message: 'Temporary' }, 503);
        }
        return jsonResponse({ message: 'Shared' }, 200);
      });
      const client = new Kashier({
        merchantId: 'MID-RETRY',
        secretKey: TEST_SECRET,
        paymentApiKey: PAY_API_KEY,
        mode: 'test',
        maxRetries: 0,
        fetch,
      });

      const res = await client.paymentLinks.share(
        { operation: 'email', urlIdentifier: 'PL-1', key: 'a@b.com' },
        { maxRetries: 1 },
      );
      expect(res.message).toBe('Shared');
      expect(calls).toHaveLength(2);
    }

    // All 4 GET reads inherit safe GET retries
    const readRunners: Array<(client: Kashier) => Promise<unknown>> = [
      (c) => c.paymentLinks.list(),
      (c) => c.paymentLinks.get('PL-1'),
      (c) => c.paymentLinks.getStatistics(),
      (c) => c.paymentLinks.listEvents('PL-1'),
    ];

    for (const run of readRunners) {
      let attempt = 0;
      const { fetch, calls } = createMockFetch(() => {
        attempt++;
        if (attempt === 1) {
          return jsonResponse({ message: 'Transient' }, 503);
        }
        return jsonResponse({ data: [], records: [], totalCount: 0 }, 200);
      });
      const client = new Kashier({
        merchantId: 'MID-RETRY',
        secretKey: TEST_SECRET,
        paymentApiKey: PAY_API_KEY,
        mode: 'test',
        maxRetries: 1,
        fetch,
      });

      await run(client);
      expect(calls).toHaveLength(2);
    }
  });

  it('protects SDK-managed Authorization header from caller overrides and honors RequestOptions signal/headers', async () => {
    const { fetch, calls } = createMockFetch(() =>
      jsonResponse({ data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } }),
    );
    const client = new Kashier({
      merchantId: 'MID-HDR',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    await client.paymentLinks.list(undefined, {
      headers: {
        Authorization: 'Bearer attacker_override',
        'api-key': 'attacker_key',
        'X-Custom-Trace': 'trace-42',
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.get('authorization')).toBe(TEST_SECRET);
    expect(calls[0]?.headers.has('api-key')).toBe(false);
    expect(calls[0]?.headers.get('x-custom-trace')).toBe('trace-42');

    // Aborted signal surfaces KashierTimeoutError
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.paymentLinks.get('PL-1', { signal: controller.signal }),
    ).rejects.toBeInstanceOf(KashierTimeoutError);
  });

  it('rejects invalid inputs pre-flight with KashierConfigError before calling fetch and never echoes PII/secrets', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({}));
    const client = new Kashier({
      merchantId: 'MID-VAL',
      secretKey: TEST_SECRET,
      paymentApiKey: PAY_API_KEY,
      mode: 'test',
      fetch,
    });

    const secretPii = 'ksk_test_sensitive_pii_never_echo';
    const validCreate = {
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'Jane', emailAddress: 'jane@example.com' },
      description: 'Valid',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
    };

    const invalidCalls: Array<() => Promise<unknown>> = [
      // create / createAndShare invalid inputs
      () => client.paymentLinks.create(null as never),
      () => client.paymentLinks.create({ ...validCreate, totalAmount: 0 }),
      () => client.paymentLinks.create({ ...validCreate, totalAmount: -5 }),
      () => client.paymentLinks.create({ ...validCreate, totalAmount: Number.NaN }),
      () => client.paymentLinks.create({ ...validCreate, currency: '   ' }),
      () => client.paymentLinks.create({ ...validCreate, customer: null as never }),
      () => client.paymentLinks.create({ ...validCreate, description: 123 as never }),
      () => client.paymentLinks.create({ ...validCreate, paymentType: '' }),
      () => client.paymentLinks.create({ ...validCreate, state: '  ' }),
      () => client.paymentLinks.create({ ...validCreate, isManualCapture: 'yes' as never }),
      () => client.paymentLinks.create({ ...validCreate, isSuspendedPayment: 'no' as never }),
      () => client.paymentLinks.create({ ...validCreate, dueDate: 'not-a-date' }),
      () => client.paymentLinks.create({ ...validCreate, dueDate: new Date('invalid') }),
      () =>
        client.paymentLinks.create({
          ...validCreate,
          invoiceItems: [{ description: 'A', unitPrice: 10, quantity: 1, subTotal: 10 }],
          items: [{ description: 'B', unitPrice: 10, quantity: 1, subTotal: 10 }],
        }),
      () =>
        client.paymentLinks.create({
          ...validCreate,
          invoiceItems: [{ description: '   ', unitPrice: 10, quantity: 1, subTotal: 10 }],
        }),
      () =>
        client.paymentLinks.create({
          ...validCreate,
          invoiceItems: [{ description: 'A', unitPrice: -1, quantity: 1, subTotal: 10 }],
        }),
      () =>
        client.paymentLinks.create({
          ...validCreate,
          extraFees: [{ name: '', flatFee: 5 }],
        }),
      () =>
        client.paymentLinks.create({
          ...validCreate,
          labels: ['valid', '   '],
        }),
      () =>
        client.paymentLinks.createAndShare({
          ...validCreate,
          customer: { name: 'No Contact' },
        }),
      // Path traversal / invalid paymentLinkId
      () => client.paymentLinks.get(''),
      () => client.paymentLinks.get('   '),
      () => client.paymentLinks.get('.'),
      () => client.paymentLinks.get('..'),
      () => client.paymentLinks.get(`../admin/${secretPii}`),
      () => client.paymentLinks.get('id\\slash'),
      () => client.paymentLinks.get(`id\u0000${secretPii}`),
      () => client.paymentLinks.delete('../evil'),
      () => client.paymentLinks.listEvents('..'),
      // update invalid inputs
      () => client.paymentLinks.update('PL-1', {}),
      () => client.paymentLinks.update('PL-1', { description: undefined }),
      () => client.paymentLinks.list({ startAmountRange: 1e-7 }),
      () => client.paymentLinks.list({ endAmountRange: 1e21 }),
      () =>
        client.paymentLinks.update('PL-1', {
          invoiceItems: [{ description: 'A', unitPrice: 10, quantity: 1, subTotal: 10 }],
          items: [{ description: 'B', unitPrice: 10, quantity: 1, subTotal: 10 }],
        }),
      // share / reshare invalid inputs
      () =>
        client.paymentLinks.share({
          operation: 'whatsapp' as never,
          urlIdentifier: 'PL-1',
          key: secretPii,
        }),
      () =>
        client.paymentLinks.share({
          operation: 'email',
          urlIdentifier: '   ',
          key: 'a@b.com',
        }),
      () =>
        client.paymentLinks.share({
          operation: 'sms',
          urlIdentifier: 'PL-1',
          key: '   ',
        }),
      () => client.paymentLinks.reshare({ paymentLinkIds: [] }),
      () => client.paymentLinks.reshare({ paymentLinkIds: ['PL-1', '   '] }),
      // list / statistics / events / export invalid query params
      () => client.paymentLinks.list({ page: 0 }),
      () => client.paymentLinks.list({ limit: -1 }),
      () =>
        client.paymentLinks.list({
          startDate: '2026-12-31',
          endDate: '2026-01-01',
        }),
      () =>
        client.paymentLinks.list({
          startDueDate: '2026-12-31',
          endDueDate: '2026-01-01',
        }),
      () =>
        client.paymentLinks.list({
          startAmountRange: 500,
          endAmountRange: 100,
        }),
      () =>
        client.paymentLinks.list({
          startAmountRange: '-10',
        }),
      () =>
        client.paymentLinks.list({
          endAmountRange: `abc-${secretPii}`,
        }),
      () =>
        client.paymentLinks.getStatistics({
          startDate: '2026-12-31',
          endDate: '2026-01-01',
        }),
      () => client.paymentLinks.listEvents('PL-1', { page: 0 }),
      () => client.paymentLinks.export({ sortType: 2 as never }),
      () =>
        client.paymentLinks.export({
          startAmountRange: 200,
          endAmountRange: 50,
        }),
    ];

    for (const run of invalidCalls) {
      let caught: unknown;
      try {
        await run();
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
        body: { messages: { en: `Bad link with ${TEST_SECRET}`, ar: 'خطأ' } },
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
        body: { error: { explanation: `Duplicate link ${TEST_SECRET}`, cause: 'CONFLICT' } },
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
        await client.paymentLinks.create({
          totalAmount: 100,
          currency: 'EGP',
          customer: { name: 'Test' },
          description: 'Test link',
          paymentType: 'simple',
          state: 'submitted',
          isManualCapture: false,
        });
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

    // Network failure redaction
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
      await netClient.paymentLinks.list();
    } catch (err) {
      netErr = err;
    }
    expect(netErr).toBeInstanceOf(KashierNetworkError);
    expect((netErr as Error).message).not.toContain(TEST_SECRET);
    expect(JSON.stringify((netErr as KashierNetworkError).toJSON())).not.toContain(TEST_SECRET);
    expect(JSON.stringify(errorEvents[0])).not.toContain(TEST_SECRET);
  });
});
