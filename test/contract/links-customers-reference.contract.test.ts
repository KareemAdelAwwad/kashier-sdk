import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getMinimumInstallmentAmount,
  Kashier,
  KashierNotFoundError,
  KashierServerError,
  KashierValidationError,
  normalizeInstallmentBank,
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
  responseHeaders?: Record<string, string> | undefined;
  responseBody: Record<string, unknown> | readonly unknown[] | string;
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

function createReplayClient(
  fixtureCase: FixtureCase,
  onRequest?: (req: { url: string; method: string; headers: Headers; body: unknown }) => void,
): Kashier {
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    onRequest?.({
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: rawBody,
    });
    const bodyText =
      typeof fixtureCase.responseBody === 'string'
        ? fixtureCase.responseBody
        : JSON.stringify(fixtureCase.responseBody);
    return new Response(bodyText, {
      status: fixtureCase.httpStatus,
      headers: fixtureCase.responseHeaders ?? {
        'content-type': 'application/json; charset=utf-8',
      },
    });
  }) as typeof globalThis.fetch;

  return new Kashier({
    merchantId: 'MID-TEST-REDACTED',
    secretKey: 'ksk_test_oqe06_replay_secret',
    paymentApiKey: 'oqe06-replay-payment-api-key',
    mode: 'test',
    fetch: mockFetch,
  });
}

