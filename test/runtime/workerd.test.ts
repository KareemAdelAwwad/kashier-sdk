import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Miniflare } from 'miniflare';
import { build } from 'tsdown';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIST_DIR = resolve('dist');

describe('Cloudflare Workers (workerd) runtime smoke suite', () => {
  let mf: Miniflare;
  let tempDir: string;

  beforeAll(async () => {
    const distModules = readdirSync(DIST_DIR)
      .filter((file) => file.endsWith('.mjs'))
      .map((file) => ({
        type: 'ESModule' as const,
        path: file,
        contents: readFileSync(join(DIST_DIR, file), 'utf8'),
      }));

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
        path: `internal/${file}`,
        contents: readFileSync(join(tempDir, file), 'utf8'),
      }));

    const workerScript = `
import {
  Kashier,
  CARD_BRANDS,
  CUSTOMER_COMMUNICATION_CHANNELS,
  FEE_INTERACTION_SOURCES,
  PAYMENT_LINK_TYPES,
  RECURRING_INTERACTION_SOURCES,
  TOKEN_CHARGE_ERROR_CODES,
  TOKEN_CHARGE_OUTCOMES,
  createOrderHash,
  createTokenizationHash,
  getMinimumInstallmentAmount,
  getReconciliationStatus,
  getTokenChargeOutcome,
  hmacSha256Hex,
  isMeezaNotAllowed,
  isSafeToRetry,
  normalizeInstallmentBank,
  ORDER_MUTATION_OPERATIONS,
  verifyHmacSha256Hex,
  verifyRedirectSignature,
  parseRedirectParams,
  REDIRECT_SIGNATURE_FIELDS,
  KashierConfigError,
  KashierApiError,
  KashierSignatureError,
} from './index.mjs';
import * as webhooksSubpath from './webhooks.mjs';
import { HttpClient } from './internal/http-bundle.mjs';
import { validateConfig } from './internal/auth-bundle.mjs';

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

    if (url.pathname === '/smoke-sessions') {
      const paymentApiKey = 'workerd_redirect_secret_key_999';
      const seenSessionRequests = [];

      const sessionFetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenSessionRequests.push({
          method: init.method ?? 'GET',
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          apiKey: h.get('api-key') ?? '',
        });

        if (init.method === 'POST' && reqUrl.endsWith('/v3/payment/sessions')) {
          return new Response(
            JSON.stringify({
              _id: 'sess-workerd-1',
              sessionUrl: 'https://payments.kashier.io/session/sess-workerd-1?mode=test',
              status: 'CREATED',
              merchantId: 'mid-workerd-1',
              expireAt: '2026-12-01T00:00:00.000Z',
              failureAttempts: 0,
              capturedAmount: 0,
              refundedAmount: 0,
              paymentParams: {
                amount: 100,
                currency: 'EGP',
                order: 'ORD-WRK-1',
                merchantRedirect: 'https://merchant.example.com/cb',
              },
              history: [{ status: 'CREATED', date: '2026-11-29T00:00:00.000Z' }],
              webhookNotifications: [],
              createdAt: '2026-11-29T00:00:00.000Z',
              updatedAt: '2026-11-29T00:00:00.000Z',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (reqUrl.includes('/v3/payment/sessions/sess-workerd-1/payment')) {
          return new Response(
            JSON.stringify({
              message: 'Success',
              data: {
                sessionId: 'sess-workerd-1',
                status: 'PAID',
                createdAt: '2026-11-29T00:00:00.000Z',
                updatedAt: '2026-11-29T00:01:00.000Z',
                merchantId: 'mid-workerd-1',
                merchantOrderId: 'ORD-WRK-1',
                amount: '100',
                currency: 'EGP',
                method: 'card',
                orderId: 'KASH-WRK-1',
                paymentChannel: 'ONLINE',
                rfsDate: 'NA',
                lastTransactionType: 'PAYMENT',
                issuerAuthorizationCode: 'NA',
                history: [],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(
          JSON.stringify({
            data: [{ _id: 'sess-workerd-1', status: 'CREATED' }],
            pagination: { page: 1, limit: 10, total: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      };

      const client = new Kashier({
        merchantId: 'mid-workerd-1',
        secretKey: 'ksk_test_workerd_sessions_secret',
        paymentApiKey,
        mode: 'test',
        fetch: sessionFetch,
      });

      const created = await client.sessions.create({
        amount: '100',
        currency: 'EGP',
        order: 'ORD-WRK-1',
        expireAt: '2026-12-01T00:00:00.000Z',
        merchantRedirect: 'https://merchant.example.com/cb',
        customer: { email: 'worker@example.com' },
      });
      const listed = await client.sessions.list({ page: 1, limit: 10 });
      const statusDetails = await client.sessions.getStatus('sess-workerd-1');

      const canonical = REDIRECT_SIGNATURE_FIELDS.map((field) => {
        const vals = {
          paymentStatus: 'SUCCESS',
          merchantOrderId: 'ORD-WRK-1',
          orderId: 'KASH-WRK-1',
          cardBrand: '',
          amount: '100',
          currency: 'EGP',
        };
        return field + '=' + (vals[field] ?? 'null');
      }).join('&');
      const sig = await hmacSha256Hex(paymentApiKey, canonical);

      const callbackUrl =
        'https://merchant.example.com/cb?paymentStatus=SUCCESS&merchantOrderId=ORD-WRK-1' +
        '&orderId=KASH-WRK-1&cardBrand=&amount=100&currency=EGP&mode=test&signature=' +
        sig;

      const boundVerify = await client.sessions.verifyRedirectSignature(callbackUrl);
      const standaloneVerify = await verifyRedirectSignature(callbackUrl, paymentApiKey);
      const boundParsed = await client.sessions.parseRedirectParams(callbackUrl);
      const standaloneParsed = await parseRedirectParams(callbackUrl, paymentApiKey);

      const tamperedUrl = callbackUrl.replace('amount=100', 'amount=999');
      const tamperedVerify = await client.sessions.verifyRedirectSignature(tamperedUrl);
      let tamperedErrorCode = '';
      let tamperedLeakedKey = true;
      try {
        await client.sessions.parseRedirectParams(tamperedUrl);
      } catch (err) {
        if (err instanceof KashierSignatureError) {
          tamperedErrorCode = err.code ?? '';
          tamperedLeakedKey =
            err.message.includes(paymentApiKey) ||
            JSON.stringify(err.toJSON()).includes(paymentApiKey);
        }
      }

      let missingErrorCode = '';
      try {
        await parseRedirectParams('/cb?paymentStatus=SUCCESS', paymentApiKey);
      } catch (err) {
        if (err instanceof KashierSignatureError) {
          missingErrorCode = err.code ?? '';
        }
      }

      return Response.json({
        seenSessionRequests,
        createdId: created._id,
        listedCount: listed.data?.length ?? 0,
        statusValue: statusDetails.status,
        statusRfsDate: statusDetails.rfsDate,
        boundVerify,
        standaloneVerify,
        boundParsed,
        standaloneParsed,
        tamperedVerify,
        tamperedErrorCode,
        tamperedLeakedKey,
        missingErrorCode,
      });
    }

    if (url.pathname === '/smoke-orders') {
      const seenOrderRequests = [];
      const orderFetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenOrderRequests.push({
          method: init.method ?? 'GET',
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          hasIdempotencyKey: h.has('idempotency-key'),
          body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        });

        if (reqUrl.includes('/v3/payment/orders')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              data: [
                {
                  merchantOrderId: 'ORD-WRK-FAIL',
                  orderId: 'NA',
                  status: 'FAILED',
                  transactions: [
                    { operation: '3dsecure_verify', status: 'SUCCESS', reconcilation: 'NA' },
                    { operation: 'pay', status: 'FAILURE', reconcilation: 'OK' },
                  ],
                },
                {
                  merchantOrderId: 'ORD-WRK-UNK',
                  orderId: 'KASH-WRK-UNK',
                  status: 'UNKNOWN',
                  reconcilation: 'NA',
                  transactions: [],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (reqUrl.includes('/v2/aggregator/transactions/TX-WRK-1')) {
          return new Response(
            JSON.stringify({
              message: 'Transaction fetched',
              body: {
                transactionId: 'TX-WRK-1',
                amount: 250,
                currency: 'EGP',
                status: 'SUCCESS',
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (reqUrl.includes('/v2/aggregator/transactions')) {
          return new Response(
            JSON.stringify({
              body: [{ transactionId: 'TX-WRK-1', amount: 250, currency: 'EGP' }],
              pagination: { total: 1, page: 1, limit: 25, pages: 1, lastPage: 1 },
              message: 'Transactions retrieved',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        if (reqUrl.includes('/v3/payment/export')) {
          return new Response(
            JSON.stringify({
              messages: { en: 'Export queued', ar: 'جاري التصدير' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(
          JSON.stringify({
            status: 'SUCCESS',
            response: { status: 'SUCCESS' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      };

      const client = new Kashier({
        merchantId: 'mid-workerd-orders',
        secretKey: 'ksk_test_workerd_orders_secret',
        paymentApiKey: 'workerd_orders_pay_key',
        mode: 'test',
        fetch: orderFetch,
      });

      const searchRes = await client.orders.search({ search: 'ORD-WRK' });
      const failedOrder = searchRes.data[0];
      const unknownOrder = searchRes.data[1];

      const listTxRes = await client.orders.listTransactions({ page: 1, limit: 5 });
      const txDetail = await client.orders.getTransaction('TX-WRK-1');
      const exportRes = await client.orders.exportTransactions({ status: 'CAPTURED' });

      const standaloneFailed = getReconciliationStatus(failedOrder);
      const boundFailed = client.orders.getReconciliationStatus(failedOrder);
      const safeFailed = isSafeToRetry(failedOrder);
      const safeUnknown = client.orders.isSafeToRetry(unknownOrder);

      const refundRes = await client.orders.refund('ORD-WRK-1', {
        amount: 25,
        targetTransactionId: 'TX-WRK-1',
        reason: 'workerd-refund',
      });
      const voidRes = await client.orders.void('ORD-WRK-1', { reason: 'workerd-void' });
      const captureRes = await client.orders.capture('ORD-WRK-1', {
        amount: 10,
        autoVoid: true,
      });
      const reverseRes = await client.orders.reverse('ORD-WRK-1', { reason: 'workerd-pos' });

      return Response.json({
        operations: ORDER_MUTATION_OPERATIONS,
        seenOrderRequests,
        listTxCount: listTxRes.body.length,
        txDetailId: txDetail.transactionId,
        txDetailAmount: txDetail.amount,
        exportEn: exportRes.messages?.en,
        standaloneFailed,
        boundFailed,
        safeFailed,
        safeUnknown,
        statuses: [refundRes.status, voidRes.status, captureRes.status, reverseRes.status],
      });
    }

    if (url.pathname === '/smoke-webhooks') {
      const {
        verifyPaymentWebhook,
        parsePaymentWebhook,
        verifyPayoutWebhook,
        parsePayoutWebhook,
        verifyWebhook,
        parseWebhook,
        getPayoutFinalityStatus,
        isPayoutFinal,
        KashierSignatureError: SubpathSignatureError,
        KashierConfigError: SubpathConfigError,
      } = webhooksSubpath;

      const officialPaymentPayload = {
        event: 'pay',
        data: {
          amount: 1,
          channel: 'online | e-commerce',
          currency: 'EGP',
          kashierOrderId: '9ad06b17-755b-4e21-9774-aff3e2726ac9',
          merchantOrderId: '1653481557813',
          method: 'card',
          orderReference: 'TEST-ORD-38855',
          status: 'SUCCESS',
          transactionId: 'TX-249893963',
          transactionResponseCode: '00',
          signatureKeys: [
            'transactionId',
            'amount',
            'currency',
            'status',
            'merchantOrderId',
            'kashierOrderId',
            'orderReference',
            'method',
            'channel',
            'transactionResponseCode',
          ],
          hash: 'ignored_body_hash',
        },
      };
      const officialRaw = JSON.stringify(officialPaymentPayload);
      const officialBytes = new TextEncoder().encode(officialRaw);
      const officialSig = '9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4';

      const paymentStringOk = await verifyPaymentWebhook(
        { rawBody: officialRaw, signature: officialSig },
        '11111',
      );
      const paymentParsed = await parsePaymentWebhook(
        { rawBody: officialBytes, signature: officialSig },
        ' 11111 ',
      );

      const transferKey = 'workerd_transfer_secret_888';
      const payoutPayload = {
        merchantTransferId: 'TR-WRK-1 | instant!',
        method: 'wallet',
        amount: 75,
        merchantId: 'MID-TEST-REDACTED',
        status: 'TRANSFERRED',
        openForReturn: false,
        signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
      };
      const payoutRaw = JSON.stringify(payoutPayload);
      const payoutCanonical = payoutPayload.signatureKeys
        .map((k) => k + '=' + String(payoutPayload[k]))
        .join('&');
      const payoutSig = await hmacSha256Hex(transferKey, payoutCanonical);

      const payoutOk = await verifyPayoutWebhook(
        { rawBody: payoutRaw, signature: payoutSig },
        transferKey,
      );
      const payoutParsed = await parsePayoutWebhook(
        { rawBody: new TextEncoder().encode(payoutRaw), signature: payoutSig },
        transferKey,
      );

      const unifiedPayment = await parseWebhook(
        { rawBody: officialRaw, signature: officialSig },
        { paymentApiKey: '11111', transferApiKey: transferKey },
      );
      const unifiedPayout = await parseWebhook(
        { rawBody: payoutRaw, signature: payoutSig },
        { paymentApiKey: '11111', transferApiKey: transferKey },
      );
      const unifiedVerifyFalse = await verifyWebhook(
        { rawBody: '{"unknown":true}', signature: 'a'.repeat(64) },
        { paymentApiKey: '11111', transferApiKey: transferKey },
      );

      const finalityFinal = getPayoutFinalityStatus(payoutParsed);
      const finalityReturnable = getPayoutFinalityStatus({
        status: 'TRANSFERRED',
        openForReturn: true,
      });
      const finalityOmitted = getPayoutFinalityStatus({ status: 'TRANSFERRED' });
      const finalityFailed = isPayoutFinal({ status: 'FAILED' });

      const wrongSig = 'c'.repeat(64);
      let mismatchCode = '';
      let secretLeaked = true;
      try {
        await parsePayoutWebhook({ rawBody: payoutRaw, signature: wrongSig }, transferKey);
      } catch (err) {
        if (err instanceof SubpathSignatureError) {
          mismatchCode = err.code ?? '';
          const serialized = JSON.stringify(err.toJSON());
          secretLeaked =
            err.message.includes(transferKey) ||
            err.message.includes(wrongSig) ||
            serialized.includes(transferKey) ||
            serialized.includes(wrongSig);
        }
      }

      let configErrOk = false;
      try {
        await parsePaymentWebhook({ rawBody: officialRaw, signature: officialSig }, '   ');
      } catch (err) {
        configErrOk = err instanceof SubpathConfigError;
      }

      return Response.json({
        subpathExportCount: Object.keys(webhooksSubpath).length,
        subpathHasKashier: 'Kashier' in webhooksSubpath,
        subpathHasHttpClient: 'HttpClient' in webhooksSubpath,
        paymentStringOk,
        paymentEvent: paymentParsed.event,
        paymentChannel: paymentParsed.data.channel,
        payoutOk,
        payoutStatus: payoutParsed.status,
        unifiedPaymentKind: unifiedPayment.kind,
        unifiedPayoutKind: unifiedPayout.kind,
        unifiedVerifyFalse,
        finalityFinalOutcome: finalityFinal.outcome,
        finalityFinalBool: isPayoutFinal(payoutParsed),
        finalityReturnableOutcome: finalityReturnable.outcome,
        finalityReturnableBool: isPayoutFinal({ status: 'TRANSFERRED', openForReturn: true }),
        finalityOmittedOutcome: finalityOmitted.outcome,
        finalityFailed,
        mismatchCode,
        secretLeaked,
        configErrOk,
      });
    }

    if (url.pathname === '/smoke-webhooks-client') {
      const seenRequests = [];
      const webhooksFetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenRequests.push({
          method: init.method ?? 'GET',
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          hasIdempotencyKey: h.has('idempotency-key'),
          body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        });

        if (init.method === 'GET' && reqUrl.endsWith('/v2/webhooks')) {
          return new Response(
            JSON.stringify([
              {
                _id: 'wh_wrk_1',
                name: 'Worker Hook',
                url: 'https://worker.example.com/hook',
                events: ['pay'],
                mode: 'test',
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'POST' && reqUrl.endsWith('/v2/webhooks')) {
          return new Response(
            JSON.stringify({
              _id: 'wh_wrk_2',
              name: 'Created Hook',
              url: 'https://worker.example.com/hook',
              events: ['pay', 'TRANSFERRED'],
              mode: 'test',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'GET' && reqUrl.endsWith('/v2/webhooks/events')) {
          return new Response(
            JSON.stringify([{ value: 'pay', label: 'Payment', resource: 'transaction' }]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'PUT' && reqUrl.includes('/v2/webhooks/wh_wrk_2')) {
          return new Response(
            JSON.stringify({
              _id: 'wh_wrk_2',
              name: 'Updated Hook',
              url: 'https://worker.example.com/hook',
              events: ['pay'],
              mode: 'test',
              isActive: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'DELETE' && reqUrl.includes('/v2/webhooks/wh_wrk_2')) {
          return new Response(JSON.stringify({ deleted: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (reqUrl.includes('/v2/webhooks/records/transaction/')) {
          return new Response(
            JSON.stringify({ success: true, body: [{ _id: 'rec_tx_wrk', status: 'delivered' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.includes('/v2/webhooks/records/transfer/')) {
          return new Response(
            JSON.stringify({ success: true, body: [{ id: 'rec_tr_wrk', status: 'failed' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.endsWith('/resend')) {
          return new Response(
            JSON.stringify({ recordId: 'rec_wrk_2', status: 'delivered', lastResponseStatus: 200 }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({ success: true, statusCode: 200, latencyMs: 12 }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      };

      const transferKey = 'workerd_bound_transfer_secret_777';
      const clientWithTransfer = new Kashier({
        merchantId: 'mid-workerd-wh',
        secretKey: 'ksk_test_workerd_wh_secret',
        paymentApiKey: '11111',
        transferApiKey: transferKey,
        mode: 'test',
        fetch: webhooksFetch,
      });
      const clientWithoutTransfer = new Kashier({
        merchantId: 'mid-workerd-wh-no-tr',
        secretKey: 'ksk_test_workerd_wh_secret_2',
        paymentApiKey: '11111',
        mode: 'test',
        fetch: webhooksFetch,
      });

      const listed = await clientWithTransfer.webhooks.list();
      const created = await clientWithTransfer.webhooks.create({
        name: 'Created Hook',
        url: 'https://worker.example.com/hook',
        events: ['pay', 'TRANSFERRED'],
        headers: { 'X-A': '1', 'X-Skip': undefined },
      });
      const events = await clientWithTransfer.webhooks.listEvents();
      const updated = await clientWithTransfer.webhooks.update('wh_wrk_2', {
        name: 'Updated Hook',
        isActive: false,
      });
      const txRecords = await clientWithTransfer.webhooks.listTransactionRecords('TX-WRK-1');
      const trRecords = await clientWithTransfer.webhooks.listTransferRecords('TR-WRK-1');
      const resent = await clientWithTransfer.webhooks.resendRecord('rec_tr_wrk');
      const tested = await clientWithTransfer.webhooks.test('wh_wrk_2');
      const deleted = await clientWithTransfer.webhooks.delete('wh_wrk_2');

      const officialRaw = JSON.stringify({
        event: 'pay',
        data: {
          amount: 1,
          channel: 'online | e-commerce',
          currency: 'EGP',
          kashierOrderId: '9ad06b17-755b-4e21-9774-aff3e2726ac9',
          merchantOrderId: '1653481557813',
          method: 'card',
          orderReference: 'TEST-ORD-38855',
          status: 'SUCCESS',
          transactionId: 'TX-249893963',
          transactionResponseCode: '00',
          signatureKeys: [
            'transactionId',
            'amount',
            'currency',
            'status',
            'merchantOrderId',
            'kashierOrderId',
            'orderReference',
            'method',
            'channel',
            'transactionResponseCode',
          ],
        },
      });
      const officialSig = '9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4';

      const payoutPayload = {
        merchantTransferId: 'TR-BOUND-1',
        method: 'wallet',
        amount: 42,
        merchantId: 'mid-workerd-wh',
        status: 'TRANSFERRED',
        openForReturn: false,
        signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
      };
      const payoutRaw = JSON.stringify(payoutPayload);
      const payoutSig = await hmacSha256Hex(
        transferKey,
        payoutPayload.signatureKeys.map((k) => k + '=' + String(payoutPayload[k])).join('&'),
      );

      const boundPayOk = await clientWithTransfer.webhooks.verifyPayment({
        rawBody: officialRaw,
        signature: officialSig,
      });
      const boundPayParsed = await clientWithTransfer.webhooks.parsePayment({
        rawBody: officialRaw,
        signature: officialSig,
      });
      const boundPayoutOk = await clientWithTransfer.webhooks.verifyPayout({
        rawBody: payoutRaw,
        signature: payoutSig,
      });
      const boundPayoutParsed = await clientWithTransfer.webhooks.parsePayout({
        rawBody: payoutRaw,
        signature: payoutSig,
      });
      const boundUnified = await clientWithTransfer.webhooks.verifyAndParse({
        rawBody: payoutRaw,
        signature: payoutSig,
      });
      const boundFinality = clientWithTransfer.webhooks.getPayoutFinalityStatus(boundPayoutParsed);
      const boundIsFinal = clientWithTransfer.webhooks.isPayoutFinal(boundPayoutParsed);

      const noTransferVerifyPayout = await clientWithoutTransfer.webhooks.verifyPayout({
        rawBody: payoutRaw,
        signature: payoutSig,
      });
      const noTransferUnifiedVerify = await clientWithoutTransfer.webhooks.verify({
        rawBody: payoutRaw,
        signature: payoutSig,
      });
      let noTransferParsePayoutConfigErr = false;
      try {
        await clientWithoutTransfer.webhooks.parsePayout({
          rawBody: payoutRaw,
          signature: payoutSig,
        });
      } catch (err) {
        noTransferParsePayoutConfigErr = err instanceof KashierConfigError;
      }

      return Response.json({
        frozen: Object.isFrozen(clientWithTransfer.webhooks),
        methodCount: Object.keys(clientWithTransfer.webhooks).length,
        seenRequests,
        listedCount: listed.length,
        createdId: created._id,
        eventsCount: events.length,
        updatedName: updated.name,
        txSuccess: txRecords.success,
        trSuccess: trRecords.success,
        resentId: resent.recordId,
        testedOk: tested.success,
        deletedOk: deleted.deleted,
        boundPayOk,
        boundPayEvent: boundPayParsed.event,
        boundPayoutOk,
        boundUnifiedKind: boundUnified.kind,
        boundFinalityOutcome: boundFinality.outcome,
        boundIsFinal,
        noTransferVerifyPayout,
        noTransferUnifiedVerify,
        noTransferParsePayoutConfigErr,
      });
    }

    if (url.pathname === '/smoke-tokens') {
      const seenTokenRequests = [];
      const rawPan = '4111111111111111';
      const rawCvv = '8492';
      const paymentApiKey = 'workerd_tokens_pay_key_555';

      const tokensFetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenTokenRequests.push({
          method: init.method ?? 'GET',
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          kashierHash: h.get('kashier-hash') ?? '',
          hasIdempotencyKey: h.has('idempotency-key'),
        });

        if (init.method === 'GET' && reqUrl.includes('/v3/cards/customer')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: {
                paymentMethods: [
                  { type: 'CARD', card: { cardToken: 'tok_wrk_1', cardBrand: 'Visa' } },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'GET' && reqUrl.includes('/v3/cards/tokens/tok_wrk_1')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: {
                paymentMethod: { type: 'CARD', card: { cardToken: 'tok_wrk_1', number: '411111******1111' } },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'DELETE' && reqUrl.includes('/v3/cards/tokens/tok_wrk_1')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: { token: 'tok_wrk_1', merchantId: 'mid-workerd-tok', customerReference: 'CUST-WRK-1' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'POST' && reqUrl.endsWith('/v3/cards/tokens')) {
          return new Response(
            JSON.stringify({
              messages: { en: 'Rejected card ' + rawPan },
              card: { number: rawPan, securityCode: rawCvv },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'GET' && reqUrl.includes('/v3/payment/tokenization/tokens/export')) {
          const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x2a]);
          return new Response(bytes, {
            status: 200,
            headers: {
              'content-type': 'application/octet-stream',
              'content-disposition': 'attachment; filename="tokens.xlsx"',
            },
          });
        }
        if (init.method === 'GET' && reqUrl.includes('/v3/payment/tokenization/tokens')) {
          return new Response(
            JSON.stringify({
              message: 'Success',
              data: [{ token: 'tok_wrk_1', agreementId: 'AGR-WRK-1', agreementExpiry: 'N/A' }],
              pagination: { total: 1, page: 1, limit: 10, pages: 1 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'DELETE' && reqUrl.includes('/v3/payment/tokenization/tokens/tok_wrk_1')) {
          return new Response(
            JSON.stringify({ status: 'SUCCESS', message: 'Deleted' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'POST' && reqUrl.endsWith('/v3/orders')) {
          const parsedBody = JSON.parse(init.body);
          if (parsedBody.interactionSource === 'ECOMMERCE') {
            return new Response(
              JSON.stringify({
                status: 'SUCCESS',
                response: {
                  status: 'AUTHENTICATION_INITIATED',
                  transactionResponseCode: 'AUTHENTICATION_IN_PROGRESS',
                  authentication: { redirectUrl: 'https://acs.example.com/wrk-3ds' },
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (parsedBody.order?.reference === 'ORD-WRK-MEEZA') {
            return new Response(
              JSON.stringify({
                status: 'FAILURE',
                messages: { en: 'MEEZA_NOT_ALLOWED' },
                response: { status: 'FAILED', result: 'FAILURE', transactionResponseCode: 'MEEZA_NOT_ALLOWED' },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              response: { status: 'CAPTURED', result: 'SUCCESS', transactionResponseCode: '00' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'POST' && reqUrl.endsWith('/v3/payment/sessions')) {
          return new Response(
            JSON.stringify({
              _id: 'sess-rec-wrk-1',
              sessionUrl: 'https://payments.kashier.io/session/sess-rec-wrk-1?mode=test',
              status: 'CREATED',
              merchantId: 'mid-workerd-tok',
              expireAt: '2026-12-31T00:00:00.000Z',
              failureAttempts: 0,
              capturedAmount: 0,
              refundedAmount: 0,
              paymentParams: {
                amount: 100,
                currency: 'EGP',
                order: 'ORD-REC-SESS-1',
                merchantRedirect: 'https://merchant.example.com/cb',
              },
              history: [],
              webhookNotifications: [],
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      };

      const client = new Kashier({
        merchantId: 'mid-workerd-tok',
        secretKey: 'ksk_test_workerd_tokens_secret',
        paymentApiKey,
        mode: 'test',
        fetch: tokensFetch,
      });

      const custList = await client.tokens.listByCustomer('CUST-WRK-1');
      const custGet = await client.tokens.get('tok_wrk_1', { customerReference: 'CUST-WRK-1' });
      const custDel = await client.tokens.deleteByCustomer('tok_wrk_1', 'CUST-WRK-1');

      let createRedactedOk = false;
      try {
        await client.tokens.create({
          customerReference: 'CUST-WRK-1',
          card: {
            number: rawPan,
            expiry: { month: '12', year: '2029' },
            securityCode: rawCvv,
          },
        });
      } catch (err) {
        const serialized = JSON.stringify(err.toJSON());
        createRedactedOk =
          err instanceof KashierApiError &&
          !err.message.includes(rawPan) &&
          !serialized.includes(rawPan) &&
          !serialized.includes(rawCvv);
      }

      const merchantList = await client.tokens.list({ page: 1, limit: 10, sortType: -1 });
      const exported = await client.tokens.export();
      const merchantDel = await client.tokens.delete('tok_wrk_1');

      const citRes = await client.tokens.charge({
        interactionSource: 'ECOMMERCE',
        cardToken: 'tok_wrk_1',
        securityCode: '734',
        order: { reference: 'ORD-WRK-CIT', amount: '20.00', currency: 'EGP' },
        customer: { reference: 'CUST-WRK-1' },
      });
      const mitRes = await client.tokens.charge({
        interactionSource: 'CONTAUTH',
        cardToken: 'tok_wrk_1',
        agreement: { id: 'AGR-WRK-1' },
        order: { reference: 'ORD-WRK-MIT', amount: '50', currency: 'EGP' },
        customer: { reference: 'CUST-WRK-1' },
      });
      const meezaRes = await client.tokens.charge({
        interactionSource: 'CONTAUTH',
        cardToken: 'tok_wrk_meeza',
        agreement: { id: 'AGR-WRK-1' },
        order: { reference: 'ORD-WRK-MEEZA', amount: '50', currency: 'EGP' },
        customer: { reference: 'CUST-WRK-1' },
      });

      const citOutcome = getTokenChargeOutcome(citRes);
      const mitOutcome = client.tokens.getChargeOutcome(mitRes);
      const meezaOutcome = getTokenChargeOutcome(meezaRes);

      const recSession = await client.sessions.create({
        amount: '100',
        currency: 'EGP',
        order: 'ORD-REC-SESS-1',
        expireAt: '2026-12-31T00:00:00.000Z',
        merchantRedirect: 'https://merchant.example.com/cb',
        saveCard: 'forced',
        interactionSource: 'RECURRING',
        agreement: {
          type: 'RECURRING',
          paymentFrequency: 'MONTHLY',
          amountVariability: 'FIXED',
        },
        customer: { reference: 'CUST-WRK-1', email: 'rec@example.com' },
      });

      let missingCustomerRefGuardOk = false;
      try {
        await client.sessions.create({
          amount: '100',
          currency: 'EGP',
          order: 'ORD-REC-BAD',
          expireAt: '2026-12-31T00:00:00.000Z',
          merchantRedirect: 'https://merchant.example.com/cb',
          saveCard: 'forced',
          customer: { email: 'no-ref@example.com' },
        });
      } catch (err) {
        missingCustomerRefGuardOk = err instanceof KashierConfigError;
      }

      const expectedTokenHash = await createTokenizationHash(
        { merchantId: 'mid-workerd-tok', customerReference: 'CUST-WRK-1' },
        paymentApiKey,
      );
      const expectedCitOrderHash = await createOrderHash(
        {
          merchantId: 'mid-workerd-tok',
          orderReference: 'ORD-WRK-CIT',
          amount: '20.00',
          currency: 'EGP',
          customerReference: 'CUST-WRK-1',
        },
        paymentApiKey,
      );

      return Response.json({
        frozen: Object.isFrozen(client.tokens),
        methodCount: Object.keys(client.tokens).length,
        constantsOk:
          CARD_BRANDS.includes('MEEZA') &&
          RECURRING_INTERACTION_SOURCES.includes('CONTAUTH') &&
          TOKEN_CHARGE_ERROR_CODES.MEEZA_NOT_ALLOWED === 'MEEZA_NOT_ALLOWED' &&
          TOKEN_CHARGE_OUTCOMES.includes('authentication_required'),
        webhooksSubpathIsolated:
          Object.keys(webhooksSubpath).length === 15 &&
          !('getTokenChargeOutcome' in webhooksSubpath) &&
          !('isMeezaNotAllowed' in webhooksSubpath),
        custListCount: custList.response?.paymentMethods?.length ?? 0,
        custGetToken: custGet.response?.paymentMethod?.card?.cardToken,
        custDelStatus: custDel.status,
        createRedactedOk,
        merchantListCount: merchantList.data?.length ?? 0,
        exportIsUint8Array: exported.data instanceof Uint8Array,
        exportBytes: Array.from(exported.data),
        exportContentType: exported.contentType,
        exportContentDisposition: exported.contentDisposition,
        merchantDelStatus: merchantDel.status,
        citOutcome: citOutcome.outcome,
        citRequires3DS: citOutcome.requires3DS,
        citRedirectUrl: citOutcome.redirectUrl,
        mitOutcome: mitOutcome.outcome,
        mitIsCaptured: mitOutcome.isCaptured,
        meezaOutcome: meezaOutcome.outcome,
        meezaFlagRoot: isMeezaNotAllowed(meezaRes),
        meezaFlagBound: client.tokens.isMeezaNotAllowed(meezaRes),
        recSessionId: recSession._id,
        missingCustomerRefGuardOk,
        expectedTokenHash,
        expectedCitOrderHash,
        seenTokenRequests,
      });
    }

    if (url.pathname === '/smoke-e06') {
      const seenE06Requests = [];
      const e06Fetch = async (input, init) => {
        const reqUrl = String(input);
        const h = init.headers;
        seenE06Requests.push({
          method: init.method ?? 'GET',
          url: reqUrl,
          auth: h.get('authorization') ?? '',
          apiKey: h.get('api-key') ?? '',
          kashierHash: h.get('kashier-hash') ?? '',
          hasIdempotencyKey: h.has('idempotency-key'),
        });

        if (init.method === 'POST' && reqUrl.endsWith('/v2/customers')) {
          return new Response(
            JSON.stringify({
              body: {
                _id: 'cust_wrk_1',
                customerId: 'C-WRK-100',
                name: 'Worker Customer',
                preferredCommunicationChannel: 'email',
              },
              message: 'success',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'GET' && reqUrl.includes('/v2/customers')) {
          return new Response(
            JSON.stringify({
              body: {
                customers: [{ _id: 'cust_wrk_1', customerId: 'C-WRK-100', name: 'Worker Customer' }],
                totalCustomers: 1,
                page: 1,
                limit: 10,
              },
              message: 'success',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'POST' && reqUrl.endsWith('/v2/payment-link')) {
          return new Response(
            JSON.stringify({
              data: {
                _id: 'pl_wrk_1',
                paymentLinkId: 'PL-WRK-1',
                totalAmount: 200,
                currency: 'EGP',
                state: 'submitted',
                paymentType: 'simple',
              },
              message: 'success',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (init.method === 'GET' && reqUrl.endsWith('/v2/payment-link/PL-WRK-1')) {
          return new Response(
            JSON.stringify({
              data: {
                _id: 'pl_wrk_1',
                paymentLinkId: 'PL-WRK-1',
                totalAmount: 200,
                currency: 'EGP',
              },
              exchangeRateServiceAvailable: true,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.endsWith('/v2/constants/banks')) {
          return new Response(
            JSON.stringify({
              bankNames: [
                {
                  ar: 'البنك التجاري الدولي',
                  en: 'Commercial International Bank',
                  Abbreviation: 'CIB',
                },
              ],
              banks: [
                {
                  'Bank Name': 'Commercial International Bank',
                  Abbreviation: 'CIB',
                  'Branch Code': 1,
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.includes('/v2/payment-fees/calculate')) {
          return new Response(
            JSON.stringify({ amount: 100, fees: 2.5, totalAmount: 102.5 }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.includes('/v3/payment/exchange-rate')) {
          return new Response(
            JSON.stringify({
              success: true,
              timestamp: 1733068800,
              base: 'USD',
              date: '2026-12-01',
              rates: { EGP: 49.5 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.includes('/merchant/installments/banks/plans')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              body: [
                {
                  fiId: 'FI-CIB',
                  bankName: 'CIB',
                  minimunInstallmentAmount: 500,
                  banknSystemID: 'SYS-CIB-WRK',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (reqUrl.includes('/merchant/installments/plans')) {
          return new Response(
            JSON.stringify({
              status: 'SUCCESS',
              body: [
                {
                  fiId: 'FI-CIB',
                  bankName: 'CIB',
                  'Minimum installment amount': 500,
                  plans: [{ 'Merchant Plan ID': 'PLAN-WRK-6M' }],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ unexpected: reqUrl }), { status: 500 });
      };

      const client = new Kashier({
        merchantId: 'mid-workerd-e06',
        secretKey: 'ksk_test_workerd_e06_secret',
        paymentApiKey: 'workerd_e06_pay_key',
        mode: 'test',
        fetch: e06Fetch,
      });

      const createdCustomer = await client.customers.create({
        name: 'Worker Customer',
        preferredCommunicationChannel: 'email',
      });
      const listedCustomers = await client.customers.list({ page: 1, limit: 10 });

      const createdLink = await client.paymentLinks.create({
        totalAmount: 200,
        currency: 'EGP',
        description: 'Worker invoice',
        paymentType: 'simple',
        state: 'submitted',
        isManualCapture: false,
        customer: { name: 'Worker Customer' },
      });
      const fetchedLink = await client.paymentLinks.get('PL-WRK-1');

      const banks = await client.reference.listBanks({
        headers: { Authorization: 'Bearer spoofed_auth', 'api-key': 'spoofed' },
      });
      const fees = await client.reference.calculateFees({
        amount: 100,
        interactionSource: 'ECOMMERCE',
      });
      const rate = await client.reference.getExchangeRate({ from: 'usd', to: 'egp' });
      const instBanks = await client.reference.getInstallmentBanks({ amount: 1500 });
      const instPlans = await client.reference.getInstallmentPlans({
        amount: 1500,
        fiId: 'FI-CIB',
      });

      const rawBank = instBanks.body?.[0];
      const rawPlanGroup = instPlans.body?.[0];
      const minStep1Root = getMinimumInstallmentAmount(rawBank);
      const minStep2Bound = client.reference.getMinimumInstallmentAmount(rawPlanGroup);
      const normalizedBank = normalizeInstallmentBank(rawBank);
      const normalizedBankBound = client.reference.normalizeInstallmentBank(rawBank);

      return Response.json({
        clientKeyCount: Object.keys(client).length,
        frozenAll:
          Object.isFrozen(client.customers) &&
          Object.isFrozen(client.paymentLinks) &&
          Object.isFrozen(client.reference),
        referenceMethodCount: Object.keys(client.reference).length,
        constantsOk:
          CUSTOMER_COMMUNICATION_CHANNELS.includes('email') &&
          PAYMENT_LINK_TYPES.includes('simple') &&
          FEE_INTERACTION_SOURCES.includes('ECOMMERCE'),
        webhooksSubpathIsolated:
          Object.keys(webhooksSubpath).length === 15 &&
          !('FEE_INTERACTION_SOURCES' in webhooksSubpath) &&
          !('getMinimumInstallmentAmount' in webhooksSubpath) &&
          !('normalizeInstallmentBank' in webhooksSubpath) &&
          !('CUSTOMER_COMMUNICATION_CHANNELS' in webhooksSubpath) &&
          !('PAYMENT_LINK_TYPES' in webhooksSubpath),
        createdCustomerId: createdCustomer.body.customerId,
        listedCustomersCount: listedCustomers.body.customers.length,
        createdLinkId: createdLink.data?.paymentLinkId,
        fetchedLinkExchangeAvail: fetchedLink.exchangeRateServiceAvailable,
        banksShortCode: banks.bankNames?.[0]?.Abbreviation,
        feesValue: fees.fees,
        exchangeRateSuccess: rate.success,
        exchangeRateEgp: rate.rates.EGP,
        minStep1Root,
        minStep2Bound,
        normalizedMin: normalizedBank.minimumInstallmentAmount,
        normalizedSysId: normalizedBank.bankSystemId,
        normalizedBoundMatches:
          normalizedBankBound.minimumInstallmentAmount === normalizedBank.minimumInstallmentAmount &&
          normalizedBankBound.bankSystemId === normalizedBank.bankSystemId,
        rawBankUnmutated: !('minimumInstallmentAmount' in rawBank),
        seenE06Requests,
      });
    }

    return new Response('Not Found', { status: 404 });
  },
};
`;

    mf = new Miniflare({
      compatibilityDate: '2025-01-01',
      modules: [
        { type: 'ESModule', path: 'worker.mjs', contents: workerScript },
        ...distModules,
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

  it('executes client.sessions CRUD/status and redirect verification inside workerd from compiled dist/index.mjs', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-sessions');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      seenSessionRequests: Array<{ method: string; url: string; auth: string; apiKey: string }>;
      createdId: string;
      listedCount: number;
      statusValue: string;
      statusRfsDate: string;
      boundVerify: boolean;
      standaloneVerify: boolean;
      boundParsed: Record<string, string>;
      standaloneParsed: Record<string, string>;
      tamperedVerify: boolean;
      tamperedErrorCode: string;
      tamperedLeakedKey: boolean;
      missingErrorCode: string;
    };

    expect(data.seenSessionRequests).toEqual([
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v3/payment/sessions',
        auth: 'ksk_test_workerd_sessions_secret',
        apiKey: 'workerd_redirect_secret_key_999',
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/sessions?page=1&limit=10',
        auth: 'ksk_test_workerd_sessions_secret',
        apiKey: '',
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/sessions/sess-workerd-1/payment',
        auth: 'ksk_test_workerd_sessions_secret',
        apiKey: '',
      },
    ]);
    expect(data.createdId).toBe('sess-workerd-1');
    expect(data.listedCount).toBe(1);
    expect(data.statusValue).toBe('PAID');
    expect(data.statusRfsDate).toBe('NA');
    expect(data.boundVerify).toBe(true);
    expect(data.standaloneVerify).toBe(true);
    expect(data.boundParsed).toEqual(data.standaloneParsed);
    expect(data.boundParsed.paymentStatus).toBe('SUCCESS');
    expect(data.boundParsed.merchantOrderId).toBe('ORD-WRK-1');
    expect(data.boundParsed.cardBrand).toBe('');
    expect(data.boundParsed.mode).toBe('test');
    expect('cardDataToken' in data.boundParsed).toBe(false);
    expect(data.tamperedVerify).toBe(false);
    expect(data.tamperedErrorCode).toBe('SIGNATURE_MISMATCH');
    expect(data.tamperedLeakedKey).toBe(false);
    expect(data.missingErrorCode).toBe('MISSING_SIGNATURE');
  });

  it('executes client.orders reads, OQ-5 mutations, and reconciliation helpers inside workerd from compiled dist/index.mjs', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-orders');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      operations: string[];
      seenOrderRequests: Array<{
        method: string;
        url: string;
        auth: string;
        hasIdempotencyKey: boolean;
        body?: Record<string, unknown>;
      }>;
      standaloneFailed: { outcome: string; safeToRetry: boolean; isReconciled: boolean };
      boundFailed: { outcome: string; safeToRetry: boolean; isReconciled: boolean };
      safeFailed: boolean;
      safeUnknown: boolean;
      statuses: string[];
      listTxCount: number;
      txDetailId: string;
      txDetailAmount: number;
      exportEn: string;
    };

    expect(data.operations).toEqual(['REFUND', 'VOID', 'CAPTURE', 'REVERSAL']);
    expect(data.listTxCount).toBe(1);
    expect(data.txDetailId).toBe('TX-WRK-1');
    expect(data.txDetailAmount).toBe(250);
    expect(data.exportEn).toBe('Export queued');
    expect(data.standaloneFailed).toEqual(data.boundFailed);
    expect(data.standaloneFailed.outcome).toBe('confirmed_failed');
    expect(data.standaloneFailed.safeToRetry).toBe(true);
    expect(data.standaloneFailed.isReconciled).toBe(true);
    expect(data.safeFailed).toBe(true);
    expect(data.safeUnknown).toBe(false);
    expect(data.statuses).toEqual(['SUCCESS', 'SUCCESS', 'SUCCESS', 'SUCCESS']);

    expect(data.seenOrderRequests).toEqual([
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/orders?search=ORD-WRK',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/aggregator/transactions?limit=5&page=1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/aggregator/transactions/TX-WRK-1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/export?status=CAPTURED',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'PUT',
        url: 'https://test-fep.kashier.io/v3/orders/ORD-WRK-1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
        body: {
          apiOperation: 'REFUND',
          reason: 'workerd-refund',
          transaction: { amount: 25, targetTransactionId: 'TX-WRK-1' },
        },
      },
      {
        method: 'PUT',
        url: 'https://test-fep.kashier.io/v3/orders/ORD-WRK-1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
        body: {
          apiOperation: 'VOID',
          reason: 'workerd-void',
          transaction: {},
        },
      },
      {
        method: 'PUT',
        url: 'https://test-fep.kashier.io/v3/orders/ORD-WRK-1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
        body: {
          apiOperation: 'CAPTURE',
          transaction: { amount: 10 },
          autoVoid: true,
        },
      },
      {
        method: 'PUT',
        url: 'https://test-api.kashier.io/v3/payment/reversal/ORD-WRK-1',
        auth: 'ksk_test_workerd_orders_secret',
        hasIdempotencyKey: false,
        body: {
          apiOperation: 'REVERSAL',
          reason: 'workerd-pos',
        },
      },
    ]);
  });

  it('executes compiled dist/webhooks.mjs standalone subpath inside workerd (payment vector, payout, unified dispatch, finality, redaction)', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-webhooks');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      subpathExportCount: number;
      subpathHasKashier: boolean;
      subpathHasHttpClient: boolean;
      paymentStringOk: boolean;
      paymentEvent: string;
      paymentChannel: string;
      payoutOk: boolean;
      payoutStatus: string;
      unifiedPaymentKind: string;
      unifiedPayoutKind: string;
      unifiedVerifyFalse: boolean;
      finalityFinalOutcome: string;
      finalityFinalBool: boolean;
      finalityReturnableOutcome: string;
      finalityReturnableBool: boolean;
      finalityOmittedOutcome: string;
      finalityFailed: boolean;
      mismatchCode: string;
      secretLeaked: boolean;
      configErrOk: boolean;
    };

    expect(data.subpathExportCount).toBe(15);
    expect(data.subpathHasKashier).toBe(false);
    expect(data.subpathHasHttpClient).toBe(false);
    expect(data.paymentStringOk).toBe(true);
    expect(data.paymentEvent).toBe('pay');
    expect(data.paymentChannel).toBe('online | e-commerce');
    expect(data.payoutOk).toBe(true);
    expect(data.payoutStatus).toBe('TRANSFERRED');
    expect(data.unifiedPaymentKind).toBe('payment');
    expect(data.unifiedPayoutKind).toBe('payout');
    expect(data.unifiedVerifyFalse).toBe(false);
    expect(data.finalityFinalOutcome).toBe('final_transferred');
    expect(data.finalityFinalBool).toBe(true);
    expect(data.finalityReturnableOutcome).toBe('returnable_transferred');
    expect(data.finalityReturnableBool).toBe(false);
    expect(data.finalityOmittedOutcome).toBe('returnable_transferred');
    expect(data.finalityFailed).toBe(true);
    expect(data.mismatchCode).toBe('SIGNATURE_MISMATCH');
    expect(data.secretLeaked).toBe(false);
    expect(data.configErrOk).toBe(true);
  });

  it('executes client.webhooks /v2/webhooks management routes and bound verification inside workerd from compiled dist/index.mjs', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-webhooks-client');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      frozen: boolean;
      methodCount: number;
      seenRequests: Array<{
        method: string;
        url: string;
        auth: string;
        hasIdempotencyKey: boolean;
        body?: Record<string, unknown>;
      }>;
      listedCount: number;
      createdId: string;
      eventsCount: number;
      updatedName: string;
      txSuccess: boolean;
      trSuccess: boolean;
      resentId: string;
      testedOk: boolean;
      deletedOk: boolean;
      boundPayOk: boolean;
      boundPayEvent: string;
      boundPayoutOk: boolean;
      boundUnifiedKind: string;
      boundFinalityOutcome: string;
      boundIsFinal: boolean;
      noTransferVerifyPayout: boolean;
      noTransferUnifiedVerify: boolean;
      noTransferParsePayoutConfigErr: boolean;
    };

    expect(data.frozen).toBe(true);
    expect(data.methodCount).toBe(17);
    expect(data.listedCount).toBe(1);
    expect(data.createdId).toBe('wh_wrk_2');
    expect(data.eventsCount).toBe(1);
    expect(data.updatedName).toBe('Updated Hook');
    expect(data.txSuccess).toBe(true);
    expect(data.trSuccess).toBe(true);
    expect(data.resentId).toBe('rec_wrk_2');
    expect(data.testedOk).toBe(true);
    expect(data.deletedOk).toBe(true);
    expect(data.boundPayOk).toBe(true);
    expect(data.boundPayEvent).toBe('pay');
    expect(data.boundPayoutOk).toBe(true);
    expect(data.boundUnifiedKind).toBe('payout');
    expect(data.boundFinalityOutcome).toBe('final_transferred');
    expect(data.boundIsFinal).toBe(true);
    expect(data.noTransferVerifyPayout).toBe(false);
    expect(data.noTransferUnifiedVerify).toBe(false);
    expect(data.noTransferParsePayoutConfigErr).toBe(true);

    expect(data.seenRequests).toEqual([
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/webhooks',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v2/webhooks',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
        body: {
          name: 'Created Hook',
          url: 'https://worker.example.com/hook',
          events: ['pay', 'TRANSFERRED'],
          mode: 'test',
          headers: { 'X-A': '1' },
        },
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/webhooks/events',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'PUT',
        url: 'https://test-api.kashier.io/v2/webhooks/wh_wrk_2',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
        body: {
          name: 'Updated Hook',
          isActive: false,
        },
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/webhooks/records/transaction/TX-WRK-1',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/webhooks/records/transfer/TR-WRK-1',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v2/webhooks/records/rec_tr_wrk/resend',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v2/webhooks/wh_wrk_2/test',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
        body: {},
      },
      {
        method: 'DELETE',
        url: 'https://test-api.kashier.io/v2/webhooks/wh_wrk_2',
        auth: 'ksk_test_workerd_wh_secret',
        hasIdempotencyKey: false,
      },
    ]);
  });

  it('executes client.tokens (customer, merchant, binary Uint8Array export, CIT/MIT charge, outcomes, redaction) and recurring sessions inside workerd', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-tokens');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      frozen: boolean;
      methodCount: number;
      constantsOk: boolean;
      webhooksSubpathIsolated: boolean;
      custListCount: number;
      custGetToken: string;
      custDelStatus: string;
      createRedactedOk: boolean;
      merchantListCount: number;
      exportIsUint8Array: boolean;
      exportBytes: number[];
      exportContentType: string;
      exportContentDisposition: string;
      merchantDelStatus: string;
      citOutcome: string;
      citRequires3DS: boolean;
      citRedirectUrl: string;
      mitOutcome: string;
      mitIsCaptured: boolean;
      meezaOutcome: string;
      meezaFlagRoot: boolean;
      meezaFlagBound: boolean;
      recSessionId: string;
      missingCustomerRefGuardOk: boolean;
      expectedTokenHash: string;
      expectedCitOrderHash: string;
      seenTokenRequests: Array<{
        method: string;
        url: string;
        auth: string;
        kashierHash: string;
        hasIdempotencyKey: boolean;
      }>;
    };

    expect(data.frozen).toBe(true);
    expect(data.methodCount).toBe(10);
    expect(data.constantsOk).toBe(true);
    expect(data.webhooksSubpathIsolated).toBe(true);
    expect(data.custListCount).toBe(1);
    expect(data.custGetToken).toBe('tok_wrk_1');
    expect(data.custDelStatus).toBe('SUCCESS');
    expect(data.createRedactedOk).toBe(true);
    expect(data.merchantListCount).toBe(1);
    expect(data.exportIsUint8Array).toBe(true);
    expect(data.exportBytes).toEqual([0x50, 0x4b, 0x03, 0x04, 0x2a]);
    expect(data.exportContentType).toBe('application/octet-stream');
    expect(data.exportContentDisposition).toBe('attachment; filename="tokens.xlsx"');
    expect(data.merchantDelStatus).toBe('SUCCESS');
    expect(data.citOutcome).toBe('authentication_required');
    expect(data.citRequires3DS).toBe(true);
    expect(data.citRedirectUrl).toBe('https://acs.example.com/wrk-3ds');
    expect(data.mitOutcome).toBe('captured');
    expect(data.mitIsCaptured).toBe(true);
    expect(data.meezaOutcome).toBe('declined');
    expect(data.meezaFlagRoot).toBe(true);
    expect(data.meezaFlagBound).toBe(true);
    expect(data.recSessionId).toBe('sess-rec-wrk-1');
    expect(data.missingCustomerRefGuardOk).toBe(true);

    expect(data.seenTokenRequests.every((r) => !r.hasIdempotencyKey)).toBe(true);
    expect(data.seenTokenRequests[0]?.kashierHash).toBe(data.expectedTokenHash);
    expect(data.seenTokenRequests[0]?.auth).toBe('');
    expect(data.seenTokenRequests[7]?.url).toBe('https://test-fep.kashier.io/v3/orders');
    expect(data.seenTokenRequests[7]?.kashierHash).toBe(data.expectedCitOrderHash);
    expect(data.seenTokenRequests[7]?.auth).toBe('');
  });

  it('executes E06 client.customers, client.paymentLinks, and client.reference (auth: none, unwrapped exchange-rate, installment helpers) alongside isolated dist/webhooks.mjs inside workerd', async () => {
    const res = await mf.dispatchFetch('http://localhost/smoke-e06');
    expect(res.status).toBe(200);

    const data = (await res.json()) as {
      clientKeyCount: number;
      frozenAll: boolean;
      referenceMethodCount: number;
      constantsOk: boolean;
      webhooksSubpathIsolated: boolean;
      createdCustomerId: string;
      listedCustomersCount: number;
      createdLinkId: string;
      fetchedLinkExchangeAvail: boolean;
      banksShortCode: string;
      feesValue: number;
      exchangeRateSuccess: boolean;
      exchangeRateEgp: number;
      minStep1Root: number;
      minStep2Bound: number;
      normalizedMin: number;
      normalizedSysId: string;
      normalizedBoundMatches: boolean;
      rawBankUnmutated: boolean;
      seenE06Requests: Array<{
        method: string;
        url: string;
        auth: string;
        apiKey: string;
        kashierHash: string;
        hasIdempotencyKey: boolean;
      }>;
    };

    expect(data.clientKeyCount).toBe(10);
    expect(data.frozenAll).toBe(true);
    expect(data.referenceMethodCount).toBe(12);
    expect(data.constantsOk).toBe(true);
    expect(data.webhooksSubpathIsolated).toBe(true);
    expect(data.createdCustomerId).toBe('C-WRK-100');
    expect(data.listedCustomersCount).toBe(1);
    expect(data.createdLinkId).toBe('PL-WRK-1');
    expect(data.fetchedLinkExchangeAvail).toBe(true);
    expect(data.banksShortCode).toBe('CIB');
    expect(data.feesValue).toBe(2.5);
    expect(data.exchangeRateSuccess).toBe(true);
    expect(data.exchangeRateEgp).toBe(49.5);
    expect(data.minStep1Root).toBe(500);
    expect(data.minStep2Bound).toBe(500);
    expect(data.normalizedMin).toBe(500);
    expect(data.normalizedSysId).toBe('SYS-CIB-WRK');
    expect(data.normalizedBoundMatches).toBe(true);
    expect(data.rawBankUnmutated).toBe(true);

    expect(data.seenE06Requests).toEqual([
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v2/customers',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/customers?page=1&limit=10',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'POST',
        url: 'https://test-api.kashier.io/v2/payment-link',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/payment-link/PL-WRK-1',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/constants/banks',
        auth: '',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v2/payment-fees/calculate?amount=100&interactionSource=ECOMMERCE',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/v3/payment/exchange-rate?from=USD&to=EGP',
        auth: 'ksk_test_workerd_e06_secret',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/merchant/installments/banks/plans?mid=mid-workerd-e06&amount=1500',
        auth: '',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
      {
        method: 'GET',
        url: 'https://test-api.kashier.io/merchant/installments/plans?mid=mid-workerd-e06&amount=1500&currency=EGP&fiId=FI-CIB',
        auth: '',
        apiKey: '',
        kashierHash: '',
        hasIdempotencyKey: false,
      },
    ]);
  });
});
