import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as rootSdk from '../../src/index';
import * as webhooksSubpath from '../../src/webhooks/index';
import {
  DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
  getPayoutFinalityStatus,
  isPayoutFinal,
  KashierConfigError,
  KashierError,
  KashierSignatureError,
  PAYMENT_WEBHOOK_EVENTS,
  PAYOUT_WEBHOOK_STATUSES,
  type PaymentWebhookEvent,
  type PayoutFinalityInput,
  parsePaymentWebhook,
  parsePayoutWebhook,
  parseWebhook,
  verifyPaymentWebhook,
  verifyPayoutWebhook,
  verifyWebhook,
  WEBHOOK_SUBSCRIBABLE_EVENTS,
} from '../../src/webhooks/index';

function nodeHmacSha256Hex(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message, 'utf8').digest('hex');
}

function rfc3986OracleEncode(value: string | number | boolean): string {
  return encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function signPaymentOracle(payload: Record<string, unknown>, apiKey: string): string {
  const data = payload.data as Record<string, unknown>;
  const keys = [...(data.signatureKeys as string[])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const canonical = keys
    .map((k) => `${k}=${rfc3986OracleEncode(data[k] as string | number | boolean)}`)
    .join('&');
  return nodeHmacSha256Hex(apiKey.trim(), canonical);
}

function signPayoutOracle(payload: Record<string, unknown>, transferKey: string): string {
  const keys = payload.signatureKeys as string[];
  const canonical = keys.map((k) => `${k}=${String(payload[k])}`).join('&');
  return nodeHmacSha256Hex(transferKey.trim(), canonical);
}

const OFFICIAL_PAYMENT_KEY = '11111';
const OFFICIAL_PAYMENT_DIGEST = '9610477b2255b2a8ef84fd89adfaa5f1305ff9c20324205851890f1ea03109f4';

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
    cardToken: 'tok_recurring_123',
    cardDataToken: 'cdt_456',
    agreementId: 'agr_789',
    customerReference: 'cust_001',
    card: {
      cardToken: 'tok_recurring_123',
      maskedCard: '411111******1111',
      cardBrand: 'VISA',
      expiryMonth: '12',
      expiryYear: '2029',
    },
    agreement: {
      id: 'agr_789',
      type: 'recurring',
      status: 'ACTIVE',
    },
    hash: 'deadbeef_body_hash_must_be_ignored',
  },
  hash: 'cafebabe_top_hash_must_be_ignored',
};

describe('kashier-sdk/webhooks subpath surface & frozen constants', () => {
  it('exports the exact 15 contract.yaml value symbols with zero HttpClient or internal helpers', () => {
    const expectedSubpathExports = [
      'DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS',
      'KashierConfigError',
      'KashierError',
      'KashierSignatureError',
      'PAYMENT_WEBHOOK_EVENTS',
      'PAYOUT_WEBHOOK_STATUSES',
      'WEBHOOK_SUBSCRIBABLE_EVENTS',
      'getPayoutFinalityStatus',
      'isPayoutFinal',
      'parsePaymentWebhook',
      'parsePayoutWebhook',
      'parseWebhook',
      'verifyPaymentWebhook',
      'verifyPayoutWebhook',
      'verifyWebhook',
    ];

    expect(expectedSubpathExports).toHaveLength(15);
    expect(Object.keys(webhooksSubpath).sort()).toEqual(expectedSubpathExports);
    expect('default' in webhooksSubpath).toBe(false);
    expect('Kashier' in webhooksSubpath).toBe(false);
    expect('HttpClient' in webhooksSubpath).toBe(false);
    expect('isPlainRecord' in webhooksSubpath).toBe(false);
    expect('HEX_64_REGEX' in webhooksSubpath).toBe(false);
    expect('DEFAULT_REQUIRED_PAYOUT_SIGNED_FIELDS' in webhooksSubpath).toBe(false);
  });

  it('re-exports identical standalone webhook symbols from root kashier-sdk', () => {
    expect(rootSdk.DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS).toBe(
      DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS,
    );
    expect(rootSdk.PAYMENT_WEBHOOK_EVENTS).toBe(PAYMENT_WEBHOOK_EVENTS);
    expect(rootSdk.PAYOUT_WEBHOOK_STATUSES).toBe(PAYOUT_WEBHOOK_STATUSES);
    expect(rootSdk.WEBHOOK_SUBSCRIBABLE_EVENTS).toBe(WEBHOOK_SUBSCRIBABLE_EVENTS);
    expect(rootSdk.verifyPaymentWebhook).toBe(verifyPaymentWebhook);
    expect(rootSdk.parsePaymentWebhook).toBe(parsePaymentWebhook);
    expect(rootSdk.verifyPayoutWebhook).toBe(verifyPayoutWebhook);
    expect(rootSdk.parsePayoutWebhook).toBe(parsePayoutWebhook);
    expect(rootSdk.verifyWebhook).toBe(verifyWebhook);
    expect(rootSdk.parseWebhook).toBe(parseWebhook);
    expect(rootSdk.getPayoutFinalityStatus).toBe(getPayoutFinalityStatus);
    expect(rootSdk.isPayoutFinal).toBe(isPayoutFinal);
    expect(rootSdk.KashierError).toBe(KashierError);
    expect(rootSdk.KashierConfigError).toBe(KashierConfigError);
    expect(rootSdk.KashierSignatureError).toBe(KashierSignatureError);
  });

  it('freezes all exported webhook constant arrays with exact values', () => {
    expect(Object.isFrozen(DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS)).toBe(true);
    expect(DEFAULT_REQUIRED_PAYMENT_SIGNED_FIELDS).toEqual([
      'status',
      'amount',
      'currency',
      'merchantOrderId',
    ]);

    expect(Object.isFrozen(PAYMENT_WEBHOOK_EVENTS)).toBe(true);
    expect(PAYMENT_WEBHOOK_EVENTS).toEqual([
      'pay',
      'authorize',
      'capture',
      'refund',
      'partial_refund',
      'void',
      'reject',
      'reversal',
    ]);

    expect(Object.isFrozen(PAYOUT_WEBHOOK_STATUSES)).toBe(true);
    expect(PAYOUT_WEBHOOK_STATUSES).toEqual([
      'PENDING',
      'INITIATED',
      'IN_TRANSIT',
      'TRANSFERRED',
      'FAILED',
      'PARTIALLY_TRANSFERRED',
    ]);

    expect(Object.isFrozen(WEBHOOK_SUBSCRIBABLE_EVENTS)).toBe(true);
    expect(WEBHOOK_SUBSCRIBABLE_EVENTS).toEqual([
      'pay',
      'authorize',
      'capture',
      'refund',
      'void',
      'reversal',
      'INITIATED',
      'IN_TRANSIT',
      'TRANSFERRED',
      'FAILED',
    ]);
  });
});

