import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type ChargeCurrency,
  type CreatePaymentSessionBaseParams,
  type CreatePaymentSessionParams,
  type DisplayCurrencyCode,
  isKashierIframeMessage,
  isNotApplicableSentinel,
  KASHIER_CHECKOUT_ORIGIN,
  Kashier,
  KashierApiError,
  KashierConfigError,
  type KashierIframeMessage,
  KashierServerError,
  KashierTimeoutError,
  normalizeSentinel,
  type PaymentSession,
  type PaymentSessionDetails,
  type PaymentSessionListResponse,
  SESSION_STATUSES,
  type SessionAgreementBase,
  type SessionStatus,
} from '../../src/index';

interface CapturedRequest {
  url: string;
  method: string;
  headers: Headers;
  rawBody: string | undefined;
  jsonBody: Record<string, unknown> | undefined;
}

function createMockFetch(
  handler: (req: CapturedRequest, callIndex: number) => Response | Promise<Response>,
): {
  fetch: typeof globalThis.fetch;
  calls: CapturedRequest[];
} {
  const calls: CapturedRequest[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rawBody = typeof init?.body === 'string' ? init.body : undefined;
    const captured: CapturedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      rawBody,
      jsonBody:
        rawBody !== undefined ? (JSON.parse(rawBody) as Record<string, unknown>) : undefined,
    };
    calls.push(captured);
    return handler(captured, calls.length - 1);
  }) as typeof globalThis.fetch;

  return { fetch, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function buildSampleSession(overrides: Partial<PaymentSession> = {}): PaymentSession {
  return {
    _id: '6b0c6bd3845088f64f137c36',
    sessionUrl: 'https://payments.kashier.io/session/6b0c6bd3845088f64f137c36?mode=test',
    status: 'CREATED',
    merchantId: 'MID-TEST-001',
    expireAt: '2026-12-01T12:00:00.000Z',
    failureAttempts: 0,
    capturedAmount: 0,
    refundedAmount: 0,
    paymentParams: {
      amount: 100,
      originalAmount: 100,
      currency: 'EGP',
      order: 'ORD-100',
      merchantRedirect: 'https://merchant.example.com/callback',
      display: 'en',
      type: 'one-time',
    },
    history: [{ status: 'CREATED', date: '2026-11-29T18:00:00.000Z' }],
    webhookNotifications: [],
    createdAt: '2026-11-29T18:00:00.000Z',
    updatedAt: '2026-11-29T18:00:00.000Z',
    ...overrides,
  };
}

function buildSampleDetails(
  status: SessionStatus,
  overrides: Partial<PaymentSessionDetails> = {},
): PaymentSessionDetails {
  return {
    sessionId: 'sess-status-1',
    status,
    createdAt: '2026-11-29T18:00:00.000Z',
    updatedAt: '2026-11-29T18:05:00.000Z',
    merchantId: 'MID-TEST-001',
    merchantOrderId: 'ORD-STATUS-1',
    amount: '150.00',
    currency: 'EGP',
    method: 'NA',
    orderId: 'NA',
    paymentChannel: 'NA',
    rfsDate: 'NA',
    lastTransactionType: 'NA',
    issuerAuthorizationCode: 'NA',
    customer: { email: 'buyer@example.com', reference: 'cust-1' },
    history: [{ status, date: '2026-11-29T18:05:00.000Z' }],
    ...overrides,
  };
}

const VALID_BASE_PARAMS: CreatePaymentSessionParams = {
  amount: '100.00',
  currency: 'EGP',
  order: 'ORD-100',
  expireAt: '2026-12-01T12:00:00.000Z',
  merchantRedirect: 'https://merchant.example.com/callback',
  customer: { email: 'buyer@example.com', reference: 'cust-1' },
};

describe('client.sessions.create', () => {
  it('sends POST /v3/payment/sessions with defaults, injected merchantId, dual headers, and no Idempotency-Key', async () => {
    const sample = buildSampleSession({
      paymentParams: {
        amount: '100.00',
        currency: 'EGP',
        order: 'ORD-100',
        merchantRedirect: 'https://merchant.example.com/callback',
      },
    });
    const { fetch, calls } = createMockFetch(() => jsonResponse(sample));
    const client = new Kashier({
      merchantId: 'MID-TEST-001',
      secretKey: 'ksk_test_secret_001',
      paymentApiKey: 'pay-api-key-001',
      mode: 'test',
      fetch,
    });

    const session = await client.sessions.create(VALID_BASE_PARAMS);

    expect(session).toEqual(sample);
    expect(calls).toHaveLength(1);
    const req = calls[0] as CapturedRequest;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('https://test-api.kashier.io/v3/payment/sessions');
    expect(req.headers.get('authorization')).toBe('ksk_test_secret_001');
    expect(req.headers.get('api-key')).toBe('pay-api-key-001');
    expect(req.headers.get('content-type')).toBe('application/json');
    expect(req.headers.has('idempotency-key')).toBe(false);
    expect(req.jsonBody).toEqual({
      merchantId: 'MID-TEST-001',
      amount: '100.00',
      currency: 'EGP',
      order: 'ORD-100',
      expireAt: '2026-12-01T12:00:00.000Z',
      merchantRedirect: 'https://merchant.example.com/callback',
      customer: { email: 'buyer@example.com', reference: 'cust-1' },
      type: 'one-time',
      display: 'en',
    });
  });

  it('serializes Date expireAt, array allowedMethods, redirectMethod: null, display currency, and strips runtime undefined keys', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-TEST-002',
      secretKey: 'ksk_test_secret_002',
      paymentApiKey: 'pay-api-key-002',
      mode: 'test',
      fetch,
    });

    const expireDate = new Date('2026-12-15T09:30:00.000Z');
    await client.sessions.create({
      amount: '250.50',
      currency: 'USD',
      order: 'ORD-250',
      expireAt: expireDate,
      merchantRedirect: 'http://localhost:3000/checkout/return?step=done',
      customer: { email: 'buyer@example.com', reference: undefined },
      type: 'external',
      display: 'ar',
      maxFailureAttempts: 3,
      paymentType: 'credit',
      allowedMethods: ['card', 'wallet', 'bnpl[valu]', 'bank_installments[nbe]'],
      defaultMethod: 'bnpl,valu',
      serverWebhook: 'https://merchant.example.com/webhooks/kashier',
      redirectMethod: null,
      failureRedirect: true,
      connectedAccount: 'MID-SUB-999',
      metaData: { orderTag: 'vip', displayNotes: { note: 'Express' } },
      description: 'Order #250',
      brandColor: '#112233',
      iframeBackgroundColor: '#ffffff',
      currencyConversionDefault: 'SAR',
      manualCapture: true,
      notes: undefined,
      saveCard: undefined,
      retrieveSavedCard: undefined,
      enable3DS: undefined,
      interactionSource: undefined,
      agreement: undefined,
    });

    expect(calls).toHaveLength(1);
    const body = calls[0]?.jsonBody as Record<string, unknown>;
    expect(body).toEqual({
      merchantId: 'MID-TEST-002',
      amount: '250.50',
      currency: 'USD',
      order: 'ORD-250',
      expireAt: '2026-12-15T09:30:00.000Z',
      merchantRedirect: 'http://localhost:3000/checkout/return?step=done',
      customer: { email: 'buyer@example.com' },
      type: 'external',
      display: 'ar',
      maxFailureAttempts: 3,
      paymentType: 'credit',
      allowedMethods: 'card,wallet,bnpl[valu],bank_installments[nbe]',
      defaultMethod: 'bnpl,valu',
      serverWebhook: 'https://merchant.example.com/webhooks/kashier',
      redirectMethod: null,
      failureRedirect: true,
      connectedAccount: 'MID-SUB-999',
      metaData: { orderTag: 'vip', displayNotes: { note: 'Express' } },
      description: 'Order #250',
      brandColor: '#112233',
      iframeBackgroundColor: '#ffffff',
      currencyConversionDefault: 'SAR',
      manualCapture: true,
    });
    expect('redirectMethod' in body).toBe(true);
    expect(body.redirectMethod).toBeNull();
    expect('notes' in body).toBe(false);
    expect('saveCard' in body).toBe(false);
    expect('reference' in (body.customer as Record<string, unknown>)).toBe(false);
  });

  it('passes string allowedMethods and E05 recurring consent fields verbatim with generic agreement extension', async () => {
    interface ExtendedRecurringAgreement extends SessionAgreementBase {
      amountVariability: 'FIXED' | 'VARIABLE';
      paymentFrequency: 'MONTHLY';
      numberOfPayments: number;
    }

    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-E05-001',
      secretKey: 'ksk_test_secret_e05',
      paymentApiKey: 'pay-api-key-e05',
      mode: 'test',
      fetch,
    });

    await client.sessions.create<ExtendedRecurringAgreement>({
      amount: '49.99',
      currency: 'EUR',
      order: 'SUB-001',
      expireAt: '2026-12-20T00:00:00+02:00',
      merchantRedirect: 'https://merchant.example.com/sub/return',
      customer: { reference: 'sub-cust-42' },
      allowedMethods: 'card,wallet',
      redirectMethod: 'post',
      saveCard: 'forced',
      retrieveSavedCard: true,
      enable3DS: true,
      interactionSource: 'RECURRING',
      notes: 'Monthly SaaS plan',
      agreement: {
        type: 'RECURRING',
        amountVariability: 'FIXED',
        paymentFrequency: 'MONTHLY',
        numberOfPayments: 12,
      },
    });

    const body = calls[0]?.jsonBody as Record<string, unknown>;
    expect(body.allowedMethods).toBe('card,wallet');
    expect(body.redirectMethod).toBe('post');
    expect(body.customer).toEqual({ reference: 'sub-cust-42' });
    expect(body.saveCard).toBe('forced');
    expect(body.retrieveSavedCard).toBe(true);
    expect(body.enable3DS).toBe(true);
    expect(body.interactionSource).toBe('RECURRING');
    expect(body.notes).toBe('Monthly SaaS plan');
    expect(body.agreement).toEqual({
      type: 'RECURRING',
      amountVariability: 'FIXED',
      paymentFrequency: 'MONTHLY',
      numberOfPayments: 12,
    });
  });

  it('unconditionally injects owning merchantId even if a JS caller attempts to spoof it', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-REAL-OWNER',
      secretKey: 'ksk_test_secret_owner',
      paymentApiKey: 'pay-api-key-owner',
      mode: 'test',
      fetch,
    });

    const spoofed = {
      ...VALID_BASE_PARAMS,
      merchantId: 'MID-SPOOFED-OTHER-TENANT',
    };
    await client.sessions.create(spoofed as CreatePaymentSessionParams);

    expect(calls[0]?.jsonBody?.merchantId).toBe('MID-REAL-OWNER');
  });

  it('uses 0 retries by default on POST /v3/payment/sessions even when client maxRetries > 0', async () => {
    const { fetch, calls } = createMockFetch(() =>
      jsonResponse({ message: 'Transient upstream failure' }, 503),
    );
    const client = new Kashier({
      merchantId: 'MID-RETRY-001',
      secretKey: 'ksk_test_secret_retry',
      paymentApiKey: 'pay-api-key-retry',
      mode: 'test',
      maxRetries: 3,
      fetch,
    });

    await expect(client.sessions.create(VALID_BASE_PARAMS)).rejects.toBeInstanceOf(
      KashierServerError,
    );
    expect(calls).toHaveLength(1);
  });

  it('rejects all invalid create inputs pre-flight with KashierConfigError before issuing HTTP requests', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-GUARD-001',
      secretKey: 'ksk_test_secret_guard',
      paymentApiKey: 'pay-api-key-guard',
      mode: 'test',
      fetch,
    });

    const invalidInputs: Array<{ label: string; input: unknown }> = [
      { label: 'null params', input: null },
      { label: 'array params', input: [] },
      { label: 'blank amount', input: { ...VALID_BASE_PARAMS, amount: '   ' } },
      { label: 'numeric amount', input: { ...VALID_BASE_PARAMS, amount: 100 } },
      { label: 'blank order', input: { ...VALID_BASE_PARAMS, order: '' } },
      { label: 'non-ChargeCurrency SAR', input: { ...VALID_BASE_PARAMS, currency: 'SAR' } },
      { label: 'non-ChargeCurrency AED', input: { ...VALID_BASE_PARAMS, currency: 'AED' } },
      { label: 'blank expireAt', input: { ...VALID_BASE_PARAMS, expireAt: '   ' } },
      { label: 'non-ISO expireAt', input: { ...VALID_BASE_PARAMS, expireAt: 'November 29, 2026' } },
      {
        label: 'invalid calendar expireAt',
        input: { ...VALID_BASE_PARAMS, expireAt: '2026-02-30T10:00:00Z' },
      },
      {
        label: 'out of range hour expireAt',
        input: { ...VALID_BASE_PARAMS, expireAt: '2026-11-29T25:00:00Z' },
      },
      {
        label: 'invalid Date expireAt',
        input: { ...VALID_BASE_PARAMS, expireAt: new Date('bad') },
      },
      { label: 'numeric expireAt', input: { ...VALID_BASE_PARAMS, expireAt: 1795976154219 } },
      {
        label: 'pre-encoded merchantRedirect',
        input: {
          ...VALID_BASE_PARAMS,
          merchantRedirect: 'https%3A%2F%2Fexample.com%2Fcallback',
        },
      },
      {
        label: 'relative merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: '/callback' },
      },
      {
        label: 'ftp merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'ftp://example.com/callback' },
      },
      {
        label: 'javascript merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'javascript:alert(1)' },
      },
      {
        label: 'slashless merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'https:example.com/callback' },
      },
      {
        label: 'backslash-malformed merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'http:\\\\example.com/cb' },
      },
      {
        label: 'empty-host https merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'https://' },
      },
      {
        label: 'invalid-bracket-host merchantRedirect',
        input: { ...VALID_BASE_PARAMS, merchantRedirect: 'https://[bad/cb' },
      },
      {
        label: 'pre-encoded serverWebhook',
        input: { ...VALID_BASE_PARAMS, serverWebhook: 'https%3A%2F%2Fexample.com%2Fhook' },
      },
      {
        label: 'non-http serverWebhook',
        input: { ...VALID_BASE_PARAMS, serverWebhook: 'ftp://example.com/hook' },
      },
      {
        label: 'slashless serverWebhook',
        input: { ...VALID_BASE_PARAMS, serverWebhook: 'https:example.com/hook' },
      },
      {
        label: 'backslash-malformed serverWebhook',
        input: { ...VALID_BASE_PARAMS, serverWebhook: 'http:\\\\example.com/hook' },
      },
      {
        label: 'out-of-range-port serverWebhook',
        input: { ...VALID_BASE_PARAMS, serverWebhook: 'https://example.com:99999/hook' },
      },
      { label: 'missing customer', input: { ...VALID_BASE_PARAMS, customer: undefined } },
      { label: 'null customer', input: { ...VALID_BASE_PARAMS, customer: null } },
      { label: 'array customer', input: { ...VALID_BASE_PARAMS, customer: [] } },
      { label: 'empty customer object', input: { ...VALID_BASE_PARAMS, customer: {} } },
      {
        label: 'blank customer email & reference',
        input: { ...VALID_BASE_PARAMS, customer: { email: '   ', reference: '' } },
      },
      {
        label: 'non-string customer.email',
        input: { ...VALID_BASE_PARAMS, customer: { email: 123 } },
      },
      {
        label: 'connectedAccount object (OQ-1)',
        input: { ...VALID_BASE_PARAMS, connectedAccount: { merchantId: 'MID-SUB' } },
      },
      { label: 'blank connectedAccount', input: { ...VALID_BASE_PARAMS, connectedAccount: '   ' } },
      {
        label: 'blank allowedMethods item',
        input: { ...VALID_BASE_PARAMS, allowedMethods: ['card', '   '] },
      },
      {
        label: 'non-string allowedMethods item',
        input: { ...VALID_BASE_PARAMS, allowedMethods: ['card', 42] },
      },
      { label: 'numeric allowedMethods', input: { ...VALID_BASE_PARAMS, allowedMethods: 123 } },
      { label: 'invalid type', input: { ...VALID_BASE_PARAMS, type: 'recurring' } },
      { label: 'null type', input: { ...VALID_BASE_PARAMS, type: null } },
      { label: 'invalid display', input: { ...VALID_BASE_PARAMS, display: 'fr' } },
      { label: 'null display', input: { ...VALID_BASE_PARAMS, display: null } },
      { label: 'invalid redirectMethod', input: { ...VALID_BASE_PARAMS, redirectMethod: 'put' } },
      { label: 'zero maxFailureAttempts', input: { ...VALID_BASE_PARAMS, maxFailureAttempts: 0 } },
      {
        label: 'negative maxFailureAttempts',
        input: { ...VALID_BASE_PARAMS, maxFailureAttempts: -2 },
      },
      {
        label: 'float maxFailureAttempts',
        input: { ...VALID_BASE_PARAMS, maxFailureAttempts: 1.5 },
      },
      {
        label: 'NaN maxFailureAttempts',
        input: { ...VALID_BASE_PARAMS, maxFailureAttempts: Number.NaN },
      },
    ];

    for (const { label, input } of invalidInputs) {
      await expect(
        client.sessions.create(input as CreatePaymentSessionParams),
        `Expected KashierConfigError for ${label}`,
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    expect(calls).toHaveLength(0);
  });

  it('enforces compile-time separation between ChargeCurrency and DisplayCurrencyCode and omits merchantId', () => {
    expectTypeOf<ChargeCurrency>().toExtend<DisplayCurrencyCode>();
    expectTypeOf<DisplayCurrencyCode>().not.toExtend<ChargeCurrency>();
    expectTypeOf<'merchantId'>().not.toExtend<keyof CreatePaymentSessionBaseParams>();

    const displayCode: DisplayCurrencyCode = 'SAR';
    // @ts-expect-error DisplayCurrencyCode must not be assignable to ChargeCurrency
    const rejectedCharge: ChargeCurrency = displayCode;
    void rejectedCharge;
  });

  it('serializes extended recurring SessionAgreement (including Date expiryDate), strips undefined, and preserves custom <TAgreement> keys', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-REC-001',
      secretKey: 'ksk_test_rec_secret',
      paymentApiKey: 'pay-api-rec',
      mode: 'test',
      fetch,
    });

    await client.sessions.create({
      ...VALID_BASE_PARAMS,
      customer: { email: 'sub@example.com', reference: '  CUST-REC-42  ' },
      saveCard: 'forced',
      retrieveSavedCard: true,
      interactionSource: 'RECURRING',
      agreement: {
        type: 'RECURRING',
        amountVariability: 'VARIABLE',
        paymentFrequency: 'MONTHLY',
        expiryDate: new Date('2027-12-31T23:59:59.000Z'),
        minimumDaysBetweenPayments: 28,
        maximumAmountPerPayment: '500.00',
        numberOfPayments: 12,
        id: '  AGR-123  ',
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.jsonBody).toMatchObject({
      customer: { email: 'sub@example.com', reference: 'CUST-REC-42' },
      saveCard: 'forced',
      retrieveSavedCard: true,
      interactionSource: 'RECURRING',
      agreement: {
        type: 'RECURRING',
        amountVariability: 'VARIABLE',
        paymentFrequency: 'MONTHLY',
        expiryDate: '2027-12-31T23:59:59.000Z',
        minimumDaysBetweenPayments: 28,
        maximumAmountPerPayment: '500.00',
        numberOfPayments: 12,
        id: 'AGR-123',
      },
    });

    // Backward-compatible minimal SessionAgreementBase and custom <TAgreement>
    interface CustomAgreement {
      type: 'UNSCHEDULED';
      customPlanCode: string;
      ignoredOptional?: string | undefined;
    }

    await client.sessions.create<CustomAgreement>({
      ...VALID_BASE_PARAMS,
      customer: { reference: 'CUST-CUSTOM-1' },
      agreement: {
        type: 'UNSCHEDULED',
        customPlanCode: 'ENTERPRISE-V1',
        ignoredOptional: undefined,
      },
    });

    const customAgreementBody = calls[1]?.jsonBody?.agreement as Record<string, unknown>;
    expect(customAgreementBody).toEqual({
      type: 'UNSCHEDULED',
      customPlanCode: 'ENTERPRISE-V1',
    });
    expect('ignoredOptional' in customAgreementBody).toBe(false);

    // Numeric maximumAmountPerPayment serializes as a number on the wire
    await client.sessions.create({
      ...VALID_BASE_PARAMS,
      customer: { reference: 'CUST-NUM-1' },
      agreement: {
        type: 'RECURRING',
        maximumAmountPerPayment: 500,
      },
    });
    expect(
      (calls[2]?.jsonBody?.agreement as Record<string, unknown>)?.maximumAmountPerPayment,
    ).toBe(500);

    // retrieveSavedCard: false without customer.reference still works for one-time sessions
    await client.sessions.create({
      ...VALID_BASE_PARAMS,
      customer: { email: 'onetime@example.com' },
      retrieveSavedCard: false,
      interactionSource: 'ECOMMERCE',
    });
    expect(calls).toHaveLength(4);
  });

  it('rejects card-saving or recurring sessions missing customer.reference and invalid agreement/consent fields pre-flight', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse(buildSampleSession()));
    const client = new Kashier({
      merchantId: 'MID-REC-GUARD',
      secretKey: 'ksk_test_rec_guard',
      paymentApiKey: 'pay-api-rec-guard',
      mode: 'test',
      fetch,
    });

    const invalidCases: Array<{ label: string; input: Record<string, unknown> }> = [
      {
        label: 'saveCard optional without customer.reference',
        input: { ...VALID_BASE_PARAMS, customer: { email: 'a@b.com' }, saveCard: 'optional' },
      },
      {
        label: 'saveCard forced with blank customer.reference',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { email: 'a@b.com', reference: '   ' },
          saveCard: 'forced',
        },
      },
      {
        label: 'retrieveSavedCard true without customer.reference',
        input: { ...VALID_BASE_PARAMS, customer: { email: 'a@b.com' }, retrieveSavedCard: true },
      },
      {
        label: 'interactionSource RECURRING without customer.reference',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { email: 'a@b.com' },
          interactionSource: 'RECURRING',
        },
      },
      {
        label: 'agreement without customer.reference',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { email: 'a@b.com' },
          agreement: { type: 'RECURRING' },
        },
      },
      {
        label: 'invalid saveCard value',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          saveCard: 'always',
        },
      },
      {
        label: 'non-boolean retrieveSavedCard',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          retrieveSavedCard: 'true',
        },
      },
      {
        label: 'invalid interactionSource',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          interactionSource: 'CONTAUTH',
        },
      },
      {
        label: 'non-object agreement',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: 'RECURRING',
        },
      },
      {
        label: 'invalid agreement.type',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'ONE_TIME' },
        },
      },
      {
        label: 'invalid agreement.expiryDate string',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', expiryDate: 'not-a-date' },
        },
      },
      {
        label: 'invalid agreement.expiryDate Date',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', expiryDate: new Date('invalid') },
        },
      },
      {
        label: 'zero agreement.minimumDaysBetweenPayments',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', minimumDaysBetweenPayments: 0 },
        },
      },
      {
        label: 'negative agreement.maximumAmountPerPayment',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', maximumAmountPerPayment: -10 },
        },
      },
      {
        label: 'zero string agreement.maximumAmountPerPayment',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', maximumAmountPerPayment: '0.00' },
        },
      },
      {
        label: 'non-integer agreement.numberOfPayments',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', numberOfPayments: 2.5 },
        },
      },
      {
        label: 'blank agreement.id',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', id: '   ' },
        },
      },
      {
        label: 'blank agreement.amountVariability',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', amountVariability: '  ' },
        },
      },
      {
        label: 'blank agreement.paymentFrequency',
        input: {
          ...VALID_BASE_PARAMS,
          customer: { reference: 'CUST-1' },
          agreement: { type: 'RECURRING', paymentFrequency: '' },
        },
      },
    ];

    for (const { label, input } of invalidCases) {
      await expect(
        client.sessions.create(input as unknown as CreatePaymentSessionParams),
        `Expected KashierConfigError for ${label}`,
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    expect(calls).toHaveLength(0);
  });
});

