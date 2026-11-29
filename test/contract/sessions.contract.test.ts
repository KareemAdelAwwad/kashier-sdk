import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type ChargeCurrency,
  type CreatePaymentSessionParams,
  Kashier,
  KashierConfigError,
  KashierServerError,
  type PaymentSession,
  type SessionAgreementBase,
  type SessionInteractionSource,
  type SessionSaveCardMode,
  type SessionType,
} from '../../src/index';

interface FixtureCase {
  id: string;
  method: string;
  host: string;
  path: string;
  auth: string;
  requestBody: Record<string, unknown>;
  httpStatus: number;
  outcome: 'ok' | 'api_error';
  responseHeaders: Record<string, string>;
  responseBody: Record<string, unknown>;
}

interface FixtureDocument {
  id: string;
  cases: FixtureCase[];
}

const FIXTURES_DIR = resolve(process.cwd(), 'test/contract/fixtures');

function loadFixture(fileName: string): FixtureDocument {
  return JSON.parse(readFileSync(resolve(FIXTURES_DIR, fileName), 'utf8')) as FixtureDocument;
}

function findCase(doc: FixtureDocument, caseId: string): FixtureCase {
  const found = doc.cases.find((entry) => entry.id === caseId);
  if (found === undefined) {
    throw new Error(`Fixture case '${caseId}' not found in ${doc.id}.`);
  }
  return found;
}