describe('payment webhook verification (verifyPaymentWebhook & parsePaymentWebhook)', () => {
  it('verifies the official Kashier test vector (9610477b...) across string, Uint8Array, padded key, and uppercase hex', async () => {
    const rawJson = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
    const rawBytes = new TextEncoder().encode(rawJson);

    // Cross-verify digest against independent node:crypto oracle
    expect(signPaymentOracle(OFFICIAL_PAYMENT_PAYLOAD, OFFICIAL_PAYMENT_KEY)).toBe(
      OFFICIAL_PAYMENT_DIGEST,
    );

    expect(
      await verifyPaymentWebhook(
        { rawBody: rawJson, signature: OFFICIAL_PAYMENT_DIGEST },
        OFFICIAL_PAYMENT_KEY,
      ),
    ).toBe(true);

    expect(
      await verifyPaymentWebhook(
        { rawBody: rawBytes, signature: OFFICIAL_PAYMENT_DIGEST.toUpperCase() },
        `  ${OFFICIAL_PAYMENT_KEY}  `,
      ),
    ).toBe(true);

    const parsed: PaymentWebhookEvent = await parsePaymentWebhook(
      { rawBody: rawBytes, signature: OFFICIAL_PAYMENT_DIGEST },
      ` ${OFFICIAL_PAYMENT_KEY}\t`,
    );

    expect(parsed.event).toBe('pay');
    expect(parsed.data.status).toBe('SUCCESS');
    expect(parsed.data.channel).toBe('online | e-commerce');
    expect(parsed.data.cardToken).toBe('tok_recurring_123');
    expect(parsed.data.cardDataToken).toBe('cdt_456');
    expect(parsed.data.agreementId).toBe('agr_789');
    expect(parsed.data.customerReference).toBe('cust_001');
    expect(parsed.data.card?.maskedCard).toBe('411111******1111');
    expect(parsed.data.agreement?.type).toBe('recurring');
  });

  it("enforces strict RFC 3986 value-only encoding (!'()* , spaces, |, UTF-8) and ASCII code-point sort", async () => {
    const apiKey = 'pay_key_rfc3986_secret';
    const payload = {
      event: 'pay',
      data: {
        ZField: 'alpha',
        aField: "a!b'c(d)e*f | مرحبا",
        amount: 42.5,
        currency: 'EGP',
        merchantOrderId: 'ORD-3986',
        status: 'SUCCESS',
        isCaptured: true,
        // Unsorted with uppercase 'ZField' after lowercase 'aField'
        signatureKeys: [
          'aField',
          'status',
          'ZField',
          'merchantOrderId',
          'currency',
          'amount',
          'isCaptured',
        ],
      },
    };
    const rawBody = JSON.stringify(payload);
    const expectedSig = signPaymentOracle(payload, apiKey);

    expect(await verifyPaymentWebhook({ rawBody, signature: expectedSig }, apiKey)).toBe(true);

    // URLSearchParams ('+' for space & unencoded !'()*) must NOT match
    const badSearchParams = new URLSearchParams();
    const sortedKeys = [...payload.data.signatureKeys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const key of sortedKeys) {
      badSearchParams.set(key, String(payload.data[key as keyof typeof payload.data]));
    }
    const plusEncodedSig = nodeHmacSha256Hex(apiKey, badSearchParams.toString());
    expect(plusEncodedSig).not.toBe(expectedSig);
    expect(await verifyPaymentWebhook({ rawBody, signature: plusEncodedSig }, apiKey)).toBe(false);

    await expect(
      parsePaymentWebhook({ rawBody, signature: plusEncodedSig }, apiKey),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'SIGNATURE_MISMATCH',
    });

    // localeCompare ordering ('aField' before 'ZField') must NOT match ASCII ordering ('ZField' before 'aField')
    const localeSorted = [...payload.data.signatureKeys].sort((a, b) => a.localeCompare(b));
    if (localeSorted.indexOf('aField') < localeSorted.indexOf('ZField')) {
      const localeCanonical = localeSorted
        .map(
          (k) =>
            `${k}=${rfc3986OracleEncode(payload.data[k as keyof typeof payload.data] as string | number | boolean)}`,
        )
        .join('&');
      const localeSig = nodeHmacSha256Hex(apiKey, localeCanonical);
      expect(await verifyPaymentWebhook({ rawBody, signature: localeSig }, apiKey)).toBe(false);
    }
  });

  it('enforces default & custom requiredSignedFields and allows [] opt-out', async () => {
    const apiKey = 'pay_key_guard_secret';
    const downgradedPayload = {
      event: 'pay',
      data: {
        transactionId: 'TX-ONLY-1',
        status: 'SUCCESS',
        amount: 100,
        currency: 'EGP',
        merchantOrderId: 'ORD-GUARD-1',
        // Attacker omits 'amount' from signatureKeys
        signatureKeys: ['transactionId', 'status', 'currency', 'merchantOrderId'],
      },
    };
    const rawBody = JSON.stringify(downgradedPayload);
    const validDowngradedSig = signPaymentOracle(downgradedPayload, apiKey);

    // Default guard rejects missing 'amount'
    expect(await verifyPaymentWebhook({ rawBody, signature: validDowngradedSig }, apiKey)).toBe(
      false,
    );
    await expect(
      parsePaymentWebhook({ rawBody, signature: validDowngradedSig }, apiKey),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });

    // Custom requiredSignedFields rejects missing 'orderReference'
    await expect(
      parsePaymentWebhook({ rawBody, signature: validDowngradedSig }, apiKey, {
        requiredSignedFields: ['transactionId', 'orderReference'],
      }),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });

    // Custom requiredSignedFields passes when all requested fields are signed
    const customParsed = await parsePaymentWebhook(
      { rawBody, signature: validDowngradedSig },
      apiKey,
      { requiredSignedFields: ['transactionId', 'status'] },
    );
    expect(customParsed.data.transactionId).toBe('TX-ONLY-1');

    // Explicit [] disables the guard
    expect(
      await verifyPaymentWebhook({ rawBody, signature: validDowngradedSig }, apiKey, {
        requiredSignedFields: [],
      }),
    ).toBe(true);
  });

  it('handles missing/malformed signatures, invalid UTF-8/JSON, prototype/non-primitive keys, and invalid config without leaking secrets', async () => {
    const secretKey = 'super_secret_payment_api_key_999';
    const rawBody = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
    const validHex = 'a'.repeat(64);
    const badHex = 'not-a-64-hex-signature-value-SECRET';

    // MISSING_SIGNATURE
    for (const sig of [undefined, null, '', '   ', 123 as unknown as string]) {
      expect(await verifyPaymentWebhook({ rawBody, signature: sig }, secretKey)).toBe(false);
      await expect(
        parsePaymentWebhook({ rawBody, signature: sig }, secretKey),
      ).rejects.toMatchObject({
        name: 'KashierSignatureError',
        code: 'MISSING_SIGNATURE',
      });
    }

    // INVALID_HEX
    for (const sig of [badHex, 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), ` ${validHex} `]) {
      expect(await verifyPaymentWebhook({ rawBody, signature: sig }, secretKey)).toBe(false);
      let caught: unknown;
      try {
        await parsePaymentWebhook({ rawBody, signature: sig }, secretKey);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierSignatureError);
      const sigErr = caught as KashierSignatureError;
      expect(sigErr.code).toBe('INVALID_HEX');
      expect(sigErr.message).not.toContain(secretKey);
      expect(sigErr.message).not.toContain(sig.trim());
      expect(JSON.stringify(sigErr.toJSON())).not.toContain(secretKey);
      expect(JSON.stringify(sigErr.toJSON())).not.toContain(sig.trim());
    }

    // MALFORMED_PAYLOAD cases
    const malformedBodies: unknown[] = [
      new Uint8Array([0xff, 0xfe, 0xfd]), // invalid UTF-8
      12345, // non string/Uint8Array
      '{not-json',
      'null',
      '[]',
      '"string"',
      JSON.stringify({ data: { signatureKeys: ['status'] } }), // missing event
      JSON.stringify({ event: '   ', data: { signatureKeys: ['status'] } }), // blank event
      JSON.stringify({ event: 'pay', data: [] }), // non-plain data
      JSON.stringify({ event: 'pay', data: { signatureKeys: [] } }), // empty signatureKeys
      JSON.stringify({ event: 'pay', data: { signatureKeys: [''], '': 'x' } }), // blank key
      // Own __proto__ key via JSON.parse
      '{"event":"pay","data":{"__proto__":"evil","signatureKeys":["__proto__"]}}',
      // Inherited prototype property (toString)
      JSON.stringify({ event: 'pay', data: { signatureKeys: ['toString'] } }),
      // Missing own property
      JSON.stringify({ event: 'pay', data: { signatureKeys: ['status'] } }),
      // Non-primitive values (null, object, array)
      JSON.stringify({ event: 'pay', data: { status: null, signatureKeys: ['status'] } }),
      JSON.stringify({ event: 'pay', data: { status: { a: 1 }, signatureKeys: ['status'] } }),
      JSON.stringify({ event: 'pay', data: { status: ['SUCCESS'], signatureKeys: ['status'] } }),
      // Lone UTF-16 surrogate in signed field (encodeURIComponent throws URIError)
      '{"event":"pay","data":{"status":"SUCCESS","amount":1,"currency":"EGP","merchantOrderId":"\\ud800","signatureKeys":["status","amount","currency","merchantOrderId"]}}',
    ];

    for (const body of malformedBodies) {
      const input = { rawBody: body as string | Uint8Array, signature: validHex };
      expect(await verifyPaymentWebhook(input, secretKey, { requiredSignedFields: [] })).toBe(
        false,
      );
      await expect(
        parsePaymentWebhook(input, secretKey, { requiredSignedFields: [] }),
      ).rejects.toMatchObject({
        name: 'KashierSignatureError',
        code: 'MALFORMED_PAYLOAD',
      });
    }

    // Non-object input
    expect(
      await verifyPaymentWebhook(
        null as unknown as { rawBody: string; signature: string },
        secretKey,
      ),
    ).toBe(false);
    await expect(
      parsePaymentWebhook(null as unknown as { rawBody: string; signature: string }, secretKey),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MALFORMED_PAYLOAD',
    });

    // Invalid config (key / options) -> KashierConfigError in parse*, false in verify*
    for (const badKey of ['', '   ', null as unknown as string, 42 as unknown as string]) {
      expect(await verifyPaymentWebhook({ rawBody, signature: validHex }, badKey)).toBe(false);
      let caught: unknown;
      try {
        await parsePaymentWebhook({ rawBody, signature: validHex }, badKey);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
    }

    const badOptions: unknown[] = [
      'bad',
      [],
      { requiredSignedFields: 'status' },
      { requiredSignedFields: [''] },
      { requiredSignedFields: [123] },
      { requiredSignedFields: ['__proto__'] },
    ];
    for (const opts of badOptions) {
      expect(
        await verifyPaymentWebhook(
          { rawBody, signature: validHex },
          secretKey,
          opts as { requiredSignedFields?: readonly string[] },
        ),
      ).toBe(false);
      await expect(
        parsePaymentWebhook(
          { rawBody, signature: validHex },
          secretKey,
          opts as { requiredSignedFields?: readonly string[] },
        ),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    // SIGNATURE_MISMATCH never echoes raw secret or signature
    const wrongSig = 'f'.repeat(64);
    let mismatchErr: unknown;
    try {
      await parsePaymentWebhook({ rawBody, signature: wrongSig }, secretKey);
    } catch (err) {
      mismatchErr = err;
    }
    expect(mismatchErr).toBeInstanceOf(KashierSignatureError);
    const errObj = mismatchErr as KashierSignatureError;
    expect(errObj.code).toBe('SIGNATURE_MISMATCH');
    expect(errObj.cause).toBeUndefined();
    const serialized = JSON.stringify(errObj.toJSON());
    expect(errObj.message).not.toContain(secretKey);
    expect(errObj.message).not.toContain(wrongSig);
    expect(serialized).not.toContain(secretKey);
    expect(serialized).not.toContain(wrongSig);
  });
});

