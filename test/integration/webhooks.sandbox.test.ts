import { describe, expect, it } from 'vitest';
import { normalizeRedactionKey, REDACTED_CANONICAL_KEYS } from '../../src/core/errors';
import {
  Kashier,
  KashierApiError,
  KashierNotFoundError,
  KashierValidationError,
  type Webhook,
} from '../../src/index';
import { loadSandboxEnv } from './_env';

const { merchantId, secretKey, paymentApiKey, transferApiKey, hasSandboxCredentials } =
  loadSandboxEnv();

const SANDBOX_WEBHOOK_CHANGES_DISABLED_PATTERN = /Webhook changes are temporarily disabled/i;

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

function getWebhookId(webhook: Webhook): string | undefined {
  return webhook.id ?? webhook._id;
}

function isUndeployedExpressRoute404(
  err: KashierNotFoundError,
  method: 'GET' | 'POST',
  routePrefix: string,
): boolean {
  const raw = typeof err.rawBody === 'string' ? err.rawBody : '';
  return raw.includes(`Cannot ${method} ${routePrefix}`);
}

describe.skipIf(!hasSandboxCredentials)(
  'Webhooks /v2/webhooks opt-in sandbox integration suite (test-api)',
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
          throw new Error(`Refusing non-test-api request in webhooks integration test: ${url}`);
        }
        const headers = new Headers(init?.headers);
        expect(headers.has('idempotency-key')).toBe(false);
        const authHeader = headers.get('authorization') ?? '';
        expect(authHeader.startsWith('Bearer ')).toBe(false);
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

    it('verifies GET /v2/webhooks and GET /v2/webhooks/events wrapped { body, message } responses and mode scoping (OQ-E04-1)', async () => {
      const { client, requestedUrls } = createSandboxClient();

      try {
        const webhooks = await client.webhooks.list();
        expect(Array.isArray(webhooks)).toBe(true);

        for (const webhook of webhooks) {
          const resolvedId = getWebhookId(webhook);
          expect(typeof resolvedId).toBe('string');
          expect((resolvedId ?? '').length).toBeGreaterThan(0);
          expect(typeof webhook.name).toBe('string');
          expect(typeof webhook.url).toBe('string');
          expect(['test', 'live']).toContain(webhook.mode);
          expect(Array.isArray(webhook.events)).toBe(true);

          for (const entry of webhook.events) {
            if (typeof entry === 'string') {
              expect(entry.length).toBeGreaterThan(0);
            } else {
              expect(typeof entry.event).toBe('string');
              expect(entry.event.length).toBeGreaterThan(0);
              if (entry.channel !== undefined) {
                expect(typeof entry.channel).toBe('string');
              }
            }
          }
        }

        const events = await client.webhooks.listEvents();
        expect(Array.isArray(events)).toBe(true);
        expect(events.length).toBeGreaterThan(0);

        const catalogValues = new Set<string>();
        for (const entry of events) {
          expect(typeof entry.value).toBe('string');
          expect(entry.value.length).toBeGreaterThan(0);
          expect(typeof entry.label).toBe('string');
          expect(entry.label.length).toBeGreaterThan(0);
          expect(['transaction', 'transfer']).toContain(entry.resource);
          catalogValues.add(entry.value);
        }

        for (const expectedEvent of ['pay', 'refund', 'INITIATED', 'TRANSFERRED', 'FAILED']) {
          expect(
            catalogValues.has(expectedEvent),
            `Expected ${expectedEvent} in live catalog`,
          ).toBe(true);
        }

        expect([...new Set(requestedUrls)]).toEqual([
          'GET https://test-api.kashier.io/v2/webhooks',
          'GET https://test-api.kashier.io/v2/webhooks/events',
        ]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('verifies GET /v2/webhooks/records/{transaction,transfer}/{id} live availability or 404 normalization (OQ-E04-3)', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const nonexistentTxId = 'SDK-NONEXISTENT-TX-000000000';
      const nonexistentTransferId = 'SDK-NONEXISTENT-TR-000000000';

      let txRecordsRouteDeployed = false;
      try {
        const txRecords = await client.webhooks.listTransactionRecords(nonexistentTxId);
        txRecordsRouteDeployed = true;
        expect(Array.isArray(txRecords.body)).toBe(true);
        expect(txRecords.body).toEqual([]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        const notFound = err as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        if (!isUndeployedExpressRoute404(notFound, 'GET', '/v2/webhooks/records/transaction/')) {
          // Route is deployed and returned a resource-not-found 404 for the nonexistent ID
          txRecordsRouteDeployed = true;
        }
      }

      if (txRecordsRouteDeployed) {
        // Read-only lookup of a recent test transaction to inspect live WebhookDeliveryRecord shape
        try {
          const recentTxs = await client.orders.listTransactions({ page: 1, limit: 5 });
          const sampleTxId =
            recentTxs.body[0]?.transactionId ?? recentTxs.body[0]?.id ?? recentTxs.body[0]?._id;
          if (sampleTxId !== undefined) {
            try {
              const liveRecords = await client.webhooks.listTransactionRecords(sampleTxId);
              expect(Array.isArray(liveRecords.body)).toBe(true);
              const firstRecord = liveRecords.body?.[0];
              if (firstRecord !== undefined) {
                expect(typeof (firstRecord._id ?? firstRecord.id)).toBe('string');
              }
            } catch (lookupErr) {
              assertNoCredentialLeak(lookupErr, activeSecrets);
              if (!(lookupErr instanceof KashierNotFoundError)) {
                throw lookupErr;
              }
            }
          }
        } catch (err) {
          assertNoCredentialLeak(err, activeSecrets);
          throw err;
        }
      }

      try {
        const transferRecords = await client.webhooks.listTransferRecords(nonexistentTransferId);
        expect(Array.isArray(transferRecords.body)).toBe(true);
        expect(transferRecords.body).toEqual([]);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        const notFound = err as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        // Either Express undeployed-route HTML 404 or a deployed resource-not-found JSON 404
        const isExpress404 = isUndeployedExpressRoute404(
          notFound,
          'GET',
          '/v2/webhooks/records/transfer/',
        );
        expect(isExpress404 || typeof notFound.rawBody === 'object').toBe(true);
      }

      expect(requestedUrls).toContain(
        `GET https://test-api.kashier.io/v2/webhooks/records/transaction/${nonexistentTxId}`,
      );
      expect(requestedUrls).toContain(
        `GET https://test-api.kashier.io/v2/webhooks/records/transfer/${nonexistentTransferId}`,
      );
    }, 30_000);

    it('verifies test-mode create -> update -> test -> delete lifecycle (or sandbox mutation disablement) with 5-per-mode cap check and try/finally cleanup (OQ-E04-2, OQ-E04-4)', async () => {
      const { client, requestedUrls } = createSandboxClient();

      try {
        const beforeList = await client.webhooks.list();
        const beforeTestCount = beforeList.filter((w) => w.mode === 'test').length;
        expect(
          beforeTestCount,
          `Cannot run webhook lifecycle test: all 5 test-mode webhook slots are already occupied (${beforeTestCount}/5).`,
        ).toBeLessThan(5);

        let createdWebhookId: string | undefined;
        let deleted = false;

        try {
          const beforeCreateCalls = requestedUrls.length;
          let created: Webhook | undefined;

          try {
            created = await client.webhooks.create({
              name: 'SDK Sandbox Test Webhook',
              url: 'https://example.com/kashier-sdk-sandbox-webhook',
              events: ['pay', 'refund'],
              mode: 'test',
              headers: { 'X-SDK-Sandbox': '1' },
              isActive: true,
            });
          } catch (err) {
            assertNoCredentialLeak(err, activeSecrets);
            // Empirically observed on test-api.kashier.io: Kashier may temporarily disable webhook writes via HTTP 400
            expect(requestedUrls.length - beforeCreateCalls).toBe(1);
            expect(err).toBeInstanceOf(KashierValidationError);
            const validationErr = err as KashierValidationError;
            expect(validationErr.httpStatus).toBe(400);
            expect(validationErr.message).toMatch(SANDBOX_WEBHOOK_CHANGES_DISABLED_PATTERN);
          }

          if (created !== undefined) {
            createdWebhookId = getWebhookId(created);
            expect(typeof createdWebhookId).toBe('string');
            expect((createdWebhookId ?? '').length).toBeGreaterThan(0);
            expect(created.mode).toBe('test');

            const updated = await client.webhooks.update(createdWebhookId as string, {
              name: 'SDK Sandbox Test Webhook Updated',
              events: ['pay', 'capture'],
              headers: { 'X-SDK-Sandbox': '2' },
              isActive: false,
            });
            expect(updated.name).toBe('SDK Sandbox Test Webhook Updated');

            // OQ-E04-4: test empty {} body and ad-hoc override
            for (const testCall of [
              () => client.webhooks.test(createdWebhookId as string),
              () =>
                client.webhooks.test(createdWebhookId as string, {
                  url: 'https://example.com/kashier-sdk-sandbox-adhoc',
                  headers: { 'X-SDK-Adhoc': '1' },
                  event: 'pay',
                }),
            ]) {
              try {
                const testResult = await testCall();
                expect(typeof testResult).toBe('object');
                expect(testResult).not.toBeNull();
              } catch (err) {
                assertNoCredentialLeak(err, activeSecrets);
                expect(err).toBeInstanceOf(KashierNotFoundError);
                const notFound = err as KashierNotFoundError;
                expect(notFound.httpStatus).toBe(404);
                expect(isUndeployedExpressRoute404(notFound, 'POST', '/v2/webhooks/')).toBe(true);
              }
            }

            // OQ-E04-2: delete created test webhook
            const deleteAck = await client.webhooks.delete(createdWebhookId as string);
            deleted = true;
            expect(typeof deleteAck).toBe('object');
            expect(deleteAck).not.toBeNull();
          }
        } finally {
          if (createdWebhookId !== undefined && !deleted) {
            try {
              await client.webhooks.delete(createdWebhookId);
            } catch (cleanupErr) {
              assertNoCredentialLeak(cleanupErr, activeSecrets);
            }
          }
        }

        // Confirm merchant's test-mode webhook slot count is completely unchanged
        const afterList = await client.webhooks.list();
        const afterTestCount = afterList.filter((w) => w.mode === 'test').length;
        expect(afterTestCount).toBe(beforeTestCount);
      } catch (err) {
        assertNoCredentialLeak(err, activeSecrets);
        throw err;
      }
    }, 30_000);

    it('verifies invalid-ID error paths stop after 1 attempt (0 retries) on test-api.kashier.io with zero credential or signature leakage', async () => {
      const { client, requestedUrls } = createSandboxClient();
      const nonexistentId = '600000000000000000000000';

      const mutationProbes = [
        {
          name: 'update',
          expectedUrl: `PUT https://test-api.kashier.io/v2/webhooks/${nonexistentId}`,
          allowDisabled400: true,
          run: () => client.webhooks.update(nonexistentId, { isActive: false }),
        },
        {
          name: 'delete',
          expectedUrl: `DELETE https://test-api.kashier.io/v2/webhooks/${nonexistentId}`,
          allowDisabled400: true,
          run: () => client.webhooks.delete(nonexistentId),
        },
        {
          name: 'test',
          expectedUrl: `POST https://test-api.kashier.io/v2/webhooks/${nonexistentId}/test`,
          allowDisabled400: false,
          run: () => client.webhooks.test(nonexistentId),
        },
        {
          name: 'resendRecord',
          expectedUrl: `POST https://test-api.kashier.io/v2/webhooks/records/${nonexistentId}/resend`,
          allowDisabled400: true,
          run: () => client.webhooks.resendRecord(nonexistentId),
        },
      ] as const;

      for (const probe of mutationProbes) {
        const beforeCount = requestedUrls.length;
        let thrown: unknown;
        try {
          await probe.run();
        } catch (err) {
          thrown = err;
        }

        assertNoCredentialLeak(thrown, activeSecrets);
        expect(
          requestedUrls.length - beforeCount,
          `Expected exactly 1 HTTP attempt for ${probe.name}`,
        ).toBe(1);
        expect(requestedUrls[beforeCount]).toBe(probe.expectedUrl);
        expect(thrown, `Expected ${probe.name} to throw KashierApiError`).toBeInstanceOf(
          KashierApiError,
        );

        if (thrown instanceof KashierNotFoundError) {
          expect(thrown.httpStatus).toBe(404);
        } else if (probe.allowDisabled400 && thrown instanceof KashierValidationError) {
          expect(thrown.httpStatus).toBe(400);
          expect(thrown.message).toMatch(SANDBOX_WEBHOOK_CHANGES_DISABLED_PATTERN);
        } else {
          throw thrown;
        }
      }
    }, 30_000);
  },
);
