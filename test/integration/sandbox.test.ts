import { describe, expect, it } from 'vitest';
import { validateConfig } from '../../src/core/auth';
import { HttpClient } from '../../src/core/http';
import { Kashier, KashierApiError } from '../../src/index';
import { loadSandboxEnv } from './_env';

const { merchantId, secretKey, paymentApiKey, transferApiKey, hasSandboxCredentials } =
  loadSandboxEnv();

describe.skipIf(!hasSandboxCredentials)('Kashier opt-in sandbox integration harness', () => {
  it('instantiates a test-mode client and computes a valid Kashier-Hash', async () => {
    const client = new Kashier({
      merchantId: merchantId as string,
      secretKey: secretKey as string,
      paymentApiKey: paymentApiKey as string,
      transferApiKey,
      mode: 'test',
    });

    expect(client.mode).toBe('test');
    expect(client.merchantId).toBe(merchantId as string);

    const hash = await client.crypto.createOrderHash({
      orderReference: `sdk-smoke-${Date.now()}`,
      amount: '10',
      currency: 'EGP',
    });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reaches test-api.kashier.io via HttpClient without leaking credentials on error', async () => {
    const { credentials, clientConfig } = validateConfig({
      merchantId: merchantId as string,
      secretKey: secretKey as string,
      paymentApiKey: paymentApiKey as string,
      transferApiKey,
      mode: 'test',
    });
    const http = new HttpClient(credentials, clientConfig);

    try {
      const response = await http.request<unknown>({
        method: 'GET',
        host: 'api',
        path: '/v2/payment-links',
        auth: 'secretKey',
        query: { limit: 1 },
      });
      expect(response).toBeDefined();
    } catch (err) {
      expect(err).toBeInstanceOf(KashierApiError);
      const serialized = JSON.stringify((err as KashierApiError).toJSON());
      expect(serialized).not.toContain(credentials.secretKey);
      expect(serialized).not.toContain(credentials.paymentApiKey);
      if (credentials.transferApiKey !== undefined) {
        expect(serialized).not.toContain(credentials.transferApiKey);
      }
    }
  });
});
