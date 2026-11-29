import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadDotEnvFile } from '../../scripts/probe-sandbox';
import {
  isNotApplicableSentinel,
  Kashier,
  KashierApiError,
  KashierNotFoundError,
  normalizeSentinel,
  SESSION_STATUSES,
  type SessionStatus,
} from '../../src/index';

const dotEnv = loadDotEnvFile(resolve(process.cwd(), '.env'));

function readEnv(key: string): string | undefined {
  const fromProcess = process.env[key]?.trim();
  if (fromProcess !== undefined && fromProcess.length > 0) {
    return fromProcess;
  }
  const fromDotEnv = dotEnv[key]?.trim();
  return fromDotEnv !== undefined && fromDotEnv.length > 0 ? fromDotEnv : undefined;
}

const merchantId = readEnv('KASHIER_TEST_MERCHANT_ID');
const secretKey = readEnv('KASHIER_TEST_SECRET_KEY');
const paymentApiKey = readEnv('KASHIER_TEST_PAYMENT_API_KEY');
const transferApiKey = readEnv('KASHIER_TEST_TRANSFER_API_KEY');

const hasSandboxCredentials = Boolean(merchantId && secretKey && paymentApiKey);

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
  'Payment Sessions v3 opt-in sandbox integration suite (test-api.kashier.io)',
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
        if (!url.startsWith('https://test-api.kashier.io/')) {
          throw new Error(`Refusing non-sandbox request in integration test: ${url}`);
        }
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

    it('creates a live test-mode Payment Session and retrieves its status with "NA" sentinels preserved', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const order = `SDK-INT-SESSION-${Date.now()}`;
      const expireAt = new Date(Date.now() + 30 * 60 * 1000);

      try {
        const session = await client.sessions.create({
          amount: '10',
          currency: 'EGP',
          order,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback',
          customer: {
            email: 'sdk-integration@example.com',
            reference: `sdk-int-cust-${Date.now()}`,
          },
        });

        expect(typeof session._id).toBe('string');
        expect(session._id.length).toBeGreaterThan(0);
        expect(session.sessionUrl).toMatch(/^https:\/\/payments\.kashier\.io\/session\//);
        expect(session.status).toBe('CREATED');
        expect(session.merchantId).toBe(merchantId as string);
        expect(session.paymentParams.order).toBe(order);
        expect(session.paymentParams.currency).toBe('EGP');
        expect(Number(session.paymentParams.amount)).toBe(10);

        const details = await client.sessions.getStatus(session._id);

        expect(details.sessionId).toBe(session._id);
        expect(SESSION_STATUSES.includes(details.status as SessionStatus)).toBe(true);
        expect(details.status).toBe('CREATED');
        expect(details.merchantId).toBe(merchantId as string);
        expect(details.merchantOrderId).toBe(order);
        expect(details.currency).toBe('EGP');
        expect(Array.isArray(details.history)).toBe(true);
        expect(details.history.length).toBeGreaterThanOrEqual(1);

        // Fresh CREATED session preserves literal "NA" sentinels on unset settlement fields
        // and may omit `method` / `paymentChannel` (or populate them as "NA")
        expect(details.method === undefined || typeof details.method === 'string').toBe(true);
        expect(
          details.paymentChannel === undefined || typeof details.paymentChannel === 'string',
        ).toBe(true);
        expect(normalizeSentinel(details.method)).toBeUndefined();
        expect(details.orderId).toBe('NA');
        expect(details.rfsDate).toBe('NA');
        expect(details.lastTransactionType).toBe('NA');
        expect(details.issuerAuthorizationCode).toBe('NA');
        expect(isNotApplicableSentinel(details.orderId)).toBe(true);
        expect(normalizeSentinel(details.orderId)).toBeUndefined();
        expect(normalizeSentinel(details.rfsDate)).toBeUndefined();
        expect(normalizeSentinel(details.lastTransactionType)).toBeUndefined();
        expect(normalizeSentinel(details.issuerAuthorizationCode)).toBeUndefined();

        expect([...new Set(requestedUrls)]).toEqual([
          'POST https://test-api.kashier.io/v3/payment/sessions',
          `GET https://test-api.kashier.io/v3/payment/sessions/${encodeURIComponent(session._id)}/payment`,
        ]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('lists live test-mode Payment Sessions with omitted params and { page: 1, limit: 1 } (OQ-E02-1)', async () => {
      const { client, requestedUrls } = createSandboxClient();

      try {
        const noQueryResponse = await client.sessions.list();

        expect(noQueryResponse.message).toBe('success');
        expect(Array.isArray(noQueryResponse.data)).toBe(true);
        expect(noQueryResponse.pagination).toBeDefined();
        expect(typeof noQueryResponse.pagination?.total).toBe('number');
        expect(typeof noQueryResponse.pagination?.limit).toBe('number');
        expect(typeof noQueryResponse.pagination?.page).toBe('number');
        expect(typeof noQueryResponse.pagination?.pages).toBe('number');
        expect(noQueryResponse.stats).toBeDefined();

        let seeded = false;
        if ((noQueryResponse.data?.length ?? 0) === 0) {
          await client.sessions.create({
            amount: '10',
            currency: 'EGP',
            order: `SDK-INT-LIST-SEED-${Date.now()}`,
            expireAt: new Date(Date.now() + 30 * 60 * 1000),
            merchantRedirect: 'https://example.com/kashier/callback',
            customer: {
              email: 'sdk-integration@example.com',
              reference: `sdk-int-list-seed-${Date.now()}`,
            },
          });
          seeded = true;
        }

        const pagedResponse = await client.sessions.list({ page: 1, limit: 1 });

        expect(pagedResponse.message).toBe('success');
        expect(Array.isArray(pagedResponse.data)).toBe(true);
        expect(pagedResponse.data?.length).toBe(1);
        expect(pagedResponse.pagination?.page).toBe(1);
        expect(pagedResponse.pagination?.limit).toBe(1);
        expect(pagedResponse.pagination?.total).toBeGreaterThanOrEqual(1);
        expect(pagedResponse.pagination?.pages).toBeGreaterThanOrEqual(1);
        expect(pagedResponse.stats).toBeDefined();

        const firstItem = pagedResponse.data?.[0];
        expect(firstItem).toBeDefined();
        expect(typeof firstItem?._id).toBe('string');
        expect(firstItem?.merchantId).toBe(merchantId as string);
        expect(SESSION_STATUSES.includes(firstItem?.status as SessionStatus)).toBe(true);
        expect(firstItem?.paymentParams).toBeDefined();
        expect(typeof firstItem?.paymentParams.order).toBe('string');
        expect(typeof firstItem?.paymentParams.currency).toBe('string');

        expect([...new Set(requestedUrls)]).toEqual([
          'GET https://test-api.kashier.io/v3/payment/sessions',
          ...(seeded ? ['POST https://test-api.kashier.io/v3/payment/sessions'] : []),
          'GET https://test-api.kashier.io/v3/payment/sessions?page=1&limit=1',
        ]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('never leaks credentials in live KashierApiError payloads on nonexistent session lookup (INV-5)', async () => {
      const { client } = createSandboxClient();

      let thrown: unknown;
      try {
        await client.sessions.getStatus('000000000000000000000000');
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(KashierApiError);
      expect(thrown).toBeInstanceOf(KashierNotFoundError);
      assertNoCredentialLeak(thrown, activeSecrets);
    }, 30_000);
  },
);
