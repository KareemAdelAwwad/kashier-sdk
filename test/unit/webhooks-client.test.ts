import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  type CreateWebhookParams,
  type DeleteWebhookResponse,
  getPayoutFinalityStatus,
  hmacSha256Hex,
  isPayoutFinal,
  Kashier,
  KashierConfigError,
  KashierSignatureError,
  parsePaymentWebhook,
  parsePayoutWebhook,
  parseWebhook,
  type ResendWebhookRecordResponse,
  type TestWebhookParams,
  type TestWebhookResponse,
  type UpdateWebhookParams,
  verifyPaymentWebhook,
  verifyPayoutWebhook,
  verifyWebhook,
  WEBHOOK_SUBSCRIBABLE_EVENTS,
  type Webhook,
  type WebhookChannelEventSubscription,
  type WebhookDeliveryAttemptResponse,
  type WebhookDeliveryRecord,
  type WebhookDeliveryRecordsResponse,
  type WebhookDeliveryStatus,
  type WebhookEventCatalogEntry,
  type WebhookEventSubscriptionItem,
  type WebhookSubscriptionEvent,
  type WebhooksResource,
} from '../../src/index';
import * as webhooksSubpath from '../../src/webhooks/index';

const OFFICIAL_PAYMENT_PAYLOAD = {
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
    hash: 'ignored_body_hash_should_not_be_used',
  },
} as const;

const OFFICIAL_PAYMENT_RAW = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
const OFFICIAL_PAYMENT_SIG = '9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4';

function buildPayoutCanonical(payload: Record<string, unknown>, keys: readonly string[]): string {
  return keys.map((key) => `${key}=${String(payload[key])}`).join('&');
}

