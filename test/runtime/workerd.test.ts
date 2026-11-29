import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import { build } from 'tsdown';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIST_ESM_PATH = resolve('dist/index.mjs');

describe('Cloudflare Workers (workerd) runtime smoke suite', () => {
  let mf: Miniflare;
  let tempDir: string;

  beforeAll(async () => {
    const distCode = readFileSync(DIST_ESM_PATH, 'utf8');

    // Bundle internal HttpClient + validateConfig for workerd end-to-end fetch/Headers/AbortSignal verification
    tempDir = mkdtempSync(join(tmpdir(), 'kashier-workerd-'));
    await build({
      config: false,
      entry: {
        'http-bundle': resolve('src/core/http.ts'),
        'auth-bundle': resolve('src/core/auth.ts'),
      },
      format: ['esm'],
      dts: false,
      sourcemap: false,
      clean: true,
      outDir: tempDir,
      fixedExtension: true,
      tsconfig: resolve('tsconfig.build.json'),
      target: 'es2022',
      platform: 'neutral',
      logLevel: 'silent',
    });

    const coreModules = readdirSync(tempDir)
      .filter((file) => file.endsWith('.mjs'))
      .map((file) => ({
        type: 'ESModule' as const,
        path: file,
        contents: readFileSync(join(tempDir, file), 'utf8'),
      }));

    const workerScript = `
import {
  Kashier,
  createOrderHash,
  verifyHmacSha256Hex,
  KashierConfigError,
  KashierApiError,
} from './kashier-sdk.mjs';
import { HttpClient } from './http-bundle.mjs';
import { validateConfig } from './auth-bundle.mjs';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/smoke-public') {
      const client = new Kashier({
        merchantId: 'mid-0-1',
        secretKey: 'ksk_test_workerd_secret',
        paymentApiKey: '11111',
        mode: 'test',
        fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      });

      const boundHash = await client.crypto.createOrderHash({
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
      });
      const standaloneHash = await createOrderHash(
        { merchantId: 'mid-0-1', orderReference: '99', amount: '20', currency: 'EGP' },
        '11111',
      );
      const validVerify = await verifyHmacSha256Hex(
        '11111',
        '/?payment=mid-0-1.99.20.EGP',
        boundHash,
      );
      const invalidVerify = await verifyHmacSha256Hex(
        '11111',
        '/?payment=mid-0-1.99.20.EGP',
        '0'.repeat(64),
      );

      let configErrorRedacted = false;
      try {
        new Kashier({
          merchantId: 'mid-0-1',
          secretKey: 'ksk_live_must_not_leak',
          paymentApiKey: '11111',
          mode: 'test',
        });
      } catch (err) {
        configErrorRedacted =
          err instanceof KashierConfigError && !err.message.includes('ksk_live_must_not_leak');
      }

      const apiErr = new KashierApiError('Validation failed', {
        httpStatus: 400,
        endpoint: 'POST /v3/payment/sessions?debug=1',
        rawBody: { Authorization: 'ksk_test_workerd_secret', detail: 'bad' },
      });
      const apiJson = apiErr.toJSON();

      return Response.json({
        mode: client.mode,
        merchantId: client.merchantId,
        boundHash,
        standaloneHash,
        validVerify,
        invalidVerify,
        configErrorRedacted,
        apiErrorEndpoint: apiJson.endpoint,
        apiErrorRedactedAuth: apiJson.rawBody?.Authorization,
      });
    }

    if (url.pathname === '/smoke-http') {
      const seenRequests = [];

      const mockFetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenRequests.push({
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          apiKey: h.get('api-key') ?? '',
        });

        if (reqUrl.includes('/fail')) {
          return new Response(
            JSON.stringify({
              messages: { en: 'Unauthorized token ksk_test_workerd_secret' },
              error: { cause: 'INVALID_KEY' },
            }),
            { status: 401, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ status: 'FAILURE', code: '05' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      };

      const { credentials, clientConfig } = validateConfig({
        merchantId: 'mid-0-1',
        secretKey: 'ksk_test_workerd_secret',
        paymentApiKey: '11111',
        mode: 'test',
        fetch: mockFetch,
      });
      const http = new HttpClient(credentials, clientConfig);

      const okPayload = await http.request({
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: { amount: '20' },
        options: { headers: { Authorization: 'Bearer spoofed' } },
      });

      let authErrorName = '';
      let authErrorMessage = '';
      try {
        await http.request({
          method: 'GET',
          host: 'fep',
          path: '/v3/orders/fail',
          auth: 'secretKey',
        });
      } catch (err) {
        authErrorName = err.name;
        authErrorMessage = err.message;
      }

      // Verify default globalThis.fetch does not throw TypeError: Illegal invocation when custom fetch is omitted
      const origFetch = globalThis.fetch;
      let defaultFetchOk = false;
      globalThis.fetch = function strictGlobalFetch() {
        if (this !== globalThis && this !== undefined) {
          throw new TypeError('Illegal invocation');
        }
        return Promise.resolve(new Response(JSON.stringify({ defaultFetch: true }), { status: 200 }));
      };
      try {
        const defaultValidated = validateConfig({
          merchantId: 'mid-0-1',
          secretKey: 'ksk_test_workerd_secret',
          paymentApiKey: '11111',
          mode: 'test',
        });
        const defaultHttp = new HttpClient(defaultValidated.credentials, defaultValidated.clientConfig);
        const defaultRes = await defaultHttp.request({
          method: 'GET',
          host: 'api',
          path: '/v3/orders/ping',
          auth: 'secretKey',
        });
        defaultFetchOk = defaultRes?.defaultFetch === true;
      } finally {
        globalThis.fetch = origFetch;
      }

      return Response.json({
        seenRequests,
        okPayload,
        authErrorName,
        authErrorMessage,
        defaultFetchOk,
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};
`;

    mf = new Miniflare({
      compatibilityDate: '2025-01-01',
      modules: [
        { type: 'ESModule', path: 'index.mjs', contents: workerScript },
        { type: 'ESModule', path: 'kashier-sdk.mjs', contents: distCode },
        ...coreModules,
      ],
    });
  }, 30_000);

  afterAll(async () => {
    if (mf !== undefined) {
      await mf.dispose();
    }
    if (tempDir !== undefined) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('runs compiled dist/index.mjs inside workerd (Kashier, Web Crypto HMAC, and error redaction)', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-public');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      mode: string;
      merchantId: string;
      boundHash: string;
      standaloneHash: string;
      validVerify: boolean;
      invalidVerify: boolean;
      configErrorRedacted: boolean;
      apiErrorEndpoint: string;
      apiErrorRedactedAuth: string;
    };

    expect(data.mode).toBe('test');
    expect(data.merchantId).toBe('mid-0-1');
    expect(data.boundHash).toBe('606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec');
    expect(data.standaloneHash).toBe(data.boundHash);
    expect(data.validVerify).toBe(true);
    expect(data.invalidVerify).toBe(false);
    expect(data.configErrorRedacted).toBe(true);
    expect(data.apiErrorEndpoint).toBe('POST /v3/payment/sessions');
    expect(data.apiErrorRedactedAuth).toBe('[REDACTED]');
  });

  it('executes HttpClient + normalizeApiError end-to-end inside workerd over mocked and default fetch', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-http');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      seenRequests: Array<{ url: string; auth: string; apiKey: string }>;
      okPayload: { status: string; code: string };
      authErrorName: string;
      authErrorMessage: string;
      defaultFetchOk: boolean;
    };

    expect(data.seenRequests).toEqual([
      {
        url: 'https://test-api.kashier.io/v3/payment/sessions',
        auth: 'ksk_test_workerd_secret',
        apiKey: '11111',
      },
      {
        url: 'https://test-fep.kashier.io/v3/orders/fail',
        auth: 'ksk_test_workerd_secret',
        apiKey: '',
      },
    ]);
    expect(data.okPayload).toEqual({ status: 'FAILURE', code: '05' });
    expect(data.authErrorName).toBe('KashierAuthError');
    expect(data.authErrorMessage).toBe('Unauthorized token [REDACTED]');
    expect(data.defaultFetchOk).toBe(true);
  });
});