describe('client.sessions.list', () => {
  it('omits query string when called with no args, undefined values, or unknown keys only', async () => {
    const rawListResponse: PaymentSessionListResponse = {
      data: [buildSampleSession()],
      pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
      message: 'success',
    };
    const { fetch, calls } = createMockFetch(() => jsonResponse(rawListResponse));
    const client = new Kashier({
      merchantId: 'MID-LIST-001',
      secretKey: 'ksk_test_secret_list',
      paymentApiKey: 'pay-api-key-list',
      mode: 'test',
      fetch,
    });

    const res1 = await client.sessions.list();
    const res2 = await client.sessions.list({ page: undefined, limit: undefined });
    const res3 = await client.sessions.list({
      status: 'PAID',
      extraParam: 'should-be-stripped',
    } as Record<string, unknown>);

    expect(res1).toEqual(rawListResponse);
    expect(res2).toEqual(rawListResponse);
    expect(res3).toEqual(rawListResponse);
    expect(calls).toHaveLength(3);

    for (const req of calls) {
      expect(req.method).toBe('GET');
      expect(req.url).toBe('https://test-api.kashier.io/v3/payment/sessions');
      expect(req.headers.get('authorization')).toBe('ksk_test_secret_list');
      expect(req.headers.has('api-key')).toBe(false);
    }
  });

  it('whitelists valid page and limit while stripping unrecognized keys', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({ data: [] }));
    const client = new Kashier({
      merchantId: 'MID-LIST-002',
      secretKey: 'ksk_test_secret_list2',
      paymentApiKey: 'pay-api-key-list2',
      mode: 'test',
      fetch,
    });

    await client.sessions.list({
      page: 2,
      limit: 25,
      status: 'CREATED',
      merchantId: 'IGNORED',
    } as Record<string, unknown>);
    await client.sessions.list({ page: 4 });
    await client.sessions.list({ limit: 10 });

    expect(calls[0]?.url).toBe('https://test-api.kashier.io/v3/payment/sessions?page=2&limit=25');
    expect(calls[1]?.url).toBe('https://test-api.kashier.io/v3/payment/sessions?page=4');
    expect(calls[2]?.url).toBe('https://test-api.kashier.io/v3/payment/sessions?limit=10');
  });

  it('rejects invalid page or limit pre-flight with KashierConfigError', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({ data: [] }));
    const client = new Kashier({
      merchantId: 'MID-LIST-003',
      secretKey: 'ksk_test_secret_list3',
      paymentApiKey: 'pay-api-key-list3',
      mode: 'test',
      fetch,
    });

    const invalidCases: unknown[] = [
      { page: 0 },
      { page: -1 },
      { page: 1.5 },
      { page: Number.NaN },
      { page: '2' },
      { limit: 0 },
      { limit: -5 },
      { limit: 2.2 },
      { limit: Number.POSITIVE_INFINITY },
      null,
      [],
      'invalid',
    ];

    for (const bad of invalidCases) {
      await expect(
        client.sessions.list(bad as { page?: number; limit?: number }),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }
    expect(calls).toHaveLength(0);
  });

  it('applies safe GET retries on transient 503 responses', async () => {
    const { fetch, calls } = createMockFetch((_req, index) => {
      if (index === 0) {
        return jsonResponse({ message: 'Temporarily unavailable' }, 503);
      }
      return jsonResponse({ data: [buildSampleSession()], total: 1 });
    });
    const client = new Kashier({
      merchantId: 'MID-LIST-RETRY',
      secretKey: 'ksk_test_secret_retry',
      paymentApiKey: 'pay-api-key-retry',
      mode: 'test',
      maxRetries: 1,
      fetch,
    });

    const res = await client.sessions.list({ page: 1, limit: 10 });
    expect(res.total).toBe(1);
    expect(calls).toHaveLength(2);
  });
});