describe('OQ-E06 recorded live wire contracts offline replay (oq-e06-links-customers-reference-wire-contracts.json)', () => {
  const oqE06 = loadFixture('oq-e06-links-customers-reference-wire-contracts.json');

  it('replays OQ-E06-1 Payment Links simple, professional itemized (wire items -> invoiceItems), and USD_VIRTUAL gating fixtures', async () => {
    const simpleClient = createReplayClient(findCase(oqE06, 'oq-e06-1-create-simple-link'));
    const simple = await simpleClient.paymentLinks.create({
      totalAmount: 100,
      currency: 'EGP',
      customer: { name: 'Test Customer' },
      description: 'SDK Probe Simple Link',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
    });
    expect(simple.data.paymentLinkId).toBe('PL-TEST-REDACTED-1');
    expect(simple.data.paymentType).toBe('simple');

    let sentProBody: Record<string, unknown> | undefined;
    const proClient = createReplayClient(
      findCase(oqE06, 'oq-e06-1-create-professional-itemized-link'),
      (req) => {
        sentProBody = req.body as Record<string, unknown>;
      },
    );
    const itemized = await proClient.paymentLinks.create({
      totalAmount: 250,
      currency: 'EGP',
      customer: { name: 'Test Customer' },
      description: 'SDK Probe Professional',
      paymentType: 'professional',
      state: 'submitted',
      isManualCapture: false,
      invoiceItems: [{ description: 'Service A', unitPrice: 125, quantity: 2, subTotal: 250 }],
    });
    expect(sentProBody?.items).toEqual([
      { description: 'Service A', unitPrice: 125, quantity: 2, subTotal: 250 },
    ]);
    expect(sentProBody?.invoiceItems).toBeUndefined();
    expect(itemized.data.paymentType).toBe('professional');
    expect(itemized.data.invoiceItems).toHaveLength(1);

    const virtualClient = createReplayClient(findCase(oqE06, 'oq-e06-1-usd-virtual-feature-gated'));
    const virtualErr = await virtualClient.paymentLinks
      .create({
        totalAmount: 10,
        currency: 'USD_VIRTUAL',
        customer: { name: 'Test Customer' },
        description: 'USD_VIRTUAL',
        paymentType: 'simple',
        state: 'submitted',
        isManualCapture: false,
      })
      .catch((e: unknown) => e);
    expect(virtualErr).toBeInstanceOf(KashierValidationError);
    expect((virtualErr as KashierValidationError).httpStatus).toBe(400);
    expect((virtualErr as KashierValidationError).message).toBe(
      'Currency conversion feature is not enabled.',
    );
  });

  it('replays OQ-E06-2 Payment Links list, detail, statistics, events 400, share, and reshare fixtures', async () => {
    const listClient = createReplayClient(findCase(oqE06, 'oq-e06-2-list-links'));
    const listed = await listClient.paymentLinks.list({ page: 1, limit: 2 });
    expect(listed.envMode).toBe('testProduction');
    expect(listed.exchangeRateServiceAvailable).toBe(true);
    expect(listed.pagination?.total).toBe(0);

    const detailClient = createReplayClient(findCase(oqE06, 'oq-e06-2-get-link-detail'));
    const detail = await detailClient.paymentLinks.get('PL-TEST-REDACTED-1');
    expect(detail.envMode).toBe('testProduction');
    expect(detail.data.paymentLinkId).toBe('PL-TEST-REDACTED-1');
    expect(detail.exchangeRateServiceAvailable).toBe(true);

    const statsClient = createReplayClient(findCase(oqE06, 'oq-e06-2-statistics'));
    const stats = await statsClient.paymentLinks.getStatistics();
    expect(stats.statistics).toMatchObject({ totalPaymentLinks: 0, paidCount: 0 });

    const eventsClient = createReplayClient(findCase(oqE06, 'oq-e06-2-events-invalid-type'));
    const eventsErr = await eventsClient.paymentLinks
      .listEvents('PL-TEST-REDACTED-1')
      .catch((e: unknown) => e);
    expect(eventsErr).toBeInstanceOf(KashierValidationError);
    expect((eventsErr as KashierValidationError).message).toBe('Invalid event type');

    const shareClient = createReplayClient(findCase(oqE06, 'oq-e06-2-share-email'));
    const shared = await shareClient.paymentLinks.share({
      operation: 'email',
      urlIdentifier: 'PL-TEST-REDACTED-1',
      key: 'test-customer@example.com',
    });
    expect(shared.message).toBe('Payment link email sent succesfully');

    const reshareClient = createReplayClient(findCase(oqE06, 'oq-e06-2-reshare'));
    const reshared = await reshareClient.paymentLinks.reshare({
      paymentLinkIds: ['PL-TEST-REDACTED-1'],
    });
    expect(reshared.data).toMatchObject({ totalProcessed: 1, ignoredCount: 1 });

    const updateClient = createReplayClient(findCase(oqE06, 'oq-e06-2-update-link'));
    const updated = await updateClient.paymentLinks.update('PL-TEST-REDACTED-1', {
      totalAmount: 120,
      description: 'SDK Probe Simple Link Updated',
      paymentType: 'simple',
      state: 'submitted',
      isManualCapture: false,
      customer: { name: 'Test Customer' },
    });
    expect(updated.message).toBe('Payment link updated successfully');
    expect(updated.data.totalAmount).toBe(120);

    const deleteClient = createReplayClient(findCase(oqE06, 'oq-e06-2-delete-link'));
    const deleted = await deleteClient.paymentLinks.delete('PL-TEST-REDACTED-1');
    expect(deleted.message).toBe('Payment link deleted successfully');
  });

  it('replays OQ-E06-3 Customers create, double-wrapped update, top-level paymentLinks, auditLogs, and C-... rejection fixtures', async () => {
    const createClient = createReplayClient(findCase(oqE06, 'oq-e06-3-customer-create'));
    const created = await createClient.customers.create({
      name: 'Test Customer',
      emailAddress: 'test-customer@example.com',
    });
    expect(created.body._id).toBe('507f1f77bcf86cd799439001');
    expect(created.body.customerId).toBe('C-TEST-REDACTED');

    const updateClient = createReplayClient(
      findCase(oqE06, 'oq-e06-3-customer-update-double-wrapped'),
    );
    const updated = await updateClient.customers.update('507f1f77bcf86cd799439001', {
      name: 'Test Customer Updated',
    });
    expect(updated.body._id).toBe('507f1f77bcf86cd799439001');
    expect(updated.body.name).toBe('Test Customer Updated');
    expect(updated.message).toBe('Customer updated successfully');

    const linksClient = createReplayClient(findCase(oqE06, 'oq-e06-3-customer-payment-links'));
    const links = await linksClient.customers.listPaymentLinks('507f1f77bcf86cd799439001');
    expect(links.data).toEqual([]);
    expect(links.pagination).toMatchObject({ page: 1, limit: 5, total: 0 });
    expect(links.statistics).toMatchObject({ totalPaymentLinks: 0 });

    const auditClient = createReplayClient(findCase(oqE06, 'oq-e06-3-customer-audit-logs'));
    const logs = await auditClient.customers.listAuditLogs('507f1f77bcf86cd799439001');
    expect(logs.status).toBe(200);
    expect(logs.data?.success).toBe(true);
    expect(logs.data?.logs).toHaveLength(1);
    expect(logs.data?.logs?.[0]?.operation).toBe('created');

    const badIdClient = createReplayClient(
      findCase(oqE06, 'oq-e06-3-customer-get-by-customerId-rejected'),
    );
    const badIdErr = await badIdClient.customers.get('C-TEST-REDACTED').catch((e: unknown) => e);
    expect(badIdErr).toBeInstanceOf(KashierValidationError);
    expect((badIdErr as KashierValidationError).httpStatus).toBe(400);
    expect((badIdErr as KashierValidationError).message).toMatch(/mongo id/i);

    const deleteCustomerClient = createReplayClient(findCase(oqE06, 'oq-e06-3-customer-delete'));
    const deletedCustomer = await deleteCustomerClient.customers.delete('507f1f77bcf86cd799439001');
    expect(deletedCustomer.message).toBe('Customer deleted successfully');
  });

  it('replays OQ-E06-4 unwrapped exchange-rate HTTP 200 and HTTP 503 failure envelope fixtures', async () => {
    const okClient = createReplayClient(findCase(oqE06, 'oq-e06-4-exchange-rate-ok'));
    const rate = await okClient.reference.getExchangeRate({ from: 'USD', to: 'EGP' });
    expect(rate.success).toBe(true);
    expect(rate.base).toBe('USD');
    expect(rate.rates.EGP).toBe(54.18373669);

    const errClient = createReplayClient(
      findCase(oqE06, 'oq-e06-4-exchange-rate-invalid-currency-503'),
    );
    const err = await errClient.reference
      .getExchangeRate({ from: 'ZZZ', to: 'EGP' }, { maxRetries: 0 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KashierServerError);
    expect((err as KashierServerError).httpStatus).toBe(503);
    expect((err as KashierServerError).message).toContain(
      'Exchange rate is temporarily unavailable',
    );
  });

  it('replays OQ-E06-5 constants (auth:none), fees, discounts, undeployed installment 404s, and AD-5 installment helpers', async () => {
    const seenAuthHeaders: Array<{ path: string; hasAuth: boolean }> = [];
    const trackAuth = (req: { url: string; headers: Headers }) => {
      seenAuthHeaders.push({
        path: new URL(req.url).pathname,
        hasAuth:
          req.headers.has('authorization') ||
          req.headers.has('api-key') ||
          req.headers.has('kashier-hash'),
      });
    };

    const banks = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-constants-banks'),
      trackAuth,
    ).reference.listBanks();
    expect(banks.bankNames?.[0]?.Abbreviation).toBe('AAIB');
    expect(banks.banks?.[0]?.['Branch Code']).toBe(1);

    const cities = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-constants-cities'),
      trackAuth,
    ).reference.listCities();
    expect(cities[0]?.city_name_en).toBe('Alexandria');

    const countries = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-constants-countries'),
      trackAuth,
    ).reference.listCountries();
    expect(countries[0]?.abbreviation2).toBe('eg');

    const industries = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-constants-industries'),
      trackAuth,
    ).reference.listIndustries();
    expect(industries[0]?.id).toBe(1);
    expect(industries[0]?.sectors?.[0]?.en).toBe('Government Service');

    const pmDefs = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-constants-payment-method-definition'),
      trackAuth,
    ).reference.getPaymentMethodDefinitions();
    expect(pmDefs.card).toEqual(['mpgs_v68']);

    const fees = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-payment-fees-calculate'),
    ).reference.calculateFees({ amount: 100, interactionSource: 'ECOMMERCE' });
    expect(fees.amount).toBe(100);
    expect(fees.originalAmount).toBe(100);

    const discounts = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-discounts'),
    ).reference.listDiscounts();
    expect(discounts.data).toEqual([]);

    const banks404 = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-installment-banks-404'),
      trackAuth,
    )
      .reference.getInstallmentBanks({ amount: 1000 })
      .catch((e: unknown) => e);
    expect(banks404).toBeInstanceOf(KashierNotFoundError);
    expect((banks404 as KashierNotFoundError).httpStatus).toBe(404);

    const plans404 = await createReplayClient(
      findCase(oqE06, 'oq-e06-5-installment-plans-404'),
      trackAuth,
    )
      .reference.getInstallmentPlans({ amount: 1000, fiId: '1' })
      .catch((e: unknown) => e);
    expect(plans404).toBeInstanceOf(KashierNotFoundError);
    expect((plans404 as KashierNotFoundError).httpStatus).toBe(404);

    // Every auth:'none' route emitted zero auth headers
    expect(seenAuthHeaders).toHaveLength(7);
    for (const entry of seenAuthHeaders) {
      expect(entry.hasAuth, `Expected zero auth headers on ${entry.path}`).toBe(false);
    }

    // AD-5 companion helpers preserve raw wire typos & spaced keys without mutating inputs
    const rawBank = Object.freeze({
      bankName: 'Test Bank',
      minimunInstallmentAmount: 500,
      banknSystemID: 'SYS-1',
    });
    expect(getMinimumInstallmentAmount(rawBank)).toBe(500);
    expect(getMinimumInstallmentAmount({ 'Minimum installment amount': 750 })).toBe(750);
    expect(normalizeInstallmentBank(rawBank)).toMatchObject({
      minimunInstallmentAmount: 500,
      minimumInstallmentAmount: 500,
      banknSystemID: 'SYS-1',
      bankSystemId: 'SYS-1',
    });
  });
});
