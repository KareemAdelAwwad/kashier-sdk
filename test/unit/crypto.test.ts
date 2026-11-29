import { describe, expect, it } from 'vitest';
import {
  create3dsResumeHash,
  createOrderHash,
  createTokenizationHash,
  hmacSha256Hex,
  KashierConfigError,
  verifyHmacSha256Hex,
} from '../../src/index';

describe('Web Crypto HMAC-SHA256 & Kashier-Hash', () => {
  it('matches the official Kashier order hash test vector exactly', async () => {
    const hash = await createOrderHash(
      {
        merchantId: 'mid-0-1',
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
      },
      '11111',
    );
    expect(hash).toBe('606a8a1307d64caf4e2e9bb724738f115a8972c27eccb2a8acd9194c357e4bec');
  });

  it('produces distinct hashes for "20" vs "20.00" and appends customerReference when provided', async () => {
    const hashInt = await createOrderHash(
      { merchantId: 'mid-0-1', orderReference: '99', amount: '20', currency: 'EGP' },
      '11111',
    );
    const hashDec = await createOrderHash(
      { merchantId: 'mid-0-1', orderReference: '99', amount: '20.00', currency: 'EGP' },
      '11111',
    );
    expect(hashInt).not.toBe(hashDec);

    const hashWithCustomer = await createOrderHash(
      {
        merchantId: 'mid-0-1',
        orderReference: '99',
        amount: '20',
        currency: 'EGP',
        customerReference: 'CUST-42',
      },
      '11111',
    );
    const expectedWithCustomer = await hmacSha256Hex(
      '11111',
      '/?payment=mid-0-1.99.20.EGP.CUST-42',
    );
    expect(hashWithCustomer).toBe(expectedWithCustomer);
    expect(hashWithCustomer).not.toBe(hashInt);
  });

  it('computes 3DS resume and tokenization hashes over their exact canonical paths', async () => {
    const resumeHash = await create3dsResumeHash(
      { merchantId: 'MID-1', kashierOrderId: 'KASH-ORD-99' },
      'pay_key_1',
    );
    expect(resumeHash).toBe(await hmacSha256Hex('pay_key_1', '/?payment=MID-1.KASH-ORD-99'));

    const tokenHash = await createTokenizationHash(
      { merchantId: 'MID-1', customerReference: 'CUST-99' },
      'pay_key_1',
    );
    expect(tokenHash).toBe(await hmacSha256Hex('pay_key_1', '/?tokenization=MID-1.CUST-99'));
  });

  it('throws KashierConfigError on non-string/blank amounts, blank fields, or empty secrets without echoing secrets', async () => {
    const secret = 'super_secret_payment_api_key';

    await expect(
      createOrderHash(
        {
          merchantId: 'MID-1',
          orderReference: 'ORD-1',
          // biome-ignore lint/suspicious/noExplicitAny: runtime guard test
          amount: 20 as any,
          currency: 'EGP',
        },
        secret,
      ),
    ).rejects.toThrow(KashierConfigError);

    await expect(
      createOrderHash(
        { merchantId: 'MID-1', orderReference: 'ORD-1', amount: '   ', currency: 'EGP' },
        secret,
      ),
    ).rejects.toThrow(KashierConfigError);

    await expect(
      createOrderHash(
        {
          merchantId: 'MID-1',
          orderReference: 'ORD-1',
          amount: '20',
          currency: 'EGP',
          customerReference: '   ',
        },
        secret,
      ),
    ).rejects.toThrow(KashierConfigError);

    await expect(
      createOrderHash(
        { merchantId: 'MID-1', orderReference: 'ORD-1', amount: '20', currency: 'EGP' },
        '   ',
      ),
    ).rejects.toThrow(KashierConfigError);

    await expect(
      create3dsResumeHash({ merchantId: '', kashierOrderId: 'ORD-1' }, secret),
    ).rejects.toThrow(KashierConfigError);

    await expect(
      createTokenizationHash({ merchantId: 'MID-1', customerReference: '   ' }, secret),
    ).rejects.toThrow(KashierConfigError);

    await expect(hmacSha256Hex('', 'payload')).rejects.toThrow(KashierConfigError);

    try {
      await createOrderHash(
        { merchantId: '', orderReference: 'ORD-1', amount: '20', currency: 'EGP' },
        secret,
      );
    } catch (err) {
      expect(err).toBeInstanceOf(KashierConfigError);
      expect((err as Error).message).not.toContain(secret);
    }
  });

  it('verifies string and Uint8Array payloads in constant time and returns false without throwing on bad inputs', async () => {
    const secret = 'webhook_secret_key';
    const message = 'hello-kashier-utf8-✓';
    const messageBytes = new TextEncoder().encode(message);

    const sigFromString = await hmacSha256Hex(secret, message);
    const sigFromBytes = await hmacSha256Hex(secret, messageBytes);
    expect(sigFromString).toBe(sigFromBytes);
    expect(sigFromString).toMatch(/^[0-9a-f]{64}$/);

    expect(await verifyHmacSha256Hex(secret, message, sigFromString)).toBe(true);
    expect(await verifyHmacSha256Hex(secret, messageBytes, sigFromString.toUpperCase())).toBe(true);

    // Flipped last hex char
    const lastChar = sigFromString.at(-1) === '0' ? '1' : '0';
    const tampered = `${sigFromString.slice(0, 63)}${lastChar}`;
    expect(await verifyHmacSha256Hex(secret, message, tampered)).toBe(false);

    // Invalid / malformed / null / undefined / empty secret never throw
    expect(await verifyHmacSha256Hex(secret, message, null)).toBe(false);
    expect(await verifyHmacSha256Hex(secret, message, undefined)).toBe(false);
    expect(await verifyHmacSha256Hex(secret, message, '')).toBe(false);
    expect(await verifyHmacSha256Hex(secret, message, sigFromString.slice(0, 63))).toBe(false);
    expect(await verifyHmacSha256Hex(secret, message, `${sigFromString}0`)).toBe(false);
    expect(await verifyHmacSha256Hex(secret, message, 'z'.repeat(64))).toBe(false);
    expect(await verifyHmacSha256Hex('', message, sigFromString)).toBe(false);
    expect(await verifyHmacSha256Hex('wrong_secret', message, sigFromString)).toBe(false);
  });
});