describe('client.sessions.getStatus', () => {
  it('URL-encodes sessionId, uses secretKey auth, and unwraps all 14 SessionStatus values with NA sentinels without throwing', async () => {
    expect(SESSION_STATUSES).toEqual([
      'CREATED',
      'OPENED',
      'PENDING',
      'ABANDONED',
      'PAID',
      'FAILED',
      'EXPIRED',
      'AUTHORIZED',
      'REFUNDED',
      'PARTIALLY_REFUNDED',
      'REFUND_PENDING',
      'VOIDED',
      'REVERSED',
      'REJECTED',
    ]);
    expect(Object.isFrozen(SESSION_STATUSES)).toBe(true);

    let statusIndex = 0;
    const { fetch, calls } = createMockFetch(() => {
      const currentStatus = SESSION_STATUSES[statusIndex] as SessionStatus;
      statusIndex += 1;
      return jsonResponse({
        message: 'Success',
        data: buildSampleDetails(currentStatus),
      });
    });

    const client = new Kashier({
      merchantId: 'MID-STATUS-001',
      secretKey: 'ksk_test_secret_status',
      paymentApiKey: 'pay-api-key-status',
      mode: 'test',
      fetch,
    });

    for (const expectedStatus of SESSION_STATUSES) {
      const rawSessionId = `sess/${expectedStatus}?x=1&y=2`;
      const details = await client.sessions.getStatus(rawSessionId);

      expect(details.status).toBe(expectedStatus);
      expect(details.method).toBe('NA');
      expect(details.orderId).toBe('NA');
      expect(details.paymentChannel).toBe('NA');
      expect(details.rfsDate).toBe('NA');
      expect(details.lastTransactionType).toBe('NA');
      expect(details.issuerAuthorizationCode).toBe('NA');

      expect(isNotApplicableSentinel(details.method)).toBe(true);
      expect(normalizeSentinel(details.orderId)).toBeUndefined();
      expect(normalizeSentinel(details.paymentChannel)).toBeUndefined();
      expect(normalizeSentinel(details.rfsDate)).toBeUndefined();
      expect(normalizeSentinel(details.lastTransactionType)).toBeUndefined();
      expect(normalizeSentinel(details.issuerAuthorizationCode)).toBeUndefined();
    }

    expect(calls).toHaveLength(14);
    expect(calls[0]?.method).toBe('GET');
    expect(calls[0]?.url).toBe(
      `https://test-api.kashier.io/v3/payment/sessions/${encodeURIComponent('sess/CREATED?x=1&y=2')}/payment`,
    );
    expect(calls[0]?.headers.get('authorization')).toBe('ksk_test_secret_status');
    expect(calls[0]?.headers.has('api-key')).toBe(false);
  });

  it('rejects blank, non-string, or path-traversal sessionId pre-flight with KashierConfigError', async () => {
    const { fetch, calls } = createMockFetch(() => jsonResponse({ message: 'ok', data: {} }));
    const client = new Kashier({
      merchantId: 'MID-STATUS-GUARD',
      secretKey: 'ksk_test_secret_guard',
      paymentApiKey: 'pay-api-key-guard',
      mode: 'test',
      fetch,
    });

    for (const badId of [
      '',
      '   ',
      '.',
      '..',
      ' . ',
      ' .. ',
      '../admin',
      'sess/../other',
      'sess\\id',
      'sess\u0000id',
      'sess\nid',
      'sess\ud800id',
      null,
      undefined,
      123,
    ]) {
      await expect(client.sessions.getStatus(badId as string)).rejects.toBeInstanceOf(
        KashierConfigError,
      );
    }
    expect(calls).toHaveLength(0);
  });

  it('throws KashierApiError with httpStatus 200 and scrubbed rawBody on malformed 200 envelopes', async () => {
    const legacySecret = 'legacy_unprefixed_secret_do_not_leak_999';
    const paymentKey = 'legacy_payment_api_key_do_not_leak_888';
    const transferKey = 'legacy_transfer_api_key_do_not_leak_777';

    const malformedBodies: unknown[] = [
      null,
      [],
      'plain-string-body',
      {},
      {
        message: 'ok',
        leakedSecret: legacySecret,
        leakedPayKey: paymentKey,
        leakedTransferKey: transferKey,
      },
      { message: 'ok', data: null },
      { message: 'ok', data: [] },
      { message: 'ok', data: `leaked ${legacySecret}, ${paymentKey}, and ${transferKey}` },
    ];

    let idx = 0;
    const { fetch } = createMockFetch(() => {
      const body = malformedBodies[idx];
      idx += 1;
      return jsonResponse(body, 200);
    });

    const client = new Kashier({
      merchantId: 'MID-STATUS-MALFORMED',
      secretKey: legacySecret,
      paymentApiKey: paymentKey,
      transferApiKey: transferKey,
      mode: 'live',
      fetch,
    });

    for (let i = 0; i < malformedBodies.length; i++) {
      let thrown: unknown;
      try {
        await client.sessions.getStatus('sess-bad-200');
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(KashierApiError);
      const apiErr = thrown as KashierApiError;
      expect(apiErr.httpStatus).toBe(200);
      expect(apiErr.endpoint).toBe('GET /v3/payment/sessions/sess-bad-200/payment');
      const serialized = JSON.stringify(apiErr.toJSON());
      expect(serialized).not.toContain(legacySecret);
      expect(serialized).not.toContain(paymentKey);
      expect(serialized).not.toContain(transferKey);
    }
  });

  it('forwards per-request RequestOptions (headers and AbortSignal) across create, list, and getStatus', async () => {
    const { fetch, calls } = createMockFetch((req) =>
      req.url.endsWith('/payment')
        ? jsonResponse({ message: 'Success', data: buildSampleDetails('CREATED') })
        : req.method === 'POST'
          ? jsonResponse(buildSampleSession())
          : jsonResponse({ data: [] }),
    );
    const client = new Kashier({
      merchantId: 'MID-OPTS-001',
      secretKey: 'ksk_test_secret_opts',
      paymentApiKey: 'pay-api-key-opts',
      mode: 'test',
      fetch,
    });

    await client.sessions.create(VALID_BASE_PARAMS, { headers: { 'X-Trace-Id': 'trace-create' } });
    await client.sessions.list({ page: 1 }, { headers: { 'X-Trace-Id': 'trace-list' } });
    await client.sessions.getStatus('sess-opts-1', { headers: { 'X-Trace-Id': 'trace-status' } });

    expect(calls.map((c) => c.headers.get('x-trace-id'))).toEqual([
      'trace-create',
      'trace-list',
      'trace-status',
    ]);

    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    await expect(
      client.sessions.create(VALID_BASE_PARAMS, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(KashierTimeoutError);
    await expect(
      client.sessions.list(undefined, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(KashierTimeoutError);
    await expect(
      client.sessions.getStatus('sess-opts-1', { signal: controller.signal }),
    ).rejects.toBeInstanceOf(KashierTimeoutError);
  });
});

describe('Hosted Checkout iframe postMessage contracts', () => {
  it('exposes the exact KASHIER_CHECKOUT_ORIGIN constant', () => {
    expect(KASHIER_CHECKOUT_ORIGIN).toBe('https://payments.kashier.io');
  });

  it('accepts and narrows all 9 valid KashierIframeMessage variants', () => {
    const validPayloads: unknown[] = [
      { message: 'contentLoaded' },
      { message: 'contentLoaded', params: null },
      { message: 'paymentSuccess' },
      { message: 'paymentSuccess', params: null },
      { message: 'paymentSuccess', params: { orderId: 'ORD-1', paymentStatus: 'SUCCESS' } },
      {
        message: 'urlRedirection',
        params: { redirectUrl: 'https://merchant.example.com/return', redirectMethod: 'get' },
      },
      {
        message: 'urlRedirection',
        params: { redirectUrl: 'https://merchant.example.com/return', redirectMethod: null },
      },
      { message: 'closeIframe' },
      { message: 'closeIframe', params: null },
      { message: 'success', params: { transactionId: 'TX-1' } },
      { message: 'failure', params: { reason: 'DECLINED' } },
      {
        message: 'merchantStoreRedirect',
        params: {
          redirectUrl: 'https://merchant.example.com/done',
          status: 'SUCCESS',
          response: { ok: true },
        },
      },
      { message: 'merchantStoreRedirect', params: {} },
      { message: 'iframeLoaded' },
      { message: 'iframeLoaded', params: 'ready' },
      { message: 'iframeHide' },
      { message: 'iframeHide', params: { closedByUser: true } },
    ];

    for (const payload of validPayloads) {
      expect(isKashierIframeMessage(payload)).toBe(true);
      if (isKashierIframeMessage(payload)) {
        const narrowed: KashierIframeMessage = payload;
        if (narrowed.message === 'urlRedirection') {
          expect(typeof narrowed.params.redirectUrl).toBe('string');
        }
      }
    }
  });

  it('returns false without throwing on invalid or malformed postMessage payloads', () => {
    const invalidPayloads: unknown[] = [
      null,
      undefined,
      'paymentSuccess',
      123,
      true,
      [],
      new Date(),
      {},
      { message: 123 },
      { message: 'unknownEvent' },
      { message: 'urlRedirection' },
      { message: 'urlRedirection', params: null },
      { message: 'urlRedirection', params: [] },
      { message: 'urlRedirection', params: {} },
      { message: 'urlRedirection', params: { redirectUrl: 42 } },
      { message: 'merchantStoreRedirect' },
      { message: 'merchantStoreRedirect', params: null },
      { message: 'merchantStoreRedirect', params: 'https://example.com' },
      { message: 'merchantStoreRedirect', params: [] },
      { message: 'contentLoaded', params: {} },
      { message: 'closeIframe', params: 'now' },
      { message: 'paymentSuccess', params: 'not-an-object' },
      { message: 'success', params: [] },
      { message: 'failure', params: 99 },
    ];

    for (const payload of invalidPayloads) {
      expect(isKashierIframeMessage(payload)).toBe(false);
    }
  });
});
