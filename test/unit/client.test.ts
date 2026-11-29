import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import * as sdk from '../../src/index';
import {
  create3dsResumeHash,
  createOrderHash,
  createTokenizationHash,
  Kashier,
  KashierConfigError,
} from '../../src/index';

describe('Kashier client instantiation and isolation', () => {
  it('supports concurrent isolated test and live clients with trimmed credentials and optional hooks', async () => {
    const customFetch = (async () =>
      new Response('{}', { status: 200 })) as unknown as typeof globalThis.fetch;
    const onRequest = () => {};
    const onResponse = () => {};
    const onError = () => {};

    const tenantTest = new Kashier({
      merchantId: '  mid-0-1  ',
      secretKey: '  ksk_test_tenantA_secret_999  ',
      paymentApiKey: '  11111  ',
      transferApiKey: '  transfer_secret_A  ',
      mode: 'test',
      timeoutMs: 5000,
      maxRetries: 3,
      fetch: customFetch,
      onRequest,
      onResponse,
      onError,
    });

    const tenantLive = new Kashier({
      merchantId: '  MID-LIVE-2  ',
      secretKey: '  ksk_live_tenantB_secret_888  ',
      paymentApiKey: '  live_pay_key_B  ',
      mode: 'live',
      maxRetries: 0,
    });

    const legacyClient = new Kashier({
      merchantId: 'MID-LEGACY',
      secretKey: 'legacy_unprefixed_secret_key',
      paymentApiKey: 'legacy_pay_key',
      mode: 'live',
    });

    expect(tenantTest.mode).toBe('test');
    expect(tenantTest.merchantId).toBe('mid-0-1');
    expect(tenantLive.mode).toBe('live');
    expect(tenantLive.merchantId).toBe('MID-LIVE-2');
    expect(legacyClient.mode).toBe('live');
    expect(Object.isFrozen(tenantTest.crypto)).toBe(true);

    // Verify trimmed merchantId and paymentApiKey match official Kashier-Hash vector
    const hashA = await tenantTest.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
    });
    expect(hashA).toBe('606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec');

    // Concurrent client produces an independent hash using its own credentials
    const hashB = await tenantLive.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
    });
    expect(hashB).not.toBe(hashA);

    // Bound 3DS, tokenization, and customerReference hashes match standalone helpers exactly
    const hashWithCustomer = await tenantTest.crypto.createOrderHash({
      orderReference: '99',
      amount: '20',
      currency: 'EGP',
      customerReference: 'CUST-42',
    });
    expect(hashWithCustomer).toBe(
      await createOrderHash(
        {
          merchantId: 'mid-0-1',
          orderReference: '99',
          amount: '20',
          currency: 'EGP',
          customerReference: 'CUST-42',
        },
        '11111',
      ),
    );
    const resumeHash = await tenantTest.crypto.create3dsResumeHash({ kashierOrderId: 'ORD-77' });
    expect(resumeHash).toBe(
      await create3dsResumeHash({ merchantId: 'mid-0-1', kashierOrderId: 'ORD-77' }, '11111'),
    );
    const tokenHash = await tenantTest.crypto.createTokenizationHash({
      customerReference: 'CUST-1',
    });
    expect(tokenHash).toBe(
      await createTokenizationHash({ merchantId: 'mid-0-1', customerReference: 'CUST-1' }, '11111'),
    );
  });

  it('never exposes secrets via Object.keys, JSON.stringify, or util.inspect', () => {
    const secretKey = 'ksk_test_super_secret_value_12345';
    const paymentApiKey = 'pay_api_super_secret_67890';
    const transferApiKey = 'transfer_api_super_secret_abcde';

    const client = new Kashier({
      merchantId: 'MID-999',
      secretKey,
      paymentApiKey,
      transferApiKey,
      mode: 'test',
    });

    expect(Object.keys(client).sort()).toEqual(['crypto', 'merchantId', 'mode']);
    expect(Object.getOwnPropertyNames(client).sort()).toEqual(['crypto', 'merchantId', 'mode']);

    const serialized = JSON.stringify(client);
    const inspected = inspect(client, { depth: 5, showHidden: true });

    for (const secret of [secretKey, paymentApiKey, transferApiKey]) {
      expect(serialized).not.toContain(secret);
      expect(inspected).not.toContain(secret);
    }
  });

  it('fails fast with KashierConfigError on invalid credentials, mode mismatches, or bad options without echoing secrets', () => {
    const testSecret = 'ksk_test_do_not_echo_this_secret';
    const liveSecret = 'ksk_live_do_not_echo_this_secret';

    const invalidCases: Array<{ config: Record<string, unknown>; forbidden?: string }> = [
      { config: { merchantId: '', secretKey: testSecret, paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: '   ', secretKey: testSecret, paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: 'MID', secretKey: '   ', paymentApiKey: 'pk', mode: 'test' } },
      { config: { merchantId: 'MID', secretKey: testSecret, paymentApiKey: '   ', mode: 'test' } },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          transferApiKey: '   ',
          mode: 'test',
        },
      },
      {
        config: { merchantId: 'MID', secretKey: testSecret, paymentApiKey: 'pk', mode: 'staging' },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: `  ${testSecret}  `,
          paymentApiKey: 'pk',
          mode: 'live',
        },
        forbidden: testSecret,
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: `  ${liveSecret}  `,
          paymentApiKey: 'pk',
          mode: 'test',
        },
        forbidden: liveSecret,
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: 0,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: -100,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: Number.NaN,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          timeoutMs: Number.POSITIVE_INFINITY,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          maxRetries: -1,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          maxRetries: 1.5,
        },
      },
      {
        config: {
          merchantId: 'MID',
          secretKey: testSecret,
          paymentApiKey: 'pk',
          mode: 'test',
          fetch: 'not-a-fn',
        },
      },
    ];

    for (const { config, forbidden } of invalidCases) {
      let caught: unknown;
      try {
        // biome-ignore lint/suspicious/noExplicitAny: intentional runtime validation test
        new Kashier(config as any);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (forbidden && caught instanceof KashierConfigError) {
        expect(caught.message).not.toContain(forbidden);
        expect(JSON.stringify(caught.toJSON())).not.toContain(forbidden);
      }
    }
  });

  it('exports the exact contract.yaml public value surface with no default singleton', () => {
    const expectedExports = [
      'Kashier',
      'KashierApiError',
      'KashierAuthError',
      'KashierConfigError',
      'KashierConflictError',
      'KashierError',
      'KashierNetworkError',
      'KashierNotFoundError',
      'KashierRateLimitError',
      'KashierServerError',
      'KashierSignatureError',
      'KashierTimeoutError',
      'KashierValidationError',
      'create3dsResumeHash',
      'createOrderHash',
      'createTokenizationHash',
      'hmacSha256Hex',
      'isNotApplicableSentinel',
      'normalizeSentinel',
      'verifyHmacSha256Hex',
    ];
    expect(Object.keys(sdk).sort()).toEqual(expectedExports);
    expect('default' in sdk).toBe(false);
  });
});