describe('Client-bound webhooks verification, finality parity, and isolation (R1, R2)', () => {
  it('achieves exact parity with standalone verifiers/finality helpers across two concurrent isolated Kashier instances', async () => {
    const paymentKeyA = '11111';
    const transferKeyA = 'tenant_a_transfer_secret_9001';
    const paymentKeyB = 'tenant_b_payment_secret_8002';

    const tenantWithTransfer = new Kashier({
      merchantId: 'MID-TENANT-A',
      secretKey: 'ksk_test_tenant_a_secret_0001',
      paymentApiKey: `  ${paymentKeyA}  `,
      transferApiKey: `  ${transferKeyA}  `,
      mode: 'test',
    });

    const tenantPaymentOnly = new Kashier({
      merchantId: 'MID-TENANT-B',
      secretKey: 'ksk_live_tenant_b_secret_0002',
      paymentApiKey: `  ${paymentKeyB}  `,
      mode: 'live',
    });

    // Subpath manifest invariant check (15 exports)
    expect(Object.keys(webhooksSubpath)).toHaveLength(15);

    const paymentBytes = new TextEncoder().encode(OFFICIAL_PAYMENT_RAW);

    // Tenant B custom payment payload
    const tenantBPaymentPayload = {
      event: 'refund',
      data: {
        amount: 250,
        currency: 'USD',
        merchantOrderId: 'ORD-B-77',
        status: 'SUCCESS',
        transactionId: 'TX-B-77',
        signatureKeys: ['status', 'merchantOrderId', 'currency', 'amount', 'transactionId'],
      },
    };
    const tenantBPaymentRaw = JSON.stringify(tenantBPaymentPayload);
    const tenantBPaymentCanonical =
      'amount=250&currency=USD&merchantOrderId=ORD-B-77&status=SUCCESS&transactionId=TX-B-77';
    const tenantBPaymentSig = await hmacSha256Hex(paymentKeyB, tenantBPaymentCanonical);

    // Single payout payload for Tenant A
    const singlePayoutPayload = {
      merchantTransferId: 'TR-A-001 | instant!',
      method: 'wallet',
      amount: 100,
      merchantId: 'MID-TENANT-A',
      status: 'TRANSFERRED',
      openForReturn: false,
      signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
    };
    const singlePayoutRaw = JSON.stringify(singlePayoutPayload);
    const singlePayoutBytes = new TextEncoder().encode(singlePayoutRaw);
    const singlePayoutSig = await hmacSha256Hex(
      transferKeyA,
      buildPayoutCanonical(singlePayoutPayload, singlePayoutPayload.signatureKeys),
    );

    // Batch payout payload for Tenant A
    const batchPayoutPayload = {
      merchantBatchId: 'BATCH-A-01',
      batchId: 'KB-01',
      method: 'bank_wallet',
      amount: 500,
      merchantId: 'MID-TENANT-A',
      status: 'TRANSFERRED',
      openForReturn: true,
      signatureKeys: ['merchantBatchId', 'batchId', 'method', 'amount', 'merchantId', 'status'],
    };
    const batchPayoutRaw = JSON.stringify(batchPayoutPayload);
    const batchPayoutSig = await hmacSha256Hex(
      transferKeyA,
      buildPayoutCanonical(batchPayoutPayload, batchPayoutPayload.signatureKeys),
    );

    // Run concurrent verification across both isolated instances
    const [
      boundPayVerifyA,
      standalonePayVerifyA,
      boundPayParseA,
      standalonePayParseA,
      boundPayVerifyB,
      standalonePayVerifyB,
      boundPayParseB,
      standalonePayParseB,
      boundPayoutVerifyA,
      standalonePayoutVerifyA,
      boundPayoutParseA,
      standalonePayoutParseA,
      boundBatchPayoutParseA,
      boundUnifiedPayA,
      standaloneUnifiedPayA,
      boundUnifiedPayoutA,
      standaloneUnifiedPayoutA,
      boundUnifiedVerifyA,
      standaloneUnifiedVerifyA,
      boundUnifiedPayB,
      crossTenantPayAonB,
      crossTenantPayBonA,
    ] = await Promise.all([
      tenantWithTransfer.webhooks.verifyPayment({
        rawBody: OFFICIAL_PAYMENT_RAW,
        signature: OFFICIAL_PAYMENT_SIG,
      }),
      verifyPaymentWebhook(
        { rawBody: OFFICIAL_PAYMENT_RAW, signature: OFFICIAL_PAYMENT_SIG },
        paymentKeyA,
      ),
      tenantWithTransfer.webhooks.parsePayment({
        rawBody: paymentBytes,
        signature: OFFICIAL_PAYMENT_SIG,
      }),
      parsePaymentWebhook({ rawBody: paymentBytes, signature: OFFICIAL_PAYMENT_SIG }, paymentKeyA),
      tenantPaymentOnly.webhooks.verifyPayment({
        rawBody: tenantBPaymentRaw,
        signature: tenantBPaymentSig,
      }),
      verifyPaymentWebhook(
        { rawBody: tenantBPaymentRaw, signature: tenantBPaymentSig },
        paymentKeyB,
      ),
      tenantPaymentOnly.webhooks.parsePayment({
        rawBody: tenantBPaymentRaw,
        signature: tenantBPaymentSig,
      }),
      parsePaymentWebhook(
        { rawBody: tenantBPaymentRaw, signature: tenantBPaymentSig },
        paymentKeyB,
      ),
      tenantWithTransfer.webhooks.verifyPayout({
        rawBody: singlePayoutRaw,
        signature: singlePayoutSig,
      }),
      verifyPayoutWebhook({ rawBody: singlePayoutRaw, signature: singlePayoutSig }, transferKeyA),
      tenantWithTransfer.webhooks.parsePayout({
        rawBody: singlePayoutBytes,
        signature: singlePayoutSig,
      }),
      parsePayoutWebhook({ rawBody: singlePayoutBytes, signature: singlePayoutSig }, transferKeyA),
      tenantWithTransfer.webhooks.parsePayout({
        rawBody: batchPayoutRaw,
        signature: batchPayoutSig,
      }),
      tenantWithTransfer.webhooks.verifyAndParse({
        rawBody: OFFICIAL_PAYMENT_RAW,
        signature: OFFICIAL_PAYMENT_SIG,
      }),
      parseWebhook(
        { rawBody: OFFICIAL_PAYMENT_RAW, signature: OFFICIAL_PAYMENT_SIG },
        { paymentApiKey: paymentKeyA, transferApiKey: transferKeyA },
      ),
      tenantWithTransfer.webhooks.verifyAndParse({
        rawBody: singlePayoutRaw,
        signature: singlePayoutSig,
      }),
      parseWebhook(
        { rawBody: singlePayoutRaw, signature: singlePayoutSig },
        { paymentApiKey: paymentKeyA, transferApiKey: transferKeyA },
      ),
      tenantWithTransfer.webhooks.verify({
        rawBody: singlePayoutRaw,
        signature: singlePayoutSig,
      }),
      verifyWebhook(
        { rawBody: singlePayoutRaw, signature: singlePayoutSig },
        { paymentApiKey: paymentKeyA, transferApiKey: transferKeyA },
      ),
      tenantPaymentOnly.webhooks.verifyAndParse({
        rawBody: tenantBPaymentRaw,
        signature: tenantBPaymentSig,
      }),
      tenantPaymentOnly.webhooks.verifyPayment({
        rawBody: OFFICIAL_PAYMENT_RAW,
        signature: OFFICIAL_PAYMENT_SIG,
      }),
      tenantWithTransfer.webhooks.verifyPayment({
        rawBody: tenantBPaymentRaw,
        signature: tenantBPaymentSig,
      }),
    ]);

    expect(boundPayVerifyA).toBe(true);
    expect(boundPayVerifyA).toBe(standalonePayVerifyA);
    expect(boundPayParseA).toEqual(standalonePayParseA);

    expect(boundPayVerifyB).toBe(true);
    expect(boundPayVerifyB).toBe(standalonePayVerifyB);
    expect(boundPayParseB).toEqual(standalonePayParseB);

    expect(boundPayoutVerifyA).toBe(true);
    expect(boundPayoutVerifyA).toBe(standalonePayoutVerifyA);
    expect(boundPayoutParseA).toEqual(standalonePayoutParseA);
    expect(boundBatchPayoutParseA.status).toBe('TRANSFERRED');

    expect(boundUnifiedPayA).toEqual(standaloneUnifiedPayA);
    expect(boundUnifiedPayA.kind).toBe('payment');
    expect(boundUnifiedPayoutA).toEqual(standaloneUnifiedPayoutA);
    expect(boundUnifiedPayoutA.kind).toBe('payout');
    expect(boundUnifiedVerifyA).toBe(true);
    expect(boundUnifiedVerifyA).toBe(standaloneUnifiedVerifyA);

    expect(boundUnifiedPayB.kind).toBe('payment');
    expect(boundUnifiedPayB.event).toEqual(standalonePayParseB);

    // Cross-tenant isolation: neither tenant accepts the other's signature
    expect(crossTenantPayAonB).toBe(false);
    expect(crossTenantPayBonA).toBe(false);

    // Bound options forwarding (custom requiredSignedFields)
    await expect(
      tenantWithTransfer.webhooks.parsePayment(
        { rawBody: OFFICIAL_PAYMENT_RAW, signature: OFFICIAL_PAYMENT_SIG },
        { requiredSignedFields: ['status', 'nonExistentField'] },
      ),
    ).rejects.toMatchObject({ name: 'KashierSignatureError', code: 'MISSING_SIGNED_FIELDS' });

    expect(
      await tenantWithTransfer.webhooks.verify(
        { rawBody: singlePayoutRaw, signature: singlePayoutSig },
        { payoutRequiredSignedFields: ['status', 'nonExistentField'] },
      ),
    ).toBe(false);

    // Finality helper parity across all states
    const finalityCases = [
      boundPayoutParseA,
      boundBatchPayoutParseA,
      { status: 'TRANSFERRED' },
      { status: 'TRANSFERRED', openForReturn: null },
      { status: 'FAILED' },
      { status: 'PENDING' },
      { status: 'INITIATED' },
      { status: 'IN_TRANSIT' },
      { status: 'PARTIALLY_TRANSFERRED' },
      { status: 'MYSTERY_STATE' },
      {},
    ];
    for (const sample of finalityCases) {
      expect(tenantWithTransfer.webhooks.getPayoutFinalityStatus(sample)).toEqual(
        getPayoutFinalityStatus(sample),
      );
      expect(tenantWithTransfer.webhooks.isPayoutFinal(sample)).toBe(isPayoutFinal(sample));
      expect(tenantPaymentOnly.webhooks.getPayoutFinalityStatus(sample)).toEqual(
        getPayoutFinalityStatus(sample),
      );
      expect(tenantPaymentOnly.webhooks.isPayoutFinal(sample)).toBe(isPayoutFinal(sample));
    }
  });

  it('handles missing transferApiKey gracefully on verifyPayout/verify (false) and throws secret-free KashierConfigError on parsePayout/verifyAndParse', async () => {
    const secretKey = 'ksk_test_no_transfer_secret_999';
    const paymentApiKey = 'pay_key_no_transfer_888';
    const client = new Kashier({
      merchantId: 'MID-NO-TRANSFER',
      secretKey,
      paymentApiKey,
      mode: 'test',
    });

    const payoutPayload = {
      merchantTransferId: 'TR-NO-KEY-1',
      method: 'wallet',
      amount: 50,
      merchantId: 'MID-NO-TRANSFER',
      status: 'INITIATED',
      signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
    };
    const payoutRaw = JSON.stringify(payoutPayload);
    const sig = 'a'.repeat(64);

    // verifyPayout and unified verify resolve false without throwing
    expect(await client.webhooks.verifyPayout({ rawBody: payoutRaw, signature: sig })).toBe(false);
    expect(await client.webhooks.verify({ rawBody: payoutRaw, signature: sig })).toBe(false);

    // parsePayout rejects with KashierConfigError and zero secret echo
    let parsePayoutErr: unknown;
    try {
      await client.webhooks.parsePayout({ rawBody: payoutRaw, signature: sig });
    } catch (err) {
      parsePayoutErr = err;
    }
    expect(parsePayoutErr).toBeInstanceOf(KashierConfigError);
    if (parsePayoutErr instanceof KashierConfigError) {
      const serialized = JSON.stringify(parsePayoutErr.toJSON());
      const inspected = inspect(parsePayoutErr, { depth: 5 });
      for (const forbidden of [secretKey, paymentApiKey, sig]) {
        expect(parsePayoutErr.message).not.toContain(forbidden);
        expect(serialized).not.toContain(forbidden);
        expect(inspected).not.toContain(forbidden);
      }
    }

    // unified verifyAndParse on payout payload rejects with KashierConfigError and zero secret echo
    let unifiedErr: unknown;
    try {
      await client.webhooks.verifyAndParse({ rawBody: payoutRaw, signature: sig });
    } catch (err) {
      unifiedErr = err;
    }
    expect(unifiedErr).toBeInstanceOf(KashierConfigError);
    if (unifiedErr instanceof KashierConfigError) {
      const serialized = JSON.stringify(unifiedErr.toJSON());
      for (const forbidden of [secretKey, paymentApiKey, sig]) {
        expect(unifiedErr.message).not.toContain(forbidden);
        expect(serialized).not.toContain(forbidden);
      }
    }

    // Mismatched payment signature throws KashierSignatureError without leaking keys or sig
    const wrongSig = 'f'.repeat(64);
    let mismatchErr: unknown;
    try {
      await client.webhooks.parsePayment({ rawBody: OFFICIAL_PAYMENT_RAW, signature: wrongSig });
    } catch (err) {
      mismatchErr = err;
    }
    expect(mismatchErr).toBeInstanceOf(KashierSignatureError);
    if (mismatchErr instanceof KashierSignatureError) {
      expect(mismatchErr.code).toBe('SIGNATURE_MISMATCH');
      const serialized = JSON.stringify(mismatchErr.toJSON());
      for (const forbidden of [secretKey, paymentApiKey, wrongSig]) {
        expect(mismatchErr.message).not.toContain(forbidden);
        expect(serialized).not.toContain(forbidden);
      }
    }
  });
});

