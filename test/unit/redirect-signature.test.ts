import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  Kashier,
  KashierConfigError,
  KashierSignatureError,
  parseRedirectParams,
  REDIRECT_SIGNATURE_FIELDS,
  type RedirectSignatureField,
  verifyRedirectSignature,
} from '../../src/index';

const TEST_PAYMENT_API_KEY = 'pay_api_redirect_secret_987654321';

function signCanonicalNodeCrypto(
  fields: Partial<Record<RedirectSignatureField, string | null | undefined>>,
  paymentApiKey: string = TEST_PAYMENT_API_KEY,
): { canonicalBody: string; signature: string } {
  const canonicalBody = REDIRECT_SIGNATURE_FIELDS.map(
    (field) => `${field}=${fields[field] ?? 'null'}`,
  ).join('&');
  const signature = createHmac('sha256', paymentApiKey).update(canonicalBody).digest('hex');
  return { canonicalBody, signature };
}

describe('Redirect callback signature verification (AD-18)', () => {
  it('locks REDIRECT_SIGNATURE_FIELDS to the exact frozen non-alphabetical 10-field order', () => {
    expect(Object.isFrozen(REDIRECT_SIGNATURE_FIELDS)).toBe(true);
    expect(REDIRECT_SIGNATURE_FIELDS).toEqual([
      'paymentStatus',
      'cardDataToken',
      'maskedCard',
      'merchantOrderId',
      'orderId',
      'cardBrand',
      'orderReference',
      'transactionId',
      'amount',
      'currency',
    ]);
    expect(REDIRECT_SIGNATURE_FIELDS).toHaveLength(10);
  });

  it('matches an independent node:crypto HMAC-SHA256 digest with absent -> "null", explicit "" preserved, and excluded mode/custom params', async () => {
    const fields: Partial<Record<RedirectSignatureField, string | null | undefined>> = {
      paymentStatus: 'SUCCESS',
      // cardDataToken intentionally absent -> coerced to 'null'
      maskedCard: '512345******2346',
      merchantOrderId: 'ORD-2026-1001',
      orderId: '9f8e7d6c-5b4a-3210-fedc-ba9876543210',
      cardBrand: '', // explicit empty string -> preserved verbatim, NOT 'null'
      orderReference: 'INV/2026 01+A', // special chars decoded raw, never re-encoded
      // transactionId intentionally null -> coerced to 'null'
      transactionId: null,
      amount: '250.50',
      currency: 'EGP',
    };

    const { canonicalBody, signature } = signCanonicalNodeCrypto(fields);
    expect(canonicalBody).toBe(
      'paymentStatus=SUCCESS&cardDataToken=null&maskedCard=512345******2346' +
        '&merchantOrderId=ORD-2026-1001&orderId=9f8e7d6c-5b4a-3210-fedc-ba9876543210' +
        '&cardBrand=&orderReference=INV/2026 01+A&transactionId=null&amount=250.50&currency=EGP',
    );

    // Proving Kashier's buggy JS doc behavior ('undefined' coercion) fails closed
    const buggyUndefinedBody = canonicalBody.replaceAll('=null', '=undefined');
    const buggySig = createHmac('sha256', TEST_PAYMENT_API_KEY)
      .update(buggyUndefinedBody)
      .digest('hex');

    // Proving alphabetical sorting fails closed
    const sortedBody = [...REDIRECT_SIGNATURE_FIELDS]
      .sort()
      .map((field) => `${field}=${fields[field] ?? 'null'}`)
      .join('&');
    const sortedSig = createHmac('sha256', TEST_PAYMENT_API_KEY).update(sortedBody).digest('hex');

    const queryParams = new URLSearchParams([
      ['paymentStatus', 'SUCCESS'],
      ['maskedCard', '512345******2346'],
      ['merchantOrderId', 'ORD-2026-1001'],
      ['orderId', '9f8e7d6c-5b4a-3210-fedc-ba9876543210'],
      ['cardBrand', ''],
      ['orderReference', 'INV/2026 01+A'],
      ['amount', '250.50'],
      ['currency', 'EGP'],
      ['mode', 'test'],
      ['utm_source', 'checkout'],
      ['utm_source', 'duplicate-custom-ok'],
      ['next', 'https://merchant.example.com/done'],
      ['signature', signature],
    ]);

    expect(await verifyRedirectSignature(queryParams, TEST_PAYMENT_API_KEY)).toBe(true);

    const parsed = await parseRedirectParams(queryParams, TEST_PAYMENT_API_KEY);
    expect(parsed).toEqual({
      paymentStatus: 'SUCCESS',
      maskedCard: '512345******2346',
      merchantOrderId: 'ORD-2026-1001',
      orderId: '9f8e7d6c-5b4a-3210-fedc-ba9876543210',
      cardBrand: '',
      orderReference: 'INV/2026 01+A',
      amount: '250.50',
      currency: 'EGP',
      mode: 'test',
      signature,
    });
    expect('cardDataToken' in parsed).toBe(false);
    expect('transactionId' in parsed).toBe(false);
    expect('utm_source' in parsed).toBe(false);
    expect(parsed.cardDataToken).toBeUndefined();
    expect(parsed.transactionId).toBeUndefined();

    // Buggy 'undefined' coercion and alphabetical sorting signatures must be rejected
    const withBuggySig = new URLSearchParams(queryParams);
    withBuggySig.set('signature', buggySig);
    expect(await verifyRedirectSignature(withBuggySig, TEST_PAYMENT_API_KEY)).toBe(false);

    const withSortedSig = new URLSearchParams(queryParams);
    withSortedSig.set('signature', sortedSig);
    expect(await verifyRedirectSignature(withSortedSig, TEST_PAYMENT_API_KEY)).toBe(false);
  });

  it('verifies all 6 input formats, uppercase hex, fragments, URL-encoded values, and bound vs standalone parity', async () => {
    const fields: Partial<Record<RedirectSignatureField, string>> = {
      paymentStatus: 'SUCCESS',
      merchantOrderId: 'ORD-FMT-1',
      orderId: 'KASH-ORD-1',
      cardBrand: 'MasterCard',
      orderReference: 'REF 1+2/3',
      transactionId: 'TX-99',
      amount: '100.00',
      currency: 'EGP',
    };
    const { signature } = signCanonicalNodeCrypto(fields);
    const upperSig = signature.toUpperCase();

    const qs =
      'paymentStatus=SUCCESS&merchantOrderId=ORD-FMT-1&orderId=KASH-ORD-1&cardBrand=MasterCard' +
      '&orderReference=REF%201%2B2%2F3&transactionId=TX-99&amount=100.00&currency=EGP' +
      '&mode=test&utm=a&utm=b&next=https://merchant.example.com/ok' +
      `&signature=${upperSig}`;

    const nullProtoRecord = Object.assign(Object.create(null) as Record<string, unknown>, {
      paymentStatus: ['SUCCESS'],
      cardDataToken: undefined,
      maskedCard: null,
      merchantOrderId: 'ORD-FMT-1',
      orderId: 'KASH-ORD-1',
      cardBrand: 'MasterCard',
      orderReference: 'REF 1+2/3',
      transactionId: 'TX-99',
      amount: '100.00',
      currency: 'EGP',
      mode: 'test',
      utm: ['a', 'b'],
      signature: upperSig,
    });

    const inputs = [
      // 1. Full https:// URL (with and without #fragment)
      `https://merchant.example.com/callback?${qs}`,
      `https://merchant.example.com/callback?${qs}#section-1`,
      // 2. Relative /path?query (with and without #fragment, plus '://' inside query value)
      `/callback?${qs}`,
      `/callback?${qs}#receipt`,
      // 3. Raw query string (with and without leading '?' and '#fragment')
      `?${qs}`,
      `?${qs}#done`,
      qs,
      `${qs}#done`,
      // 4. URL instance
      new URL(`https://merchant.example.com/callback?${qs}#frag`),
      // 5. URLSearchParams instance
      new URLSearchParams(qs),
      // 6. Plain Record (plain object & null-prototype object)
      {
        paymentStatus: 'SUCCESS',
        cardDataToken: null,
        maskedCard: undefined,
        merchantOrderId: 'ORD-FMT-1',
        orderId: 'KASH-ORD-1',
        cardBrand: 'MasterCard',
        orderReference: 'REF 1+2/3',
        transactionId: 'TX-99',
        amount: '100.00',
        currency: 'EGP',
        mode: 'test',
        utm: ['a', 'b'],
        signature: upperSig,
      },
      nullProtoRecord as Readonly<Record<string, string | readonly string[] | null | undefined>>,
    ];

    const client = new Kashier({
      merchantId: 'MID-REDIRECT-1',
      secretKey: 'ksk_test_redirect_secret',
      paymentApiKey: TEST_PAYMENT_API_KEY,
      mode: 'test',
    });

    const otherClient = new Kashier({
      merchantId: 'MID-REDIRECT-2',
      secretKey: 'ksk_test_redirect_secret_other',
      paymentApiKey: 'different_tenant_payment_api_key',
      mode: 'test',
    });

    const expectedParsed = {
      paymentStatus: 'SUCCESS',
      merchantOrderId: 'ORD-FMT-1',
      orderId: 'KASH-ORD-1',
      cardBrand: 'MasterCard',
      orderReference: 'REF 1+2/3',
      transactionId: 'TX-99',
      amount: '100.00',
      currency: 'EGP',
      mode: 'test',
      signature: upperSig,
    };

    for (const input of inputs) {
      expect(await verifyRedirectSignature(input, TEST_PAYMENT_API_KEY)).toBe(true);
      expect(await client.sessions.verifyRedirectSignature(input)).toBe(true);
      expect(await otherClient.sessions.verifyRedirectSignature(input)).toBe(false);

      const standaloneParsed = await parseRedirectParams(input, TEST_PAYMENT_API_KEY);
      const boundParsed = await client.sessions.parseRedirectParams(input);
      expect(standaloneParsed).toEqual(expectedParsed);
      expect(boundParsed).toEqual(expectedParsed);
    }
  });

  it('rejects blank or non-string paymentApiKey without echoing the key', async () => {
    const { signature } = signCanonicalNodeCrypto({ paymentStatus: 'SUCCESS', amount: '10' });
    const qs = `paymentStatus=SUCCESS&amount=10&signature=${signature}`;

    const invalidKeys: unknown[] = ['', '   ', '\t\n', null, undefined, 12345];

    for (const badKey of invalidKeys) {
      // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
      expect(await verifyRedirectSignature(qs, badKey as any)).toBe(false);

      let caught: unknown;
      try {
        // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
        await parseRedirectParams(qs, badKey as any);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      const cfgErr = caught as KashierConfigError;
      if (badKey !== null && badKey !== undefined && String(badKey).trim().length > 0) {
        expect(cfgErr.message).not.toContain(String(badKey));
        expect(JSON.stringify(cfgErr.toJSON())).not.toContain(String(badKey));
      }
    }
  });

  it('trims padded paymentApiKey consistently with client.sessions and handles array/omitted/empty mode', async () => {
    const fields = {
      paymentStatus: 'SUCCESS',
      merchantOrderId: 'ORD-TRIM-MODE',
      amount: '50',
      currency: 'EGP',
    };
    const { signature } = signCanonicalNodeCrypto(fields);
    const paddedKey = `  ${TEST_PAYMENT_API_KEY}\n`;

    const client = new Kashier({
      merchantId: 'MID-TRIM-1',
      secretKey: 'ksk_test_trim_secret',
      paymentApiKey: paddedKey,
      mode: 'test',
    });

    expect(await client.sessions.verifyRedirectSignature({ ...fields, signature })).toBe(true);
    expect(await verifyRedirectSignature({ ...fields, signature }, paddedKey)).toBe(true);

    const fromOmittedMode = await parseRedirectParams({ ...fields, signature }, paddedKey);
    expect('mode' in fromOmittedMode).toBe(false);

    const fromArrayMode = await parseRedirectParams(
      { ...fields, mode: ['test'], signature },
      paddedKey,
    );
    expect(fromArrayMode.mode).toBe('test');

    const fromEmptyArrayMode = await parseRedirectParams(
      { ...fields, mode: [] as readonly string[], signature },
      paddedKey,
    );
    expect('mode' in fromEmptyArrayMode).toBe(false);
  });

  it('fails closed with MALFORMED_PAYLOAD on unparseable URLs, non-objects, duplicate signed keys, and non-string signed fields', async () => {
    const { signature } = signCanonicalNodeCrypto({
      paymentStatus: 'SUCCESS',
      amount: '10',
      currency: 'EGP',
    });

    const malformedInputs: unknown[] = [
      // Unparseable URLs containing '://'
      'http://[bad',
      'https://',
      '://broken',
      'https://example.com:99999/callback?amount=10',
      // Non-string / non-object inputs
      null,
      undefined,
      [],
      ['paymentStatus=SUCCESS'],
      42,
      true,
      new Date(),
      new Map([['signature', signature]]),
      // Duplicate signed field in query string (HTTP parameter pollution)
      `paymentStatus=SUCCESS&amount=10&amount=999&currency=EGP&signature=${signature}`,
      `https://merchant.example.com/cb?paymentStatus=SUCCESS&paymentStatus=FAILED&amount=10&currency=EGP&signature=${signature}`,
      `/cb?paymentStatus=SUCCESS&amount=10&currency=EGP&signature=${signature}&signature=${signature}`,
      // Duplicate signed field / signature in URLSearchParams
      new URLSearchParams([
        ['paymentStatus', 'SUCCESS'],
        ['amount', '10'],
        ['amount', '10'],
        ['currency', 'EGP'],
        ['signature', signature],
      ]),
      new URLSearchParams([
        ['paymentStatus', 'SUCCESS'],
        ['amount', '10'],
        ['currency', 'EGP'],
        ['signature', signature],
        ['signature', signature],
      ]),
      // Duplicate signed field / signature in Record
      {
        paymentStatus: 'SUCCESS',
        amount: ['10', '999'],
        currency: 'EGP',
        signature,
      },
      {
        paymentStatus: 'SUCCESS',
        amount: '10',
        currency: 'EGP',
        signature: [signature, signature],
      },
      // Non-string value on a signed field or signature in Record
      {
        paymentStatus: 'SUCCESS',
        amount: 10,
        currency: 'EGP',
        signature,
      },
      {
        paymentStatus: 'SUCCESS',
        amount: [10],
        currency: 'EGP',
        signature,
      },
      {
        paymentStatus: 'SUCCESS',
        amount: '10',
        currency: 'EGP',
        signature: 12345,
      },
    ];

    for (const input of malformedInputs) {
      // biome-ignore lint/suspicious/noExplicitAny: intentional malformed input test
      expect(await verifyRedirectSignature(input as any, TEST_PAYMENT_API_KEY)).toBe(false);

      let caught: unknown;
      try {
        // biome-ignore lint/suspicious/noExplicitAny: intentional malformed input test
        await parseRedirectParams(input as any, TEST_PAYMENT_API_KEY);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierSignatureError);
      expect((caught as KashierSignatureError).code).toBe('MALFORMED_PAYLOAD');
    }
  });

  it('fails closed with MISSING_SIGNATURE when signature is absent, null, empty, or whitespace-only', async () => {
    const missingSigInputs: unknown[] = [
      '',
      '/callback',
      '/callback#frag?signature=abc',
      'https://merchant.example.com/callback?paymentStatus=SUCCESS&amount=10',
      'paymentStatus=SUCCESS&signature=',
      'paymentStatus=SUCCESS&signature=%20%20%20',
      new URLSearchParams({ paymentStatus: 'SUCCESS' }),
      { paymentStatus: 'SUCCESS' },
      { paymentStatus: 'SUCCESS', signature: null },
      { paymentStatus: 'SUCCESS', signature: undefined },
      { paymentStatus: 'SUCCESS', signature: '' },
      { paymentStatus: 'SUCCESS', signature: '   ' },
      { paymentStatus: 'SUCCESS', signature: [] },
    ];

    for (const input of missingSigInputs) {
      // biome-ignore lint/suspicious/noExplicitAny: intentional missing signature test
      expect(await verifyRedirectSignature(input as any, TEST_PAYMENT_API_KEY)).toBe(false);

      let caught: unknown;
      try {
        // biome-ignore lint/suspicious/noExplicitAny: intentional missing signature test
        await parseRedirectParams(input as any, TEST_PAYMENT_API_KEY);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierSignatureError);
      expect((caught as KashierSignatureError).code).toBe('MISSING_SIGNATURE');
    }
  });

  it('fails closed with INVALID_HEX on non-64-char or non-hex signatures', async () => {
    const { signature } = signCanonicalNodeCrypto({ paymentStatus: 'SUCCESS', amount: '10' });

    const invalidHexSignatures = [
      signature.slice(0, 63),
      `${signature}0`,
      'z'.repeat(64),
      ` ${signature} `,
      'not-a-hex-digest',
    ];

    for (const badSig of invalidHexSignatures) {
      const input = { paymentStatus: 'SUCCESS', amount: '10', signature: badSig };
      expect(await verifyRedirectSignature(input, TEST_PAYMENT_API_KEY)).toBe(false);

      let caught: unknown;
      try {
        await parseRedirectParams(input, TEST_PAYMENT_API_KEY);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierSignatureError);
      expect((caught as KashierSignatureError).code).toBe('INVALID_HEX');
    }
  });

  it('fails closed with SIGNATURE_MISMATCH on tampered fields, 1-nibble flip, or wrong key without leaking paymentApiKey', async () => {
    const secretKey = 'pay_api_super_secret_never_leak_xyz789';
    const { signature } = signCanonicalNodeCrypto(
      {
        paymentStatus: 'SUCCESS',
        merchantOrderId: 'ORD-55',
        amount: '100',
        currency: 'EGP',
      },
      secretKey,
    );

    const lastChar = signature.at(-1) === '0' ? '1' : '0';
    const flippedSig = `${signature.slice(0, 63)}${lastChar}`;

    const mismatchCases = [
      // 1-nibble flip (lowercase)
      {
        input: {
          paymentStatus: 'SUCCESS',
          merchantOrderId: 'ORD-55',
          amount: '100',
          currency: 'EGP',
          signature: flippedSig,
        },
        key: secretKey,
      },
      // 1-nibble flip (uppercase)
      {
        input: {
          paymentStatus: 'SUCCESS',
          merchantOrderId: 'ORD-55',
          amount: '100',
          currency: 'EGP',
          signature: flippedSig.toUpperCase(),
        },
        key: secretKey,
      },
      // Tampered amount
      {
        input: {
          paymentStatus: 'SUCCESS',
          merchantOrderId: 'ORD-55',
          amount: '1000',
          currency: 'EGP',
          signature,
        },
        key: secretKey,
      },
      // Wrong paymentApiKey
      {
        input: {
          paymentStatus: 'SUCCESS',
          merchantOrderId: 'ORD-55',
          amount: '100',
          currency: 'EGP',
          signature,
        },
        key: 'wrong_secret_never_leak_abc123',
      },
    ];

    for (const { input, key } of mismatchCases) {
      expect(await verifyRedirectSignature(input, key)).toBe(false);

      let caught: unknown;
      try {
        await parseRedirectParams(input, key);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierSignatureError);
      const sigErr = caught as KashierSignatureError;
      expect(sigErr.code).toBe('SIGNATURE_MISMATCH');
      expect(sigErr.message).not.toContain(key);
      expect(sigErr.message).not.toContain(secretKey);
      expect(sigErr.cause).toBeUndefined();
      expect(JSON.stringify(sigErr.toJSON())).not.toContain(key);
      expect(JSON.stringify(sigErr.toJSON())).not.toContain(secretKey);
    }
  });
});