describe('Payment Sessions v3 offline contract fidelity (OQ-1 & OQ-3 fixtures)', () => {
  const oq1 = loadFixture('oq-1-connected-account.json');
  const oq3 = loadFixture('oq-3-session-fields.json');

  it('replays OQ-1 string connectedAccount fixture with exact wire serialization, dual-header auth, no Idempotency-Key, and numeric paymentParams.amount', async () => {
    const fixtureCase = findCase(oq1, 'oq1-connected-account-string');
    const captured: Array<{ url: string; method: string; headers: Headers; body: unknown }> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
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
    }) as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: String(fixtureCase.requestBody.merchantId),
      secretKey: 'ksk_test_contract_oq1_secret',
      paymentApiKey: 'contract-oq1-payment-api-key',
      mode: 'test',
      fetch: mockFetch,
    });

    const session: PaymentSession = await client.sessions.create({
      amount: String(fixtureCase.requestBody.amount),
      currency: fixtureCase.requestBody.currency as ChargeCurrency,
      order: String(fixtureCase.requestBody.order),
      expireAt: String(fixtureCase.requestBody.expireAt),
      merchantRedirect: String(fixtureCase.requestBody.merchantRedirect),
      type: fixtureCase.requestBody.type as SessionType,
      customer: fixtureCase.requestBody.customer as { email?: string; reference?: string },
      connectedAccount: String(fixtureCase.requestBody.connectedAccount),
    });

    expect(captured).toHaveLength(1);
    const req = captured[0];
    expect(req?.method).toBe(fixtureCase.method);
    expect(req?.url).toBe(`https://test-api.kashier.io${fixtureCase.path}`);
    expect(req?.headers.get('authorization')).toBe('ksk_test_contract_oq1_secret');
    expect(req?.headers.get('api-key')).toBe('contract-oq1-payment-api-key');
    expect(req?.headers.has('idempotency-key')).toBe(false);
    expect(req?.body).toEqual({
      ...fixtureCase.requestBody,
      display: 'en',
    });

    expect(session).toEqual(fixtureCase.responseBody);
    expect(typeof session.paymentParams.amount).toBe('number');
    expect(session.paymentParams.amount).toBe(10);
    expect(session.paymentParams.connectedAccount).toBe('MID-TEST-REDACTED');
    expect(session.status).toBe('CREATED');
  });

  it('enforces 0 retries on POST /v3/payment/sessions for the OQ-1 payload even when maxRetries is configured', async () => {
    const fixtureCase = findCase(oq1, 'oq1-connected-account-string');
    let attempts = 0;

    const mockFetch = (async () => {
      attempts += 1;
      return new Response(JSON.stringify({ message: 'Service temporarily unavailable' }), {
        status: 503,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }) as unknown as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: String(fixtureCase.requestBody.merchantId),
      secretKey: 'ksk_test_contract_oq1_retry_secret',
      paymentApiKey: 'contract-oq1-retry-payment-api-key',
      mode: 'test',
      maxRetries: 2,
      fetch: mockFetch,
    });

    await expect(
      client.sessions.create({
        amount: String(fixtureCase.requestBody.amount),
        currency: fixtureCase.requestBody.currency as ChargeCurrency,
        order: String(fixtureCase.requestBody.order),
        expireAt: String(fixtureCase.requestBody.expireAt),
        merchantRedirect: String(fixtureCase.requestBody.merchantRedirect),
        type: fixtureCase.requestBody.type as SessionType,
        customer: fixtureCase.requestBody.customer as { email?: string; reference?: string },
        connectedAccount: String(fixtureCase.requestBody.connectedAccount),
      }),
    ).rejects.toBeInstanceOf(KashierServerError);

    expect(attempts).toBe(1);
  });

  it('replays OQ-3 external raw-redirect and recurring-with-order fixtures with raw-faithful PaymentSession responses', async () => {
    const externalCase = findCase(oq3, 'oq3-session-external-raw-redirect');
    const recurringCase = findCase(oq3, 'oq3-session-recurring-with-order');

    for (const fixtureCase of [externalCase, recurringCase]) {
      const captured: Array<{ url: string; method: string; headers: Headers; body: unknown }> = [];
      const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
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
      }) as typeof globalThis.fetch;

      const client = new Kashier({
        merchantId: String(fixtureCase.requestBody.merchantId),
        secretKey: 'ksk_test_contract_oq3_secret',
        paymentApiKey: 'contract-oq3-payment-api-key',
        mode: 'test',
        maxRetries: 2,
        fetch: mockFetch,
      });

      const params: CreatePaymentSessionParams = {
        amount: String(fixtureCase.requestBody.amount),
        currency: fixtureCase.requestBody.currency as ChargeCurrency,
        order: String(fixtureCase.requestBody.order),
        expireAt: String(fixtureCase.requestBody.expireAt),
        merchantRedirect: String(fixtureCase.requestBody.merchantRedirect),
        type: fixtureCase.requestBody.type as SessionType,
        customer: fixtureCase.requestBody.customer as { email?: string; reference?: string },
        saveCard: fixtureCase.requestBody.saveCard as SessionSaveCardMode | undefined,
        interactionSource: fixtureCase.requestBody.interactionSource as
          | SessionInteractionSource
          | undefined,
        agreement: fixtureCase.requestBody.agreement as SessionAgreementBase | undefined,
      };

      const session = await client.sessions.create(params);

      expect(captured).toHaveLength(1);
      expect(captured[0]?.method).toBe('POST');
      expect(captured[0]?.url).toBe('https://test-api.kashier.io/v3/payment/sessions');
      expect(captured[0]?.headers.get('authorization')).toBe('ksk_test_contract_oq3_secret');
      expect(captured[0]?.headers.get('api-key')).toBe('contract-oq3-payment-api-key');
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(captured[0]?.body).toEqual({
        ...fixtureCase.requestBody,
        display: 'en',
      });

      expect(session).toEqual(fixtureCase.responseBody);
      expect(session.paymentParams.amount).toBe(10);
      expect(session.sessionUrl).toMatch(/^https:\/\/payments\.kashier\.io\/session\//);
    }
  });

  it('catches OQ-1 and OQ-3 HTTP 400 wire traps pre-flight with KashierConfigError (zero HTTP calls)', async () => {
    const objectConnectedAccount = findCase(oq1, 'oq1-connected-account-object');
    const missingCustomer = findCase(oq3, 'oq3-session-no-customer-one-time-raw-redirect');
    const encodedRedirect = findCase(oq3, 'oq3-session-one-time-encoded-redirect');

    let fetchCount = 0;
    const mockFetch = (async () => {
      fetchCount += 1;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: 'MID-TEST-REDACTED',
      secretKey: 'ksk_test_contract_guard_secret',
      paymentApiKey: 'contract-guard-pay-key',
      mode: 'test',
      fetch: mockFetch,
    });

    for (const badCase of [objectConnectedAccount, missingCustomer, encodedRedirect]) {
      const { merchantId: _ignored, ...paramsWithoutMerchantId } = badCase.requestBody;
      await expect(
        client.sessions.create(paramsWithoutMerchantId as unknown as CreatePaymentSessionParams),
        `Expected pre-flight KashierConfigError for fixture case ${badCase.id}`,
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    expect(fetchCount).toBe(0);
  });
});
