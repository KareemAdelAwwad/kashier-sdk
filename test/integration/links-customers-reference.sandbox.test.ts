import { describe, expect, it } from 'vitest';
import { normalizeRedactionKey, REDACTED_CANONICAL_KEYS } from '../../src/core/errors';
import {
  Kashier,
  KashierApiError,
  KashierNotFoundError,
  KashierValidationError,
} from '../../src/index';
import { loadSandboxEnv } from './_env';

const { merchantId, secretKey, paymentApiKey, transferApiKey, hasSandboxCredentials } =
  loadSandboxEnv();

const AUTH_NONE_PATH_PREFIXES = ['/v2/constants/', '/merchant/installments/'] as const;

function assertNoUnredactedSensitiveKeys(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoUnredactedSensitiveKeys(value[i], `${path}[${i}]`);
    }
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (REDACTED_CANONICAL_KEYS.has(normalizeRedactionKey(key))) {
      expect(entry, `Expected sensitive key at ${path}.${key} to be redacted`).toBe('[REDACTED]');
    } else {
      assertNoUnredactedSensitiveKeys(entry, `${path}.${key}`);
    }
  }
}

function assertNoCredentialLeak(value: unknown, secrets: readonly string[]): void {
  const jsonPayload = value instanceof KashierApiError ? value.toJSON() : undefined;
  const serialized =
    value instanceof KashierApiError
      ? `${value.message}\n${value.stack ?? ''}\n${JSON.stringify(jsonPayload)}`
      : value instanceof Error
        ? `${value.name}: ${value.message}\n${value.stack ?? ''}`
        : (JSON.stringify(value) ?? String(value));

  for (const secret of secrets) {
    expect(serialized.includes(secret), 'Secret leaked in integration error payload').toBe(false);
  }
  expect(/ksk_(?:test|live)_/i.test(serialized), 'ksk_ key pattern leaked in error payload').toBe(
    false,
  );
  if (jsonPayload !== undefined) {
    assertNoUnredactedSensitiveKeys(jsonPayload);
  }
}

interface RecordedCall {
  readonly method: string;
  readonly url: string;
  readonly hasAuthorization: boolean;
  readonly hasApiKey: boolean;
  readonly hasKashierHash: boolean;
}

