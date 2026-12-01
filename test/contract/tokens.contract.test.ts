import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createOrderHash,
  createTokenizationHash,
  hmacSha256Hex,
  Kashier,
  KashierNotFoundError,
  KashierValidationError,
  type PaymentWebhookEvent,
} from '../../src/index';

interface FixtureCase {
  id: string;
  method: string;
  host: string;
  path: string;
  auth: string;
  requestQuery?: Record<string, string | number | boolean | undefined> | undefined;
  httpStatus: number;
  outcome: 'ok' | 'api_error';
  errorClass?: string | undefined;
  errorMessage?: string | undefined;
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

describe('Tokens offline contract fidelity (OQ-2 fixtures & E04 webhook handoff)', () => {
  const oq2 = loadFixture('oq-2-cards-auth.json');

  it('replays OQ-2 GET fep/v3/cards/customer fixture with Kashier-Hash only and KashierValidationError normalization', async () => {
    const fixtureCase = findCase(oq2, 'oq2-cards-customer-hash-only');
    const captured: Array<{ url: string; method: string; headers: Headers }> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      captured.push({
        url,
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
      });
      return new Response(JSON.stringify(fixtureCase.responseBody), {
        status: fixtureCase.httpStatus,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }) as typeof globalThis.fetch;

    const merchantId = String(fixtureCase.requestQuery?.merchantId);
    const customerReference = String(fixtureCase.requestQuery?.customerReference);

    const client = new Kashier({
      merchantId,
      secretKey: 'ksk_test_oq2_contract_secret',
      paymentApiKey: 'oq2-contract-payment-api-key',
      mode: 'test',
      fetch: mockFetch,
    });

    const err = await client.tokens.listByCustomer(customerReference).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KashierValidationError);
    expect((err as KashierValidationError).httpStatus).toBe(400);
    expect((err as KashierValidationError).message).toBe(fixtureCase.errorMessage);

    expect(captured).toHaveLength(1);
    const expectedHash = await createTokenizationHash(
      { merchantId, customerReference },
      'oq2-contract-payment-api-key',
    );
    expect(captured[0]?.method).toBe('GET');
    expect(captured[0]?.url).toBe(
      `https://test-fep.kashier.io/v3/cards/customer?merchantId=${merchantId}&customerReference=${customerReference}`,
    );
    expect(captured[0]?.headers.get('kashier-hash')).toBe(expectedHash);
    expect(captured[0]?.headers.has('authorization')).toBe(false);
  });

  it('replays OQ-2 DELETE fep/v3/cards/tokens/{token} fixture with Kashier-Hash only and mandatory merchantId query', async () => {
    const fixtureCase = findCase(oq2, 'oq2-cards-delete-hash-only-with-merchant-id');
    const captured: Array<{ url: string; method: string; headers: Headers }> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      captured.push({
        url,
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
      });
      return new Response(JSON.stringify(fixtureCase.responseBody), {
        status: fixtureCase.httpStatus,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }) as typeof globalThis.fetch;

    const merchantId = String(fixtureCase.requestQuery?.merchantId);
    const customerReference = String(fixtureCase.requestQuery?.customerReference);
    const token = fixtureCase.path.split('/').pop() ?? '';

    const client = new Kashier({
      merchantId,
      secretKey: 'ksk_test_oq2_del_secret',
      paymentApiKey: 'oq2-del-payment-api-key',
      mode: 'test',
      fetch: mockFetch,
    });

    const result = await client.tokens.deleteByCustomer(token, customerReference);
    expect(result).toEqual(fixtureCase.responseBody);
    expect(result.status).toBe('SUCCESS');
    expect(result.response?.token).toBe(token);
    expect(result.response?.merchantId).toBe(merchantId);
    expect(result.response?.customerReference).toBe(customerReference);

    expect(captured).toHaveLength(1);
    const expectedHash = await createTokenizationHash(
      { merchantId, customerReference },
      'oq2-del-payment-api-key',
    );
    expect(captured[0]?.method).toBe('DELETE');
    expect(captured[0]?.url).toBe(
      `https://test-fep.kashier.io/v3/cards/tokens/${token}?merchantId=${merchantId}&customerReference=${customerReference}`,
    );
    expect(captured[0]?.headers.get('kashier-hash')).toBe(expectedHash);
    expect(captured[0]?.headers.has('authorization')).toBe(false);
    expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
  });

  it('pairs E04 PaymentWebhookData tokenization fields directly with client.tokens with zero unsafe casts', async () => {
    const paymentApiKey = 'contract-handoff-payment-api-key';
    const capturedUrls: string[] = [];

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      capturedUrls.push(url);
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          response: {
            paymentMethod: {
              type: 'CARD',
              card: {
                cardToken: 'tok_vaulted_webhook_1',
                cardDataToken: 'data_tok_webhook_1',
                number: '512345******2346',
                agreement: { id: 'AGR-WEBHOOK-1', type: 'RECURRING' },
              },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: 'MID-HANDOFF-1',
      secretKey: 'ksk_test_handoff_secret',
      paymentApiKey,
      mode: 'test',
      fetch: mockFetch,
    });

    const webhookPayload = {
      event: 'pay',
      data: {
        status: 'SUCCESS',
        amount: '100',
        currency: 'EGP',
        merchantOrderId: 'ORD-REC-HANDOFF-1',
        cardToken: 'tok_vaulted_webhook_1',
        cardDataToken: 'data_tok_webhook_1',
        agreementId: 'AGR-WEBHOOK-1',
        customerReference: 'CUST-HANDOFF-42',
        signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status'],
      },
    };

    const queryString = 'amount=100&currency=EGP&merchantOrderId=ORD-REC-HANDOFF-1&status=SUCCESS';
    const signature = await hmacSha256Hex(paymentApiKey, queryString);

    const verified: PaymentWebhookEvent = await client.webhooks.parsePayment({
      rawBody: JSON.stringify(webhookPayload),
      signature,
    });

    // Zero unsafe casts from E04 PaymentWebhookData into E05 client.tokens.get()
    const { cardToken, customerReference, agreementId } = verified.data;
    expect(cardToken).toBe('tok_vaulted_webhook_1');
    expect(customerReference).toBe('CUST-HANDOFF-42');
    expect(agreementId).toBe('AGR-WEBHOOK-1');

    if (cardToken !== undefined && customerReference !== undefined) {
      const details = await client.tokens.get(cardToken, { customerReference });
      expect(details.response?.paymentMethod?.card?.cardToken).toBe(cardToken);
      expect(details.response?.paymentMethod?.card?.agreement?.id).toBe(agreementId);
    }

    expect(capturedUrls).toEqual([
      'https://test-fep.kashier.io/v3/cards/tokens/tok_vaulted_webhook_1?merchantId=MID-HANDOFF-1&customerReference=CUST-HANDOFF-42',
    ]);
  });

  it('replays OQ-4 POST fep/v3/orders fixtures (CONTAUTH, RECURRING, planId, plandId) and normalizes HTTP 404 Unsupported Card Brand', async () => {
    const oq4 = loadFixture('oq-4-pay-with-token.json');
    const paymentApiKey = 'oq4-contract-payment-api-key';
    const merchantId = 'MID-TEST-REDACTED';

    const cases: Array<{
      caseId: string;
      invoke: (client: Kashier) => Promise<unknown>;
      expectedOrderRef: string;
      expectedInteractionSource: string;
      expectedInstallments?: Record<string, string>;
    }> = [
      {
        caseId: 'oq4-pay-with-token-contauth',
        invoke: (client) =>
          client.tokens.charge({
            interactionSource: 'CONTAUTH',
            cardToken: 'probe-nonexistent-card-token-0000',
            agreement: { id: 'probe-agreement-0000' },
            order: { reference: 'PROBE-OQ4A', amount: '10', currency: 'EGP' },
            customer: { reference: 'probe-cust-oq4' },
          }),
        expectedOrderRef: 'PROBE-OQ4A',
        expectedInteractionSource: 'CONTAUTH',
      },
      {
        caseId: 'oq4-pay-with-token-recurring',
        invoke: (client) =>
          client.tokens.charge({
            interactionSource: 'RECURRING',
            cardToken: 'probe-nonexistent-card-token-0000',
            agreement: { id: 'probe-agreement-0000' },
            order: { reference: 'PROBE-OQ4B', amount: '10', currency: 'EGP' },
            customer: { reference: 'probe-cust-oq4' },
          }),
        expectedOrderRef: 'PROBE-OQ4B',
        expectedInteractionSource: 'RECURRING',
      },
      {
        caseId: 'oq4-pay-with-token-plan-id',
        invoke: (client) =>
          client.tokens.charge({
            interactionSource: 'ECOMMERCE',
            cardToken: 'probe-nonexistent-card-token-0000',
            securityCode: '123',
            installments: { planId: 'probe-plan-0000' },
            order: { reference: 'PROBE-OQ4C', amount: '10', currency: 'EGP' },
            customer: { reference: 'probe-cust-oq4' },
          }),
        expectedOrderRef: 'PROBE-OQ4C',
        expectedInteractionSource: 'ECOMMERCE',
        expectedInstallments: { planId: 'probe-plan-0000' },
      },
      {
        caseId: 'oq4-pay-with-token-pland-id',
        invoke: (client) =>
          client.tokens.charge({
            interactionSource: 'ECOMMERCE',
            cardToken: 'probe-nonexistent-card-token-0000',
            securityCode: '123',
            installments: { plandId: 'probe-plan-0000' },
            order: { reference: 'PROBE-OQ4D', amount: '10', currency: 'EGP' },
            customer: { reference: 'probe-cust-oq4' },
          }),
        expectedOrderRef: 'PROBE-OQ4D',
        expectedInteractionSource: 'ECOMMERCE',
        expectedInstallments: { plandId: 'probe-plan-0000' },
      },
    ];

    for (const entry of cases) {
      const fixtureCase = findCase(oq4, entry.caseId);
      const captured: Array<{
        url: string;
        method: string;
        headers: Headers;
        body: Record<string, unknown>;
      }> = [];

      const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        captured.push({
          url,
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return new Response(JSON.stringify(fixtureCase.responseBody), {
          status: fixtureCase.httpStatus,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }) as typeof globalThis.fetch;

      const client = new Kashier({
        merchantId,
        secretKey: 'ksk_test_oq4_contract_secret',
        paymentApiKey,
        mode: 'test',
        fetch: mockFetch,
      });

      const err = await entry.invoke(client).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(KashierNotFoundError);
      expect((err as KashierNotFoundError).httpStatus).toBe(404);
      expect((err as KashierNotFoundError).message).toBe('Unsupported Card Brand');
      expect(client.tokens.isMeezaNotAllowed(err)).toBe(false);
      expect(client.tokens.getChargeOutcome(err as KashierNotFoundError).outcome).toBe('declined');

      expect(captured).toHaveLength(1);
      const expectedHash = await createOrderHash(
        {
          merchantId,
          orderReference: entry.expectedOrderRef,
          amount: '10',
          currency: 'EGP',
          customerReference: 'probe-cust-oq4',
        },
        paymentApiKey,
      );
      expect(captured[0]?.method).toBe('POST');
      expect(captured[0]?.url).toBe('https://test-fep.kashier.io/v3/orders');
      expect(captured[0]?.headers.get('kashier-hash')).toBe(expectedHash);
      expect(captured[0]?.headers.has('authorization')).toBe(false);
      expect(captured[0]?.headers.has('idempotency-key')).toBe(false);
      expect(captured[0]?.body.apiOperation).toBe('PAY');
      expect(captured[0]?.body.interactionSource).toBe(entry.expectedInteractionSource);
      if (entry.expectedInstallments !== undefined) {
        expect(captured[0]?.body.installments).toEqual(entry.expectedInstallments);
      }
    }
  });

  it('hands off E04 PaymentWebhookData directly into MIT recurring client.tokens.charge() with zero unsafe casts', async () => {
    const paymentApiKey = 'contract-mit-handoff-pay-key';
    const capturedBodies: Array<Record<string, unknown>> = [];

    const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          response: {
            apiOperation: 'PAY',
            result: 'SUCCESS',
            status: 'CAPTURED',
            orderId: 'KASH-MIT-1',
            orderReference: 'ORD-CYCLE-2',
            transactionId: 'TX-MIT-1',
            transactionResponseCode: '00',
            interactionSource: 'CONTAUTH',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof globalThis.fetch;

    const client = new Kashier({
      merchantId: 'MID-MIT-HANDOFF',
      secretKey: 'ksk_test_mit_handoff_secret',
      paymentApiKey,
      mode: 'test',
      fetch: mockFetch,
    });

    const webhookPayload = {
      event: 'pay',
      data: {
        status: 'SUCCESS',
        amount: '150.00',
        currency: 'EGP',
        merchantOrderId: 'ORD-CYCLE-1',
        cardToken: 'tok_recurring_vaulted_99',
        agreementId: 'AGR-RECURRING-99',
        customerReference: 'CUST-SAAS-99',
        signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status'],
      },
    };
    const canonical = 'amount=150.00&currency=EGP&merchantOrderId=ORD-CYCLE-1&status=SUCCESS';
    const signature = await hmacSha256Hex(paymentApiKey, canonical);

    const verified: PaymentWebhookEvent = await client.webhooks.parsePayment({
      rawBody: JSON.stringify(webhookPayload),
      signature,
    });

    const { cardToken, agreementId, customerReference } = verified.data;
    expect(cardToken).toBe('tok_recurring_vaulted_99');
    expect(agreementId).toBe('AGR-RECURRING-99');
    expect(customerReference).toBe('CUST-SAAS-99');

    if (cardToken !== undefined && agreementId !== undefined && customerReference !== undefined) {
      const chargeResult = await client.tokens.charge({
        interactionSource: 'CONTAUTH',
        cardToken,
        agreement: { id: agreementId },
        order: { reference: 'ORD-CYCLE-2', amount: '150.00', currency: 'EGP' },
        customer: { reference: customerReference },
      });

      const assessment = client.tokens.getChargeOutcome(chargeResult);
      expect(assessment.outcome).toBe('captured');
      expect(assessment.isCaptured).toBe(true);
      expect(assessment.requires3DS).toBe(false);
      expect(assessment.isMeezaNotAllowed).toBe(false);
    }

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0]?.interactionSource).toBe('CONTAUTH');
    expect(capturedBodies[0]?.paymentMethod).toEqual({
      type: 'CARD',
      card: {
        cardToken: 'tok_recurring_vaulted_99',
        enable3DS: false,
        agreement: { id: 'AGR-RECURRING-99' },
      },
    });
  });
});