describe('payout webhook verification (verifyPayoutWebhook & parsePayoutWebhook)', () => {
  const transferKey = 'transfer_api_key_secret_42';

  const singlePayoutPayload = {
    merchantTransferId: 'transfer 12345 | urgent! (eg)',
    method: 'wallet',
    amount: 10,
    merchantId: 'MID-TEST-REDACTED',
    status: 'INITIATED',
    openForReturn: true,
    // Deliberately unsorted array order (matches Kashier docs)
    signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
  };

  const batchPayoutPayload = {
    merchantBatchId: 'BATCH-2026-01',
    batchId: 'kash-batch-99',
    method: 'bank_transfer',
    amount: 5000,
    merchantId: 'MID-TEST-REDACTED',
    status: 'TRANSFERRED',
    openForReturn: false,
    signatureKeys: ['merchantBatchId', 'batchId', 'method', 'amount', 'merchantId', 'status'],
  };

  it('verifies single and batch payout payloads in exact unsorted raw order without URL-encoding', async () => {
    const singleRaw = JSON.stringify(singlePayoutPayload);
    const singleSig = signPayoutOracle(singlePayoutPayload, transferKey);

    expect(
      await verifyPayoutWebhook({ rawBody: singleRaw, signature: singleSig }, `  ${transferKey}  `),
    ).toBe(true);

    const parsedSingle = await parsePayoutWebhook(
      { rawBody: new TextEncoder().encode(singleRaw), signature: singleSig.toUpperCase() },
      transferKey,
    );
    expect(parsedSingle.status).toBe('INITIATED');
    expect('merchantTransferId' in parsedSingle && parsedSingle.merchantTransferId).toBe(
      'transfer 12345 | urgent! (eg)',
    );

    const batchRaw = JSON.stringify(batchPayoutPayload);
    const batchSig = signPayoutOracle(batchPayoutPayload, transferKey);
    expect(await verifyPayoutWebhook({ rawBody: batchRaw, signature: batchSig }, transferKey)).toBe(
      true,
    );
    const parsedBatch = await parsePayoutWebhook(
      { rawBody: batchRaw, signature: batchSig },
      transferKey,
    );
    expect(parsedBatch.status).toBe('TRANSFERRED');
    expect(parsedBatch.openForReturn).toBe(false);

    // Sorting signatureKeys MUST fail HMAC
    const sortedCanonical = [...singlePayoutPayload.signatureKeys]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((k) => `${k}=${String(singlePayoutPayload[k as keyof typeof singlePayoutPayload])}`)
      .join('&');
    const sortedSig = nodeHmacSha256Hex(transferKey, sortedCanonical);
    expect(sortedSig).not.toBe(singleSig);
    expect(
      await verifyPayoutWebhook({ rawBody: singleRaw, signature: sortedSig }, transferKey),
    ).toBe(false);

    // URL-encoding values MUST fail HMAC
    const encodedCanonical = singlePayoutPayload.signatureKeys
      .map(
        (k) =>
          `${k}=${rfc3986OracleEncode(singlePayoutPayload[k as keyof typeof singlePayoutPayload] as string | number | boolean)}`,
      )
      .join('&');
    const encodedSig = nodeHmacSha256Hex(transferKey, encodedCanonical);
    expect(encodedSig).not.toBe(singleSig);
    expect(
      await verifyPayoutWebhook({ rawBody: singleRaw, signature: encodedSig }, transferKey),
    ).toBe(false);
  });

  it('rejects { event, data } payment envelopes, missing signed fields, and blank transferApiKey without leaking secrets', async () => {
    const paymentRaw = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
    expect(
      await verifyPayoutWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        transferKey,
      ),
    ).toBe(false);
    await expect(
      parsePayoutWebhook({ rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST }, transferKey),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MALFORMED_PAYLOAD',
    });

    // Missing required field ('merchantId') fails default guard
    const downgraded = {
      merchantTransferId: 'tx-1',
      amount: 10,
      status: 'TRANSFERRED',
      merchantId: 'MID-TEST-REDACTED',
      signatureKeys: ['merchantTransferId', 'amount', 'status'],
    };
    const downgradedRaw = JSON.stringify(downgraded);
    const downgradedSig = signPayoutOracle(downgraded, transferKey);

    expect(
      await verifyPayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, transferKey),
    ).toBe(false);
    await expect(
      parsePayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, transferKey),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });

    // Opt-out with requiredSignedFields: [] succeeds
    expect(
      await verifyPayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, transferKey, {
        requiredSignedFields: [],
      }),
    ).toBe(true);

    // Empty {} options still enforce default requiredSignedFields; invalid options throw KashierConfigError
    await expect(
      parsePayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, transferKey, {}),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });
    for (const badOpts of [
      'bad',
      [],
      { requiredSignedFields: 'status' },
      { requiredSignedFields: ['__proto__'] },
      { requiredSignedFields: [' constructor '] },
    ]) {
      expect(
        await verifyPayoutWebhook(
          { rawBody: downgradedRaw, signature: downgradedSig },
          transferKey,
          badOpts as never,
        ),
      ).toBe(false);
      await expect(
        parsePayoutWebhook(
          { rawBody: downgradedRaw, signature: downgradedSig },
          transferKey,
          badOpts as never,
        ),
      ).rejects.toBeInstanceOf(KashierConfigError);
    }

    // Duplicate signatureKeys, non-string status, and BOM-prefixed bytes fail closed
    const dupPayout = {
      ...singlePayoutPayload,
      signatureKeys: ['status', 'status', 'amount', 'merchantId'],
    };
    const dupSig = signPayoutOracle(dupPayout, transferKey);
    await expect(
      parsePayoutWebhook({ rawBody: JSON.stringify(dupPayout), signature: dupSig }, transferKey),
    ).rejects.toMatchObject({ name: 'KashierSignatureError', code: 'MALFORMED_PAYLOAD' });

    const numericStatusPayout = {
      ...singlePayoutPayload,
      status: 200,
    };
    const numericStatusSig = signPayoutOracle(numericStatusPayout, transferKey);
    await expect(
      parsePayoutWebhook(
        { rawBody: JSON.stringify(numericStatusPayout), signature: numericStatusSig },
        transferKey,
        { requiredSignedFields: [] },
      ),
    ).rejects.toMatchObject({ name: 'KashierSignatureError', code: 'MALFORMED_PAYLOAD' });

    const bomBytes = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode(JSON.stringify(singlePayoutPayload)),
    ]);
    await expect(
      parsePayoutWebhook(
        { rawBody: bomBytes, signature: signPayoutOracle(singlePayoutPayload, transferKey) },
        transferKey,
      ),
    ).rejects.toMatchObject({ name: 'KashierSignatureError', code: 'MALFORMED_PAYLOAD' });

    // Throwing getter & unbounded/secret status on getPayoutFinalityStatus never throw or echo ksk_
    const throwingInput = Object.defineProperty({}, 'openForReturn', {
      enumerable: true,
      get() {
        throw new Error('getter boom');
      },
    }) as never;
    expect(getPayoutFinalityStatus(throwingInput).outcome).toBe('unknown');
    expect(isPayoutFinal(throwingInput)).toBe(false);

    const longUnknown = getPayoutFinalityStatus({
      status: `ksk_test_leaked_token_${'X'.repeat(100)}`,
    });
    expect(longUnknown.outcome).toBe('unknown');
    expect(longUnknown.reason).not.toContain('ksk_test_');
    expect(longUnknown.reason.length).toBeLessThan(140);

    // Blank transferApiKey -> KashierConfigError on parse*, false on verify*
    expect(
      await verifyPayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, '   '),
    ).toBe(false);
    await expect(
      parsePayoutWebhook({ rawBody: downgradedRaw, signature: downgradedSig }, ''),
    ).rejects.toBeInstanceOf(KashierConfigError);

    // Secret/signature non-leakage on mismatch
    const wrongSig = 'e'.repeat(64);
    let caught: unknown;
    try {
      await parsePayoutWebhook(
        { rawBody: JSON.stringify(singlePayoutPayload), signature: wrongSig },
        transferKey,
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(KashierSignatureError);
    const sigErr = caught as KashierSignatureError;
    expect(sigErr.code).toBe('SIGNATURE_MISMATCH');
    expect(sigErr.message).not.toContain(transferKey);
    expect(sigErr.message).not.toContain(wrongSig);
    expect(JSON.stringify(sigErr.toJSON())).not.toContain(transferKey);
    expect(JSON.stringify(sigErr.toJSON())).not.toContain(wrongSig);
  });
});