describe.skipIf(!hasSandboxCredentials)(
  'Payment Links, Customers & Reference opt-in sandbox integration suite (test-api.kashier.io)',
  () => {
    const activeSecrets: string[] = [
      secretKey as string,
      paymentApiKey as string,
      ...(transferApiKey !== undefined ? [transferApiKey] : []),
    ];

    function createSandboxClient(): {
      client: Kashier;
      requestedCalls: RecordedCall[];
    } {
      const requestedCalls: RecordedCall[] = [];

      const guardedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (!url.startsWith('https://test-api.kashier.io/')) {
          throw new Error(`Refusing non-test-api Kashier request in E06 integration test: ${url}`);
        }

        const headers = new Headers(init?.headers);
        expect(headers.has('idempotency-key')).toBe(false);
        const authHeader = headers.get('authorization') ?? '';
        expect(authHeader.startsWith('Bearer ')).toBe(false);

        const pathname = new URL(url).pathname;
        const isAuthNoneRoute = AUTH_NONE_PATH_PREFIXES.some((prefix) =>
          pathname.startsWith(prefix),
        );
        if (isAuthNoneRoute) {
          expect(
            headers.has('authorization'),
            `Unexpected Authorization header on auth:'none' route ${pathname}`,
          ).toBe(false);
          expect(
            headers.has('api-key'),
            `Unexpected api-key header on auth:'none' route ${pathname}`,
          ).toBe(false);
          expect(
            headers.has('kashier-hash'),
            `Unexpected Kashier-Hash header on auth:'none' route ${pathname}`,
          ).toBe(false);
        }

        requestedCalls.push({
          method: init?.method ?? 'GET',
          url,
          hasAuthorization: headers.has('authorization'),
          hasApiKey: headers.has('api-key'),
          hasKashierHash: headers.has('kashier-hash'),
        });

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

      return { client, requestedCalls };
    }

    it('verifies Customers CRUD lifecycle, MongoDB _id vs C-... path semantics, sub-resources, and cleanup (OQ-E06-3)', async () => {
      const { client, requestedCalls } = createSandboxClient();
      const ts = Date.now();
      let createdMongoId: string | undefined;
      let primaryErr: unknown;
      let cleanupFailure: unknown;

      try {
        // 1. POST /v2/customers (1 attempt, 0 retries)
        const beforeCreate = requestedCalls.length;
        const created = await client.customers.create({
          name: `SDK E06 Cust ${ts}`,
          emailAddress: `sdk-e06-cust-${ts}@example.com`,
          phoneNumber: '01000000001',
          countryCode: '+20',
          preferredCommunicationChannel: 'email',
          customFields: [{ name: 'tier', value: 'sandbox' }],
          labels: ['sdk-e06'],
        });
        createdMongoId = created.body._id;
        expect(requestedCalls.length - beforeCreate).toBe(1);
        expect(requestedCalls[beforeCreate]).toMatchObject({
          method: 'POST',
          url: 'https://test-api.kashier.io/v2/customers',
          hasAuthorization: true,
        });

        const customerId = created.body.customerId;
        expect(typeof createdMongoId).toBe('string');
        expect(createdMongoId.length).toBeGreaterThan(0);
        expect(customerId.startsWith('C-')).toBe(true);

        // 2. GET /v2/customers
        const listed = await client.customers.list({ page: 1, limit: 5 });
        expect(Array.isArray(listed.body.customers)).toBe(true);
        expect(typeof listed.body.totalCustomers).toBe('number');

        // 3. GET /v2/customers/{_id}
        const fetched = await client.customers.get(createdMongoId);
        expect(fetched.body._id).toBe(createdMongoId);
        expect(fetched.body.customerId).toBe(customerId);

        // 4. PUT /v2/customers/{_id} (double-wrap normalized, 1 attempt, 0 retries)
        const beforeUpdate = requestedCalls.length;
        const updated = await client.customers.update(createdMongoId, {
          name: `SDK E06 Cust Updated ${ts}`,
          emailAddress: `sdk-e06-cust-${ts}@example.com`,
          customFields: [{ name: 'tier', value: 'updated' }],
        });
        expect(requestedCalls.length - beforeUpdate).toBe(1);
        expect(updated.body._id).toBe(createdMongoId);
        expect(updated.body.name).toBe(`SDK E06 Cust Updated ${ts}`);

        // 5. GET /v2/customers/{_id}/payment-links
        const links = await client.customers.listPaymentLinks(createdMongoId, {
          page: 1,
          limit: 5,
        });
        expect(Array.isArray(links.data)).toBe(true);
        expect(links.pagination).toBeDefined();
        expect(links.statistics).toBeDefined();

        // 6. GET /v2/customers/audit-logs/{_id}
        const auditLogs = await client.customers.listAuditLogs(createdMongoId, {
          page: 1,
          limit: 5,
        });
        expect(auditLogs.status).toBe(200);
        expect(Array.isArray(auditLogs.data?.logs)).toBe(true);
        expect((auditLogs.data?.logs ?? []).length).toBeGreaterThan(0);

        // 7. Empirical OQ-E06-3 proof: passing C-... customerId to /v2/customers/{id} fails with HTTP 400
        const custIdErr = await client.customers.get(customerId).catch((e: unknown) => e);
        assertNoCredentialLeak(custIdErr, activeSecrets);
        expect(custIdErr).toBeInstanceOf(KashierValidationError);
        expect((custIdErr as KashierValidationError).httpStatus).toBe(400);
        expect((custIdErr as KashierValidationError).message).toMatch(/mongo id/i);
      } catch (err) {
        primaryErr = err;
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      } finally {
        if (createdMongoId !== undefined) {
          const beforeDelete = requestedCalls.length;
          try {
            const deleted = await client.customers.delete(createdMongoId);
            expect(requestedCalls.length - beforeDelete).toBe(1);
            expect(typeof deleted.message).toBe('string');
          } catch (cleanupErr) {
            assertNoCredentialLeak(cleanupErr, activeSecrets);
            cleanupFailure = cleanupErr;
          }
        }
      }
      if (primaryErr === undefined && cleanupFailure !== undefined) {
        throw cleanupFailure;
      }
    }, 30_000);

    it('verifies Payment Links fixed/itemized lifecycle, wire items mapping, USD_VIRTUAL gating, share/reshare, statistics, and cleanup (OQ-E06-1, OQ-E06-2)', async () => {
      const { client, requestedCalls } = createSandboxClient();
      const ts = Date.now();
      const createdLinkIds: string[] = [];
      let primaryErr: unknown;
      let cleanupFailure: unknown;

      try {
        // 1. Fixed simple payment link (1 attempt, 0 retries)
        const beforeSimple = requestedCalls.length;
        const simple = await client.paymentLinks.create({
          totalAmount: 100,
          currency: 'EGP',
          customer: { name: `SDK E06 Simple ${ts}` },
          description: 'SDK E06 Fixed Link',
          paymentType: 'simple',
          state: 'submitted',
          isManualCapture: false,
        });
        const simpleId = simple.data.paymentLinkId;
        if (simpleId !== undefined) {
          createdLinkIds.push(simpleId);
        }
        expect(requestedCalls.length - beforeSimple).toBe(1);
        expect(typeof simpleId).toBe('string');
        expect((simpleId ?? '').startsWith('PL-')).toBe(true);

        // 2. Itemized professional payment link: SDK invoiceItems serializes to wire `items`, returned as `invoiceItems`
        const beforePro = requestedCalls.length;
        const itemized = await client.paymentLinks.create({
          totalAmount: 250,
          currency: 'EGP',
          customer: { name: `SDK E06 Pro ${ts}` },
          description: 'SDK E06 Itemized Link',
          paymentType: 'professional',
          state: 'submitted',
          isManualCapture: false,
          invoiceItems: [{ description: 'Consulting', unitPrice: 125, quantity: 2, subTotal: 250 }],
        });
        const proId = itemized.data.paymentLinkId;
        if (proId !== undefined) {
          createdLinkIds.push(proId);
        }
        expect(requestedCalls.length - beforePro).toBe(1);
        expect(typeof proId).toBe('string');
        expect(itemized.data.paymentType).toBe('professional');
        expect(itemized.data.invoiceItems).toHaveLength(1);
        expect(itemized.data.invoiceItems?.[0]).toMatchObject({
          description: 'Consulting',
          unitPrice: 125,
          quantity: 2,
          subTotal: 250,
        });

        // 3. USD_VIRTUAL probe (accepted if enabled, or HTTP 400 feature-flagged on standard sandbox)
        const beforeVirtual = requestedCalls.length;
        try {
          const virtualLink = await client.paymentLinks.create({
            totalAmount: 10,
            currency: 'USD_VIRTUAL',
            customer: { name: `SDK E06 Virtual ${ts}` },
            description: 'SDK E06 USD_VIRTUAL Probe',
            paymentType: 'simple',
            state: 'submitted',
            isManualCapture: false,
          });
          if (virtualLink.data.paymentLinkId !== undefined) {
            createdLinkIds.push(virtualLink.data.paymentLinkId);
          }
          expect(virtualLink.data.virtualCurrency).toBe('USD_VIRTUAL');
        } catch (virtualErr) {
          assertNoCredentialLeak(virtualErr, activeSecrets);
          expect(virtualErr).toBeInstanceOf(KashierValidationError);
          expect((virtualErr as KashierValidationError).httpStatus).toBe(400);
          expect((virtualErr as KashierValidationError).message).toMatch(
            /currency conversion feature is not enabled/i,
          );
        }
        expect(requestedCalls.length - beforeVirtual).toBe(1);

        // 4. GET /v2/payment-link
        const listed = await client.paymentLinks.list({ page: 1, limit: 5 });
        expect(Array.isArray(listed.data)).toBe(true);
        expect(typeof listed.exchangeRateServiceAvailable).toBe('boolean');

        // 5. GET /v2/payment-link/statistics
        const stats = await client.paymentLinks.getStatistics();
        expect(typeof stats).toBe('object');
        expect(stats.statistics).toBeDefined();

        // 6. GET /v2/payment-link/{paymentLinkId}
        const detail = await client.paymentLinks.get(simpleId as string);
        expect(detail.data.paymentLinkId).toBe(simpleId);
        expect(typeof detail.exchangeRateServiceAvailable).toBe('boolean');

        // 7. PUT /v2/payment-link/{paymentLinkId} ({ paymentLink } wrapper, 1 attempt, 0 retries)
        const beforeUpdate = requestedCalls.length;
        const updated = await client.paymentLinks.update(simpleId as string, {
          totalAmount: 150,
          customer: { name: `SDK E06 Simple Updated ${ts}` },
          description: 'SDK E06 Fixed Link Updated',
          paymentType: 'simple',
          state: 'submitted',
          isManualCapture: false,
        });
        expect(requestedCalls.length - beforeUpdate).toBe(1);
        expect(updated.data.totalAmount).toBe(150);
        expect(updated.data.description).toBe('SDK E06 Fixed Link Updated');

        // 8. GET /v2/payment-link/{paymentLinkId}/events (accepts HTTP 200 or observed HTTP 400 Invalid event type)
        try {
          const events = await client.paymentLinks.listEvents(simpleId as string, {
            page: 1,
            limit: 5,
          });
          expect(Array.isArray(events.records)).toBe(true);
        } catch (eventsErr) {
          assertNoCredentialLeak(eventsErr, activeSecrets);
          expect(eventsErr).toBeInstanceOf(KashierValidationError);
          expect((eventsErr as KashierValidationError).httpStatus).toBe(400);
          expect((eventsErr as KashierValidationError).message).toMatch(/invalid event type/i);
        }

        // 9. POST /v2/payment-link/share & /re-share (1 attempt each, 0 retries)
        const beforeShare = requestedCalls.length;
        const shared = await client.paymentLinks.share({
          operation: 'email',
          urlIdentifier: simpleId as string,
          key: `sdk-e06-share-${ts}@example.com`,
        });
        expect(requestedCalls.length - beforeShare).toBe(1);
        expect(typeof shared.message).toBe('string');

        const beforeReshare = requestedCalls.length;
        const reshared = await client.paymentLinks.reshare({
          paymentLinkIds: [simpleId as string],
        });
        expect(requestedCalls.length - beforeReshare).toBe(1);
        expect(reshared.data ?? reshared.message).toBeDefined();
      } catch (err) {
        primaryErr = err;
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      } finally {
        for (const id of createdLinkIds) {
          const beforeDelete = requestedCalls.length;
          try {
            const deleted = await client.paymentLinks.delete(id);
            expect(requestedCalls.length - beforeDelete).toBe(1);
            expect(typeof deleted.message).toBe('string');
          } catch (cleanupErr) {
            assertNoCredentialLeak(cleanupErr, activeSecrets);
            if (cleanupFailure === undefined) {
              cleanupFailure = cleanupErr;
            }
          }
        }
      }
      if (primaryErr === undefined && cleanupFailure !== undefined) {
        throw cleanupFailure;
      }
    }, 45_000);

    it('verifies GET /v3/payment/exchange-rate unwrapped HTTP 200 payload, auth:none acceptance, and error normalization (OQ-E06-4)', async () => {
      const { client } = createSandboxClient();

      // 1. Authenticated SDK call (auth: 'secretKey')
      const rate = await client.reference.getExchangeRate({ from: 'USD', to: 'EGP' });
      expect(rate.success).toBe(true);
      expect(typeof rate.timestamp).toBe('number');
      expect(rate.base).toBe('USD');
      expect(typeof rate.date).toBe('string');
      expect(typeof rate.rates.EGP).toBe('number');
      expect((rate.rates.EGP ?? 0) > 0).toBe(true);

      // 2. Direct unauthenticated probe (OQ-E06-4: verify auth: 'none' acceptance)
      const unauthRes = await globalThis.fetch(
        'https://test-api.kashier.io/v3/payment/exchange-rate?from=USD&to=EGP',
        { method: 'GET', headers: { Accept: 'application/json' } },
      );
      expect(unauthRes.status).toBe(200);
      const unauthJson = (await unauthRes.json()) as { success?: boolean; base?: string };
      expect(unauthJson.success).toBe(true);
      expect(unauthJson.base).toBe('USD');

      // 3. Invalid currency error normalization with zero secret leakage
      const invalidErr = await client.reference
        .getExchangeRate({ from: 'ZZZ', to: 'EGP' }, { maxRetries: 0 })
        .catch((e: unknown) => e);
      assertNoCredentialLeak(invalidErr, activeSecrets);
      expect(invalidErr).toBeInstanceOf(KashierApiError);
      expect((invalidErr as KashierApiError).httpStatus).toBeGreaterThanOrEqual(400);
    }, 30_000);

    it('verifies /v2/constants/* (auth:none), /v2/payment-fees/calculate, /v2/discounts, and /merchant/installments/* live shapes (OQ-E06-5)', async () => {
      const { client, requestedCalls } = createSandboxClient();

      // 1. All 5 public /v2/constants/* routes (guardedFetch asserts zero auth headers)
      const banks = await client.reference.listBanks();
      expect(Array.isArray(banks.bankNames)).toBe(true);
      expect(Array.isArray(banks.banks)).toBe(true);
      expect((banks.bankNames ?? []).length).toBeGreaterThan(0);

      const cities = await client.reference.listCities();
      expect(Array.isArray(cities)).toBe(true);
      expect(cities.length).toBeGreaterThan(0);

      const countries = await client.reference.listCountries();
      expect(Array.isArray(countries)).toBe(true);
      expect(countries.length).toBeGreaterThan(0);

      const industries = await client.reference.listIndustries();
      expect(Array.isArray(industries)).toBe(true);
      expect(industries.length).toBeGreaterThan(0);

      const pmDefs = await client.reference.getPaymentMethodDefinitions();
      expect(typeof pmDefs).toBe('object');
      expect(pmDefs).not.toBeNull();
      expect(Object.keys(pmDefs).length).toBeGreaterThan(0);

      // 2. Authenticated fee calculation & discounts
      const fees = await client.reference.calculateFees({
        amount: 100,
        interactionSource: 'ECOMMERCE',
      });
      expect(fees.amount).toBeDefined();

      const discounts = await client.reference.listDiscounts();
      expect(Array.isArray(discounts.data)).toBe(true);

      // 3. Public /merchant/installments/* (guardedFetch asserts zero auth headers & mid auto-injection)
      try {
        const instBanks = await client.reference.getInstallmentBanks({ amount: 1000 });
        const list = instBanks.body ?? instBanks.data ?? [];
        if (list[0] !== undefined) {
          client.reference.getMinimumInstallmentAmount(list[0]);
          client.reference.normalizeInstallmentBank(list[0]);
        }
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        expect((err as KashierNotFoundError).httpStatus).toBe(404);
      }

      try {
        await client.reference.getInstallmentPlans({ amount: 1000, fiId: '1' });
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        expect((err as KashierNotFoundError).httpStatus).toBe(404);
      }

      // Verify auto-injected mid query parameter on installment calls
      const instCalls = requestedCalls.filter((c) => c.url.includes('/merchant/installments/'));
      expect(instCalls.length).toBeGreaterThanOrEqual(2);
      for (const call of instCalls) {
        expect(call.hasAuthorization).toBe(false);
        expect(call.hasApiKey).toBe(false);
        expect(call.hasKashierHash).toBe(false);
        expect(new URL(call.url).searchParams.get('mid')).toBe(merchantId);
      }
    }, 30_000);
  },
);
