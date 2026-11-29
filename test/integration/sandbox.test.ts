import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadDotEnvFile } from '../../scripts/probe-sandbox';
import { validateConfig } from '../../src/core/auth';
import { HttpClient } from '../../src/core/http';
import { Kashier, KashierApiError } from '../../src/index';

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