describe('Pre-flight validation for /v2/webhooks management methods (R3)', () => {
  it('rejects all invalid inputs with KashierConfigError before invoking fetch and never echoes secrets', async () => {
    let fetchCalls = 0;
    const secretHeaderValue = 'whsec_super_secret_header_value_12345';
    const secretUrlToken = 'https_url_secret_token_67890';

    const client = new Kashier({
      merchantId: 'MID-PREFLIGHT',
      secretKey: 'ksk_test_preflight_secret_111',
      paymentApiKey: 'preflight_pay_key_222',
      transferApiKey: 'preflight_transfer_key_333',
      mode: 'test',
      fetch: (async () => {
        fetchCalls++;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof globalThis.fetch,
    });

    const invalidCreateCalls: Array<() => Promise<unknown>> = [
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.create(null as any),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.create([] as any),
      () =>
        client.webhooks.create({
          name: '   ',
          url: 'https://example.com/hook',
          events: ['pay'],
        }),
      () =>
        client.webhooks.create({
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          name: 123 as any,
          url: 'https://example.com/hook',
          events: ['pay'],
        }),
      () =>
        client.webhooks.create({
          name: 'Plain HTTP',
          url: `http://example.com/hook?token=${secretUrlToken}`,
          events: ['pay'],
        }),
      () =>
        client.webhooks.create({
          name: 'Malformed URL',
          url: `not-a-url-${secretUrlToken}`,
          events: ['pay'],
        }),
      () =>
        client.webhooks.create({
          name: 'Non-https protocol',
          url: 'javascript:alert(1)',
          events: ['pay'],
        }),
      () =>
        client.webhooks.create({
          name: 'Empty events',
          url: 'https://example.com/hook',
          events: [],
        }),
      () =>
        client.webhooks.create({
          name: 'Blank event entry',
          url: 'https://example.com/hook',
          events: ['pay', '   '],
        }),
      () =>
        client.webhooks.create({
          name: 'Non-array events',
          url: 'https://example.com/hook',
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          events: 'pay' as any,
        }),
      () =>
        client.webhooks.create({
          name: 'Invalid mode',
          url: 'https://example.com/hook',
          events: ['pay'],
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          mode: 'staging' as any,
        }),
      () =>
        client.webhooks.create({
          name: 'Invalid isActive',
          url: 'https://example.com/hook',
          events: ['pay'],
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          isActive: 'true' as any,
        }),
      () =>
        client.webhooks.create({
          name: 'Non-plain headers',
          url: 'https://example.com/hook',
          events: ['pay'],
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          headers: ['X-A'] as any,
        }),
      () =>
        client.webhooks.create({
          name: 'Blank header key',
          url: 'https://example.com/hook',
          events: ['pay'],
          headers: { '   ': secretHeaderValue },
        }),
      () =>
        client.webhooks.create({
          name: 'Prototype header key constructor',
          url: 'https://example.com/hook',
          events: ['pay'],
          headers: { constructor: secretHeaderValue },
        }),
      () =>
        client.webhooks.create({
          name: 'Prototype header key __proto__',
          url: 'https://example.com/hook',
          events: ['pay'],
          headers: Object.defineProperty({}, '__proto__', {
            value: secretHeaderValue,
            enumerable: true,
          }) as Record<string, string>,
        }),
      () =>
        client.webhooks.create({
          name: 'Non-string header value',
          url: 'https://example.com/hook',
          events: ['pay'],
          // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
          headers: { 'X-Count': 42 as any },
        }),
    ];

    const invalidUpdateCalls: Array<() => Promise<unknown>> = [
      () => client.webhooks.update('', { name: 'Renamed' }),
      () => client.webhooks.update('   ', { name: 'Renamed' }),
      () => client.webhooks.update('.', { name: 'Renamed' }),
      () => client.webhooks.update('..', { name: 'Renamed' }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.update(null as any, { name: 'Renamed' }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.update('wh-1', null as any),
      () => client.webhooks.update('wh-1', {}),
      () =>
        client.webhooks.update('wh-1', {
          name: undefined,
          url: undefined,
          events: undefined,
          mode: undefined,
          headers: undefined,
          isActive: undefined,
        }),
      () => client.webhooks.update('wh-1', { name: '  ' }),
      () =>
        client.webhooks.update('wh-1', { url: `http://insecure.example.com/${secretUrlToken}` }),
      () => client.webhooks.update('wh-1', { url: 'https://' }),
      () => client.webhooks.update('wh-1', { url: 'https:///path' }),
      () => client.webhooks.update('wh-1', { url: 'https://example.com/\r\nhook' }),
      () => client.webhooks.update('wh-1', { events: [] }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.update('wh-1', { mode: 'prod' as any }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.update('wh-1', { isActive: 1 as any }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.update('wh-1', { headers: { 'X-Bad': null as any } }),
      () => client.webhooks.update('wh-1', { headers: { 'X-Bad\r\n': '1' } }),
      () => client.webhooks.update('wh-1', { headers: { 'X-Bad': 'a\nb' } }),
      () => client.webhooks.update('wh-1', { headers: { 'X-Dup': '1', ' X-Dup ': '2' } }),
    ];

    const invalidPathIdCalls: Array<() => Promise<unknown>> = [];
    for (const badId of ['', '   ', '.', '..', 'bad\nid', 'bad\ud800id']) {
      invalidPathIdCalls.push(
        () => client.webhooks.delete(badId),
        () => client.webhooks.listTransactionRecords(badId),
        () => client.webhooks.listTransferRecords(badId),
        () => client.webhooks.resendRecord(badId),
        () => client.webhooks.test(badId),
      );
    }

    const invalidTestCalls: Array<() => Promise<unknown>> = [
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.test('wh-1', 'bad' as any),
      () => client.webhooks.test('wh-1', { url: `http://example.com/${secretUrlToken}` }),
      () => client.webhooks.test('wh-1', { url: 'invalid-url' }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.test('wh-1', { headers: { 'X-A': 99 as any } }),
      () => client.webhooks.test('wh-1', { event: '   ' }),
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      () => client.webhooks.test('wh-1', { event: 123 as any }),
    ];

    const allCases = [
      ...invalidCreateCalls,
      ...invalidUpdateCalls,
      ...invalidPathIdCalls,
      ...invalidTestCalls,
    ];

    for (const invoke of allCases) {
      let caught: unknown;
      try {
        await invoke();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (caught instanceof KashierConfigError) {
        const serialized = JSON.stringify(caught.toJSON());
        for (const forbidden of [
          secretHeaderValue,
          secretUrlToken,
          'ksk_test_preflight_secret_111',
          'preflight_pay_key_222',
          'preflight_transfer_key_333',
        ]) {
          expect(caught.message).not.toContain(forbidden);
          expect(serialized).not.toContain(forbidden);
        }
      }
    }

    expect(fetchCalls).toBe(0);
  });

  it('exposes all 15 management types cleanly from root src/index.ts with forward-compatible unions', () => {
    // Compile-time + structural verification of root type exports
    const eventLiteral: WebhookSubscriptionEvent = WEBHOOK_SUBSCRIBABLE_EVENTS[0];
    const forwardEvent: WebhookSubscriptionEvent = 'future.custom_event';
    const statusLiteral: WebhookDeliveryStatus = 'delivered';
    const forwardStatus: WebhookDeliveryStatus = 'queued_retry';

    const createParams: CreateWebhookParams = {
      name: 'Orders Hook',
      url: 'https://example.com/webhooks/kashier',
      events: [eventLiteral, forwardEvent],
      mode: undefined,
      headers: { 'X-Webhook-Token': 'tok', 'X-Optional': undefined },
      isActive: true,
    };
    const updateParams: UpdateWebhookParams = {
      headers: {},
    };
    const testParams: TestWebhookParams = {
      url: undefined,
      headers: undefined,
      event: undefined,
    };
    const attempt: WebhookDeliveryAttemptResponse = {
      status: 200,
      body: 'ok',
      date: '2026-11-30T00:00:00.000Z',
    };
    const record: WebhookDeliveryRecord = {
      _id: 'rec_1',
      status: statusLiteral,
      responses: [attempt],
    };
    const recordsRes: WebhookDeliveryRecordsResponse = {
      success: true,
      body: [record],
    };
    const channelSub: WebhookChannelEventSubscription = {
      event: eventLiteral,
      channel: 'all',
    };
    const mixedEvents: readonly WebhookEventSubscriptionItem[] = [
      ...createParams.events,
      channelSub,
    ];
    const webhook: Webhook = {
      id: 'wh_live_1',
      _id: 'wh_1',
      name: createParams.name,
      url: createParams.url,
      events: mixedEvents,
      mode: 'test',
    };
    const catalog: WebhookEventCatalogEntry = {
      value: forwardEvent,
      label: 'Future Event',
      resource: 'transaction',
    };
    const deleted: DeleteWebhookResponse = { deleted: true };
    const resent: ResendWebhookRecordResponse = {
      recordId: 'rec_2',
      status: forwardStatus,
    };
    const testRes: TestWebhookResponse = {
      success: true,
      statusCode: 200,
    };

    const client = new Kashier({
      merchantId: 'MID-TYPES',
      secretKey: 'ksk_test_types_secret',
      paymentApiKey: 'types_pay_key',
      mode: 'test',
    });
    const resource: WebhooksResource = client.webhooks;

    expect(webhook._id).toBe('wh_1');
    expect(updateParams.headers).toEqual({});
    expect(testParams.url).toBeUndefined();
    expect(recordsRes.success).toBe(true);
    expect(catalog.value).toBe('future.custom_event');
    expect(deleted.deleted).toBe(true);
    expect(resent.status).toBe('queued_retry');
    expect(testRes.statusCode).toBe(200);
    expect(Object.isFrozen(resource)).toBe(true);
  });
});
