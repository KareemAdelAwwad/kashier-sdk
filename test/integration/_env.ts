import { resolve } from 'node:path';
import { loadDotEnvFile } from '../../scripts/probe-sandbox';

export interface SandboxEnv {
  readonly merchantId: string | undefined;
  readonly secretKey: string | undefined;
  readonly paymentApiKey: string | undefined;
  readonly transferApiKey: string | undefined;
  readonly cardToken: string | undefined;
  readonly agreementId: string | undefined;
  readonly customerReference: string | undefined;
  readonly hasSandboxCredentials: boolean;
  readonly hasVaultedTokenCredentials: boolean;
}

/**
 * Loads opt-in Kashier test-mode sandbox credentials from `process.env`
 * with fallback to a local gitignored `.env` file in `process.cwd()`.
 */
export function loadSandboxEnv(cwd: string = process.cwd()): SandboxEnv {
  const dotEnv = loadDotEnvFile(resolve(cwd, '.env'));

  const readEnv = (key: string): string | undefined => {
    const fromProcess = process.env[key]?.trim();
    if (fromProcess !== undefined && fromProcess.length > 0) {
      return fromProcess;
    }
    const fromDotEnv = dotEnv[key]?.trim();
    return fromDotEnv !== undefined && fromDotEnv.length > 0 ? fromDotEnv : undefined;
  };

  const merchantId = readEnv('KASHIER_TEST_MERCHANT_ID');
  const secretKey = readEnv('KASHIER_TEST_SECRET_KEY');
  const paymentApiKey = readEnv('KASHIER_TEST_PAYMENT_API_KEY');
  const transferApiKey = readEnv('KASHIER_TEST_TRANSFER_API_KEY');
  const cardToken = readEnv('KASHIER_TEST_CARD_TOKEN');
  const agreementId = readEnv('KASHIER_TEST_AGREEMENT_ID');
  const customerReference = readEnv('KASHIER_TEST_CUSTOMER_REFERENCE');

  const hasSandboxCredentials = Boolean(merchantId && secretKey && paymentApiKey);
  const hasVaultedTokenCredentials = Boolean(
    hasSandboxCredentials && cardToken && agreementId && customerReference,
  );

  return {
    merchantId,
    secretKey,
    paymentApiKey,
    transferApiKey,
    cardToken,
    agreementId,
    customerReference,
    hasSandboxCredentials,
    hasVaultedTokenCredentials,
  };
}