describe('payout finality helpers (getPayoutFinalityStatus & isPayoutFinal)', () => {
  it('enforces the fail-closed openForReturn truth matrix and isPayoutFinal invariant', () => {
    const cases: Array<{
      name: string;
      input: unknown;
      outcome: string;
      isFinal: boolean;
      isSettledFinal: boolean;
      isReturnable: boolean;
    }> = [
      {
        name: 'TRANSFERRED + openForReturn: false -> final_transferred',
        input: { status: 'TRANSFERRED', openForReturn: false },
        outcome: 'final_transferred',
        isFinal: true,
        isSettledFinal: true,
        isReturnable: false,
      },
      {
        name: 'TRANSFERRED + openForReturn: true -> returnable_transferred',
        input: { status: 'TRANSFERRED', openForReturn: true },
        outcome: 'returnable_transferred',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: true,
      },
      {
        name: 'TRANSFERRED + openForReturn omitted -> returnable_transferred (fail closed)',
        input: { status: 'TRANSFERRED' },
        outcome: 'returnable_transferred',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: true,
      },
      {
        name: 'TRANSFERRED + openForReturn: null -> returnable_transferred (fail closed)',
        input: { status: 'TRANSFERRED', openForReturn: null },
        outcome: 'returnable_transferred',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: true,
      },
      {
        name: 'TRANSFERRED + openForReturn: "false" (non-boolean) -> returnable_transferred',
        input: { status: 'TRANSFERRED', openForReturn: 'false' },
        outcome: 'returnable_transferred',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: true,
      },
      {
        name: 'TRANSFERRED + openForReturn: 0 (non-boolean) -> returnable_transferred',
        input: { status: 'TRANSFERRED', openForReturn: 0 },
        outcome: 'returnable_transferred',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: true,
      },
      {
        name: 'FAILED -> final_failed',
        input: { status: 'FAILED' },
        outcome: 'final_failed',
        isFinal: true,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'FAILED + openForReturn: true -> still final_failed',
        input: { status: 'FAILED', openForReturn: true },
        outcome: 'final_failed',
        isFinal: true,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'PENDING -> in_progress',
        input: { status: 'PENDING' },
        outcome: 'in_progress',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'INITIATED -> in_progress',
        input: { status: 'INITIATED' },
        outcome: 'in_progress',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'IN_TRANSIT -> in_progress',
        input: { status: 'IN_TRANSIT' },
        outcome: 'in_progress',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'PARTIALLY_TRANSFERRED -> in_progress',
        input: { status: 'PARTIALLY_TRANSFERRED', openForReturn: false },
        outcome: 'in_progress',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'unrecognized status -> unknown',
        input: { status: 'SETTLED_MAYBE', openForReturn: false },
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'lowercase transferred -> unknown (fail closed)',
        input: { status: 'transferred', openForReturn: false },
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'blank status -> unknown',
        input: { status: '   ', openForReturn: false },
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'missing status -> unknown',
        input: { openForReturn: false },
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'null input -> unknown',
        input: null,
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'undefined input -> unknown',
        input: undefined,
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
      {
        name: 'array input -> unknown',
        input: ['TRANSFERRED'],
        outcome: 'unknown',
        isFinal: false,
        isSettledFinal: false,
        isReturnable: false,
      },
    ];

    for (const testCase of cases) {
      const assessment = getPayoutFinalityStatus(testCase.input as PayoutFinalityInput);
      expect(assessment.outcome, testCase.name).toBe(testCase.outcome);
      expect(assessment.isFinal, testCase.name).toBe(testCase.isFinal);
      expect(assessment.isSettledFinal, testCase.name).toBe(testCase.isSettledFinal);
      expect(assessment.isReturnable, testCase.name).toBe(testCase.isReturnable);
      expect(typeof assessment.reason, testCase.name).toBe('string');
      expect(assessment.reason.length, testCase.name).toBeGreaterThan(0);
      expect(isPayoutFinal(testCase.input as PayoutFinalityInput), testCase.name).toBe(
        assessment.isFinal,
      );
    }
  });
});

describe('unified mixed-endpoint dispatch (verifyWebhook & parseWebhook)', () => {
  const transferKey = 'unified_transfer_secret_77';
  const payoutPayload = {
    merchantTransferId: 'TR-UNIFIED-1',
    method: 'wallet',
    amount: 250,
    merchantId: 'MID-TEST-REDACTED',
    status: 'TRANSFERRED',
    openForReturn: false,
    signatureKeys: ['merchantTransferId', 'method', 'amount', 'merchantId', 'status'],
  };

  it('routes payment and payout webhooks cleanly to their respective keys and returns discriminated unions', async () => {
    const paymentRaw = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
    const payoutRaw = JSON.stringify(payoutPayload);
    const payoutSig = signPayoutOracle(payoutPayload, transferKey);

    // Payment webhook succeeds even when only paymentApiKey is supplied
    expect(
      await verifyWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).toBe(true);

    const parsedPayment = await parseWebhook(
      { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
      { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
    );
    expect(parsedPayment.kind).toBe('payment');
    if (parsedPayment.kind === 'payment') {
      expect(parsedPayment.event.event).toBe('pay');
      expect(parsedPayment.event.data.merchantOrderId).toBe('1653481557813');
    }

    // Payout webhook succeeds even when only transferApiKey is supplied
    expect(
      await verifyWebhook(
        { rawBody: payoutRaw, signature: payoutSig },
        { transferApiKey: transferKey },
      ),
    ).toBe(true);

    const parsedPayout = await parseWebhook(
      { rawBody: new TextEncoder().encode(payoutRaw), signature: payoutSig },
      { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
    );
    expect(parsedPayout.kind).toBe('payout');
    if (parsedPayout.kind === 'payout') {
      expect(parsedPayout.event.status).toBe('TRANSFERRED');
      expect(isPayoutFinal(parsedPayout.event)).toBe(true);
    }
  });

  it('forwards paymentRequiredSignedFields and payoutRequiredSignedFields strictly', async () => {
    const minimalPayment = {
      event: 'pay',
      data: {
        transactionId: 'TX-MIN-1',
        signatureKeys: ['transactionId'],
      },
    };
    const minimalPaymentRaw = JSON.stringify(minimalPayment);
    const minimalPaymentSig = signPaymentOracle(minimalPayment, OFFICIAL_PAYMENT_KEY);

    // Fails by default
    await expect(
      parseWebhook(
        { rawBody: minimalPaymentRaw, signature: minimalPaymentSig },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });

    // Passes when paymentRequiredSignedFields is overridden
    const verifiedPay = await parseWebhook(
      { rawBody: minimalPaymentRaw, signature: minimalPaymentSig },
      { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      { paymentRequiredSignedFields: ['transactionId'] },
    );
    expect(verifiedPay.kind).toBe('payment');

    // Payout override
    const minimalPayout = {
      merchantTransferId: 'TR-MIN-1',
      status: 'INITIATED',
      signatureKeys: ['merchantTransferId', 'status'],
    };
    const minimalPayoutRaw = JSON.stringify(minimalPayout);
    const minimalPayoutSig = signPayoutOracle(minimalPayout, transferKey);

    await expect(
      parseWebhook(
        { rawBody: minimalPayoutRaw, signature: minimalPayoutSig },
        { transferApiKey: transferKey },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNED_FIELDS',
    });

    const verifiedPayout = await parseWebhook(
      { rawBody: minimalPayoutRaw, signature: minimalPayoutSig },
      { transferApiKey: transferKey },
      { payoutRequiredSignedFields: [] },
    );
    expect(verifiedPayout.kind).toBe('payout');
  });

  it('rejects ambiguous shapes, unrecognized JSON, malformed JSON, missing matched keys, and invalid options', async () => {
    const validHex = 'b'.repeat(64);
    const paymentRaw = JSON.stringify(OFFICIAL_PAYMENT_PAYLOAD);
    const payoutRaw = JSON.stringify(payoutPayload);

    // Ambiguous payload (both payment envelope AND top-level signatureKeys)
    const ambiguousRaw = JSON.stringify({
      event: 'pay',
      data: OFFICIAL_PAYMENT_PAYLOAD.data,
      signatureKeys: ['status', 'amount', 'merchantId'],
      status: 'TRANSFERRED',
      amount: 1,
      merchantId: 'MID-TEST-REDACTED',
    });
    expect(
      await verifyWebhook(
        { rawBody: ambiguousRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
      ),
    ).toBe(false);
    await expect(
      parseWebhook(
        { rawBody: ambiguousRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'UNKNOWN_PAYLOAD_SHAPE',
    });

    // Unrecognized JSON object
    const unknownRaw = JSON.stringify({ hello: 'world' });
    expect(
      await verifyWebhook(
        { rawBody: unknownRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
      ),
    ).toBe(false);
    await expect(
      parseWebhook(
        { rawBody: unknownRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY, transferApiKey: transferKey },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'UNKNOWN_PAYLOAD_SHAPE',
    });

    // Unsigned or malformed-hex payload must fail with MISSING_SIGNATURE / INVALID_HEX before JSON parse or key lookup
    await expect(
      parseWebhook(
        { rawBody: '{"signatureKeys":[]}', signature: undefined },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MISSING_SIGNATURE',
    });
    await expect(
      parseWebhook(
        { rawBody: '{invalid', signature: 'not-hex' },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'INVALID_HEX',
    });

    // Malformed JSON
    await expect(
      parseWebhook(
        { rawBody: '{invalid', signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MALFORMED_PAYLOAD',
    });

    // Lone UTF-16 surrogate in signed payment field -> KashierSignatureError (not raw URIError)
    const loneSurrogateRaw =
      '{"event":"pay","data":{"status":"SUCCESS","amount":1,"currency":"EGP","merchantOrderId":"\\ud800","signatureKeys":["status","amount","currency","merchantOrderId"]}}';
    expect(
      await verifyWebhook(
        { rawBody: loneSurrogateRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).toBe(false);
    await expect(
      parseWebhook(
        { rawBody: loneSurrogateRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toMatchObject({
      name: 'KashierSignatureError',
      code: 'MALFORMED_PAYLOAD',
    });

    // Missing matched key -> KashierConfigError (and verifyWebhook -> false)
    expect(
      await verifyWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        { transferApiKey: transferKey },
      ),
    ).toBe(false);
    await expect(
      parseWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        { transferApiKey: transferKey },
      ),
    ).rejects.toBeInstanceOf(KashierConfigError);

    expect(
      await verifyWebhook(
        { rawBody: payoutRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).toBe(false);
    await expect(
      parseWebhook(
        { rawBody: payoutRaw, signature: validHex },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
      ),
    ).rejects.toBeInstanceOf(KashierConfigError);

    // Invalid keys object or options -> KashierConfigError
    await expect(
      parseWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        null as unknown as { paymentApiKey: string },
      ),
    ).rejects.toBeInstanceOf(KashierConfigError);

    await expect(
      parseWebhook(
        { rawBody: paymentRaw, signature: OFFICIAL_PAYMENT_DIGEST },
        { paymentApiKey: OFFICIAL_PAYMENT_KEY },
        { paymentRequiredSignedFields: [''] },
      ),
    ).rejects.toBeInstanceOf(KashierConfigError);

    await expect(
      parseWebhook(
        { rawBody: payoutRaw, signature: validHex },
        { transferApiKey: transferKey },
        { payoutRequiredSignedFields: 'status' as unknown as readonly string[] },
      ),
    ).rejects.toBeInstanceOf(KashierConfigError);
  });
});
