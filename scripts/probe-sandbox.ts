import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateConfig } from '../src/core/auth';
import {
  KashierApiError,
  KashierConfigError,
  KashierError,
  KSK_KEY_PATTERN,
  normalizeRedactionKey,
  REDACTED_CANONICAL_KEYS,
  redactHeaders,
  redactObject,
  scrubString,
} from '../src/core/errors';
import { HttpClient } from '../src/core/http';
import type { AuthMode, HostRole, HttpMethod, RequestSpec } from '../src/core/types';

export const REDACTED_VALUE = '[REDACTED]';
export const REDACTED_MERCHANT_ID = 'MID-TEST-REDACTED';

export const PROBE_QUESTION_IDS = ['OQ-1', 'OQ-2', 'OQ-3', 'OQ-4', 'OQ-5'] as const;

export type ProbeQuestionId = (typeof PROBE_QUESTION_IDS)[number];
export type ProbeClassification = 'verified' | 'account_gated' | 'unsupported';

export const PROBE_FIXTURE_FILES: Readonly<Record<ProbeQuestionId, string>> = Object.freeze({
  'OQ-1': 'oq-1-connected-account.json',
  'OQ-2': 'oq-2-cards-auth.json',
  'OQ-3': 'oq-3-session-fields.json',
  'OQ-4': 'oq-4-pay-with-token.json',
  'OQ-5': 'oq-5-order-mutations.json',
});

export interface ProbeEnv {
  readonly merchantId: string;
  readonly secretKey: string;
  readonly paymentApiKey: string;
  readonly transferApiKey?: string | undefined;
}

export interface SanitizeContext {
  readonly merchantId: string;
  readonly secrets: readonly string[];
}

export interface ProbeCaseObservation {
  readonly id: string;
  readonly description: string;
  readonly method: HttpMethod;
  readonly host: HostRole;
  readonly path: string;
  readonly auth: AuthMode;
  readonly requestQuery?: Record<string, string | number | boolean | undefined> | undefined;
  readonly requestBody?: unknown;
  readonly httpStatus: number | null;
  readonly outcome: 'ok' | 'api_error' | 'transport_error';
  readonly errorClass?: string | undefined;
  readonly errorMessage?: string | undefined;
  readonly responseHeaders: Record<string, string>;
  readonly responseBody: unknown;
}

export interface ProbeFixtureDocument {
  readonly id: ProbeQuestionId;
  readonly title: string;
  readonly question: string;
  readonly mode: 'test';
  readonly generatedAt: string;
  readonly hosts: readonly HostRole[];
  readonly status: ProbeClassification;
  readonly observedShape: string;
  readonly resolutionStrategy?: string | undefined;
  readonly cases: readonly ProbeCaseObservation[];
}

export interface ProbeSummaryEntry {
  readonly status: ProbeClassification;
  readonly hosts: readonly HostRole[];
  readonly observedShape: string;
  readonly fixtureFile: string;
  readonly resolutionStrategy?: string | undefined;
}

export interface ProbeSummaryDocument {
  readonly schemaVersion: '1.0.0';
  readonly mode: 'test';
  readonly generatedAt: string;
  readonly probes: Record<ProbeQuestionId, ProbeSummaryEntry>;
}

export interface RunSandboxProbesOptions {
  readonly env: ProbeEnv;
  readonly fetch?: typeof globalThis.fetch | undefined;
  readonly outputDir?: string | undefined;
  readonly writeFiles?: boolean | undefined;
  readonly now?: (() => Date) | undefined;
}

export interface RunSandboxProbesResult {
  readonly fixtures: Readonly<Record<ProbeQuestionId, ProbeFixtureDocument>>;
  readonly summary: ProbeSummaryDocument;
  readonly writtenFiles: readonly string[];
}

export const PROBE_REDACTED_KEYS: ReadonlySet<string> = new Set<string>([
  ...REDACTED_CANONICAL_KEYS,
  'hash',
  'signature',
  'storename',
  'store',
]);

const MERCHANT_ID_PATTERN = /\bMID-(?!TEST-REDACTED\b)[A-Za-z0-9_-]+\b/gi;

function isSensitiveKey(key: string): boolean {
  return PROBE_REDACTED_KEYS.has(normalizeRedactionKey(key));
}

function scrubProbeString(value: string, context: SanitizeContext): string {
  let result = scrubString(value, context.secrets);
  if (context.merchantId.length > 0 && context.merchantId !== REDACTED_MERCHANT_ID) {
    if (result.includes(context.merchantId)) {
      result = result.split(context.merchantId).join(REDACTED_MERCHANT_ID);
    }
  }
  result = result.replace(MERCHANT_ID_PATTERN, REDACTED_MERCHANT_ID);
  result = result.replace(KSK_KEY_PATTERN, REDACTED_VALUE);
  return result;
}

function sanitizeRecursive(
  value: unknown,
  context: SanitizeContext,
  ancestors: WeakSet<object>,
): unknown {
  if (typeof value === 'string') {
    return scrubProbeString(value, context);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Headers) {
    const redacted = redactHeaders(value, context.secrets);
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(redacted)) {
      out[k] = isSensitiveKey(k) ? REDACTED_VALUE : scrubProbeString(v, context);
    }
    return out;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (ancestors.has(value)) {
    return '[Circular]';
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeRecursive(item, context, ancestors));
    }
    const out: Record<string, unknown> = {};
    for (const [key, entryValue] of Object.entries(value)) {
      if (isSensitiveKey(key)) {
        out[key] = REDACTED_VALUE;
      } else {
        out[key] = sanitizeRecursive(entryValue, context, ancestors);
      }
    }
    return out;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Sanitizes any probe payload, header map, or fixture document before writing to disk.
 * Applies `redactObject`/`redactHeaders`, literal secret scrubbing, `ksk_*` pattern scrubbing,
 * and Merchant ID masking (`MID-TEST-REDACTED`).
 */
export function sanitizeProbeData<T>(value: T, context: SanitizeContext): T {
  const baseRedacted =
    value instanceof Headers
      ? redactHeaders(value, context.secrets)
      : redactObject(value, context.secrets);
  return sanitizeRecursive(baseRedacted, context, new WeakSet<object>()) as T;
}

/**
 * Parses a local `.env` file without overriding existing shell environment variables.
 */
export function loadDotEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) {
    return {};
  }
  const content = readFileSync(filePath, 'utf8');
  const parsed: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key.length > 0) {
      parsed[key] = val;
    }
  }
  return parsed;
}

/**
 * Loads and validates `KASHIER_TEST_*` environment variables for forced test-mode probing.
 * Fails fast on missing/blank required vars or `ksk_live_*` secret keys without echoing secrets.
 */
export function loadProbeEnv(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): ProbeEnv {
  const missing: string[] = [];

  const rawMerchantId = env.KASHIER_TEST_MERCHANT_ID?.trim() ?? '';
  const rawSecretKey = env.KASHIER_TEST_SECRET_KEY?.trim() ?? '';
  const rawPaymentApiKey = env.KASHIER_TEST_PAYMENT_API_KEY?.trim() ?? '';
  const rawTransferApiKey = env.KASHIER_TEST_TRANSFER_API_KEY?.trim() ?? '';

  if (rawMerchantId.length === 0) {
    missing.push('KASHIER_TEST_MERCHANT_ID');
  }
  if (rawSecretKey.length === 0) {
    missing.push('KASHIER_TEST_SECRET_KEY');
  }
  if (rawPaymentApiKey.length === 0) {
    missing.push('KASHIER_TEST_PAYMENT_API_KEY');
  }

  if (missing.length > 0) {
    throw new KashierConfigError(
      `Missing required sandbox probe environment variable(s): ${missing.join(', ')}. Copy .env.example to .env and populate Kashier test credentials.`,
    );
  }

  if (rawSecretKey.startsWith('ksk_live_')) {
    throw new KashierConfigError(
      "Refusing to run sandbox probe with a live secret key ('ksk_live_*'). Only Kashier test-mode credentials are permitted.",
    );
  }

  const transferApiKey = rawTransferApiKey.length > 0 ? rawTransferApiKey : undefined;

  // Validate through the SDK's canonical config validator with forced mode: 'test'.
  const { credentials } = validateConfig({
    merchantId: rawMerchantId,
    secretKey: rawSecretKey,
    paymentApiKey: rawPaymentApiKey,
    transferApiKey,
    mode: 'test',
    maxRetries: 0,
  });

  return {
    merchantId: credentials.merchantId,
    secretKey: credentials.secretKey,
    paymentApiKey: credentials.paymentApiKey,
    transferApiKey: credentials.transferApiKey,
  };
}

function looksLikeRouteNotFound(obs: ProbeCaseObservation): boolean {
  if (obs.httpStatus === 405 || obs.httpStatus === 501) {
    return true;
  }
  if (obs.httpStatus !== 404) {
    return false;
  }
  const text =
    `${obs.errorMessage ?? ''} ${typeof obs.responseBody === 'string' ? obs.responseBody : JSON.stringify(obs.responseBody ?? '')}`.toLowerCase();
  return (
    text.includes('cannot put') ||
    text.includes('cannot post') ||
    text.includes('cannot get') ||
    text.includes('cannot delete') ||
    text.includes('route not found') ||
    text.includes('endpoint not found')
  );
}

const OQ4_TOKEN_GATED_RESOLUTION_STRATEGY =
  'Requires a vaulted sandbox card token from a completed 3DS checkout; confirm CONTAUTH vs RECURRING and planId vs plandId with Kashier support or use safe union typing in E05 per OKR-3.';

const DEFAULT_ACCOUNT_GATED_RESOLUTION_STRATEGY =
  'Sandbox account returned 401/403 across all probe variants; confirm route permissions with Kashier support or document safe union typing in the consuming epic per OKR-3.';

const DEFAULT_UNSUPPORTED_RESOLUTION_STRATEGY =
  'Sandbox endpoints returned 405/501/5xx/route-not-found/transport failure; verify route availability with Kashier support before freezing downstream wire types.';

function looksLikeSyntheticTokenGated(
  obs: ProbeCaseObservation,
  questionId?: ProbeQuestionId,
): boolean {
  if (questionId !== 'OQ-4' || obs.httpStatus !== 404) {
    return false;
  }
  const text =
    `${obs.errorMessage ?? ''} ${typeof obs.responseBody === 'string' ? obs.responseBody : JSON.stringify(obs.responseBody ?? '')}`.toLowerCase();
  return (
    text.includes('unsupported card brand') ||
    text.includes('card token not found') ||
    text.includes('token not found')
  );
}

/**
 * Classifies a probe question's observations into `verified`, `account_gated`, or `unsupported`
 * and synthesizes a concise human-readable `observedShape` summary.
 */
export function classifyProbeResult(
  observations: readonly ProbeCaseObservation[],
  questionId?: ProbeQuestionId,
): {
  status: ProbeClassification;
  observedShape: string;
  resolutionStrategy?: string | undefined;
} {
  const summaries = observations.map((obs) => {
    const statusLabel = obs.httpStatus !== null ? `HTTP ${obs.httpStatus}` : obs.outcome;
    const detail = obs.errorMessage ? ` (${obs.errorMessage.slice(0, 80)})` : '';
    return `${obs.id}: ${statusLabel}${detail}`;
  });
  const observedShape = summaries.join('; ');

  if (observations.length === 0) {
    return {
      status: 'unsupported',
      observedShape: 'No probe observations recorded.',
      resolutionStrategy: DEFAULT_UNSUPPORTED_RESOLUTION_STRATEGY,
    };
  }

  const allAuthGated = observations.every(
    (obs) => obs.httpStatus === 401 || obs.httpStatus === 403,
  );
  if (allAuthGated) {
    return {
      status: 'account_gated',
      observedShape,
      resolutionStrategy: DEFAULT_ACCOUNT_GATED_RESOLUTION_STRATEGY,
    };
  }

  const allUnsupportedOrTransport = observations.every(
    (obs) =>
      obs.outcome === 'transport_error' ||
      (obs.httpStatus !== null && obs.httpStatus >= 500) ||
      looksLikeRouteNotFound(obs),
  );
  if (allUnsupportedOrTransport) {
    return {
      status: 'unsupported',
      observedShape,
      resolutionStrategy: DEFAULT_UNSUPPORTED_RESOLUTION_STRATEGY,
    };
  }

  const allSyntheticTokenGated = observations.every((obs) =>
    looksLikeSyntheticTokenGated(obs, questionId),
  );
  if (allSyntheticTokenGated) {
    return {
      status: 'account_gated',
      observedShape,
      resolutionStrategy: OQ4_TOKEN_GATED_RESOLUTION_STRATEGY,
    };
  }

  const allFailedWithoutSchemaSignal = observations.every(
    (obs) =>
      obs.outcome === 'transport_error' ||
      obs.httpStatus === 401 ||
      obs.httpStatus === 403 ||
      (obs.httpStatus !== null && obs.httpStatus >= 500) ||
      looksLikeRouteNotFound(obs),
  );
  if (allFailedWithoutSchemaSignal) {
    return {
      status: 'unsupported',
      observedShape,
      resolutionStrategy: DEFAULT_UNSUPPORTED_RESOLUTION_STRATEGY,
    };
  }

  return { status: 'verified', observedShape };
}

interface ProbeCaseSpec {
  readonly id: string;
  readonly description: string;
  readonly spec: RequestSpec;
}

interface ProbeRunner {
  execute(probeCase: ProbeCaseSpec): Promise<ProbeCaseObservation>;
}

function createProbeRunner(
  env: ProbeEnv,
  sanitizeContext: SanitizeContext,
  fetchImpl: typeof globalThis.fetch,
): ProbeRunner {
  let lastStatus: number | null = null;
  let lastHeaders: Record<string, string> = {};

  const capturingFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    lastStatus = null;
    lastHeaders = {};
    const response = await fetchImpl(input, init);
    lastStatus = response.status;
    lastHeaders = sanitizeProbeData(response.headers, sanitizeContext) as unknown as Record<
      string,
      string
    >;
    return response;
  }) as typeof globalThis.fetch;

  // Force mode: 'test' unconditionally — live mode is forbidden in this script.
  const { credentials, clientConfig } = validateConfig({
    merchantId: env.merchantId,
    secretKey: env.secretKey,
    paymentApiKey: env.paymentApiKey,
    transferApiKey: env.transferApiKey,
    mode: 'test',
    timeoutMs: 15_000,
    maxRetries: 0,
    fetch: capturingFetch,
  });

  const http = new HttpClient(credentials, clientConfig);

  return {
    async execute(probeCase: ProbeCaseSpec): Promise<ProbeCaseObservation> {
      lastStatus = null;
      lastHeaders = {};
      const sanitizedQuery =
        probeCase.spec.query !== undefined
          ? sanitizeProbeData(probeCase.spec.query, sanitizeContext)
          : undefined;
      const sanitizedBody =
        probeCase.spec.body !== undefined
          ? sanitizeProbeData(probeCase.spec.body, sanitizeContext)
          : undefined;

      try {
        const responseBody = await http.request<unknown>({
          ...probeCase.spec,
          options: {
            ...probeCase.spec.options,
            maxRetries: 0,
          },
        });

        return sanitizeProbeData(
          {
            id: probeCase.id,
            description: probeCase.description,
            method: probeCase.spec.method,
            host: probeCase.spec.host,
            path: probeCase.spec.path,
            auth: probeCase.spec.auth,
            ...(sanitizedQuery !== undefined ? { requestQuery: sanitizedQuery } : {}),
            ...(sanitizedBody !== undefined ? { requestBody: sanitizedBody } : {}),
            httpStatus: lastStatus ?? 200,
            outcome: 'ok' as const,
            responseHeaders: lastHeaders,
            responseBody,
          },
          sanitizeContext,
        );
      } catch (err) {
        if (err instanceof KashierApiError) {
          return sanitizeProbeData(
            {
              id: probeCase.id,
              description: probeCase.description,
              method: probeCase.spec.method,
              host: probeCase.spec.host,
              path: probeCase.spec.path,
              auth: probeCase.spec.auth,
              ...(sanitizedQuery !== undefined ? { requestQuery: sanitizedQuery } : {}),
              ...(sanitizedBody !== undefined ? { requestBody: sanitizedBody } : {}),
              httpStatus: err.httpStatus,
              outcome: 'api_error' as const,
              errorClass: err.name,
              errorMessage: err.message,
              responseHeaders: lastHeaders,
              responseBody: err.rawBody,
            },
            sanitizeContext,
          );
        }

        const errorClass = err instanceof KashierError ? err.name : 'Error';
        const errorMessage = err instanceof Error ? err.message : String(err);

        return sanitizeProbeData(
          {
            id: probeCase.id,
            description: probeCase.description,
            method: probeCase.spec.method,
            host: probeCase.spec.host,
            path: probeCase.spec.path,
            auth: probeCase.spec.auth,
            ...(sanitizedQuery !== undefined ? { requestQuery: sanitizedQuery } : {}),
            ...(sanitizedBody !== undefined ? { requestBody: sanitizedBody } : {}),
            httpStatus: lastStatus,
            outcome: 'transport_error' as const,
            errorClass,
            errorMessage,
            responseHeaders: lastHeaders,
            responseBody: null,
          },
          sanitizeContext,
        );
      }
    },
  };
}

/**
 * Runs all five Kashier sandbox probes (`OQ-1`–`OQ-5`) sequentially against
 * `test-api.kashier.io` and `test-fep.kashier.io`, sanitizes every response,
 * and optionally writes deterministic JSON fixtures and `probe-summary.json`.
 */
export async function runSandboxProbes(
  options: RunSandboxProbesOptions,
): Promise<RunSandboxProbesResult> {
  const { env } = options;
  const nowDate = (options.now ?? (() => new Date()))();
  const generatedAt = nowDate.toISOString();
  const expireAt = new Date(nowDate.getTime() + 30 * 60 * 1000).toISOString();
  const runStamp = nowDate.getTime();

  const secrets: string[] = [env.secretKey, env.paymentApiKey];
  if (env.transferApiKey !== undefined) {
    secrets.push(env.transferApiKey);
  }
  const sanitizeContext: SanitizeContext = {
    merchantId: env.merchantId,
    secrets,
  };

  const fetchImpl = options.fetch ?? globalThis.fetch;
  const runner = createProbeRunner(env, sanitizeContext, fetchImpl);

  const syntheticOrder = (suffix: string): string => `PROBE-SDK-${runStamp}-${suffix}`;
  const syntheticCustomer = (suffix: string): string => `probe-cust-${suffix}`;
  const nonexistentToken = 'probe-nonexistent-card-token-0000';
  const nonexistentOrderId = 'PROBE-SDK-NONEXISTENT-ORDER-0000';

  // OQ-1: connectedAccount string vs { merchantId } on POST /v3/payment/sessions
  const oq1Cases: ProbeCaseObservation[] = [];
  oq1Cases.push(
    await runner.execute({
      id: 'oq1-connected-account-string',
      description: 'POST /v3/payment/sessions with connectedAccount as string MID (openapi.yaml)',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ1A'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback',
          type: 'one-time',
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq1a'),
          },
          connectedAccount: env.merchantId,
        },
      },
    }),
  );
  oq1Cases.push(
    await runner.execute({
      id: 'oq1-connected-account-object',
      description:
        'POST /v3/payment/sessions with connectedAccount as { merchantId } object (connected-accounts.md)',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ1B'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback',
          type: 'one-time',
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq1b'),
          },
          connectedAccount: { merchantId: env.merchantId },
        },
      },
    }),
  );

  // OQ-2: /v3/cards/* auth headers (Kashier-Hash only vs Authorization + Kashier-Hash) + DELETE merchantId
  const oq2Cases: ProbeCaseObservation[] = [];
  oq2Cases.push(
    await runner.execute({
      id: 'oq2-cards-customer-hash-only',
      description: 'GET /v3/cards/customer with Kashier-Hash only (openapi.yaml)',
      spec: {
        method: 'GET',
        host: 'fep',
        path: '/v3/cards/customer',
        auth: 'kashierHash',
        hash: { kind: 'tokenization', customerReference: syntheticCustomer('oq2') },
        query: {
          merchantId: env.merchantId,
          customerReference: syntheticCustomer('oq2'),
        },
      },
    }),
  );
  oq2Cases.push(
    await runner.execute({
      id: 'oq2-cards-customer-secret-and-hash',
      description: 'GET /v3/cards/customer with Authorization + Kashier-Hash (docs)',
      spec: {
        method: 'GET',
        host: 'fep',
        path: '/v3/cards/customer',
        auth: 'secretAndHash',
        hash: { kind: 'tokenization', customerReference: syntheticCustomer('oq2') },
        query: {
          merchantId: env.merchantId,
          customerReference: syntheticCustomer('oq2'),
        },
      },
    }),
  );
  oq2Cases.push(
    await runner.execute({
      id: 'oq2-cards-delete-hash-no-merchant-id',
      description: 'DELETE /v3/cards/tokens/{token} with Kashier-Hash only and no merchantId query',
      spec: {
        method: 'DELETE',
        host: 'fep',
        path: `/v3/cards/tokens/${nonexistentToken}`,
        auth: 'kashierHash',
        hash: { kind: 'tokenization', customerReference: syntheticCustomer('oq2') },
        query: {
          customerReference: syntheticCustomer('oq2'),
        },
      },
    }),
  );
  oq2Cases.push(
    await runner.execute({
      id: 'oq2-cards-delete-hash-only-with-merchant-id',
      description: 'DELETE /v3/cards/tokens/{token} with Kashier-Hash only and merchantId query',
      spec: {
        method: 'DELETE',
        host: 'fep',
        path: `/v3/cards/tokens/${nonexistentToken}`,
        auth: 'kashierHash',
        hash: { kind: 'tokenization', customerReference: syntheticCustomer('oq2') },
        query: {
          merchantId: env.merchantId,
          customerReference: syntheticCustomer('oq2'),
        },
      },
    }),
  );
  oq2Cases.push(
    await runner.execute({
      id: 'oq2-cards-delete-secret-and-hash-with-merchant-id',
      description:
        'DELETE /v3/cards/tokens/{token} with Authorization + Kashier-Hash and merchantId query',
      spec: {
        method: 'DELETE',
        host: 'fep',
        path: `/v3/cards/tokens/${nonexistentToken}`,
        auth: 'secretAndHash',
        hash: { kind: 'tokenization', customerReference: syntheticCustomer('oq2') },
        query: {
          merchantId: env.merchantId,
          customerReference: syntheticCustomer('oq2'),
        },
      },
    }),
  );

  // OQ-3: Payment Session customer, type, merchantRedirect, order vs merchantOrderId + agreement
  const oq3Cases: ProbeCaseObservation[] = [];
  oq3Cases.push(
    await runner.execute({
      id: 'oq3-session-no-customer-one-time-raw-redirect',
      description:
        'POST /v3/payment/sessions omitting customer, type="one-time", raw merchantRedirect',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ3A'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback?src=probe',
          type: 'one-time',
        },
      },
    }),
  );
  oq3Cases.push(
    await runner.execute({
      id: 'oq3-session-external-raw-redirect',
      description:
        'POST /v3/payment/sessions with type="external", raw valid merchantRedirect, and customer',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ3B1'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback?src=probe',
          type: 'external',
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq3b1'),
          },
        },
      },
    }),
  );
  oq3Cases.push(
    await runner.execute({
      id: 'oq3-session-one-time-encoded-redirect',
      description:
        'POST /v3/payment/sessions with type="one-time", URL-encoded merchantRedirect, and customer',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ3B2'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: encodeURIComponent('https://example.com/kashier/callback?src=probe'),
          type: 'one-time',
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq3b2'),
          },
        },
      },
    }),
  );
  oq3Cases.push(
    await runner.execute({
      id: 'oq3-session-recurring-with-order',
      description:
        'POST /v3/payment/sessions recurring with order, saveCard="forced", interactionSource="RECURRING", agreement',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          order: syntheticOrder('OQ3C'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback',
          type: 'one-time',
          saveCard: 'forced',
          interactionSource: 'RECURRING',
          agreement: {
            type: 'RECURRING',
          },
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq3c'),
          },
        },
      },
    }),
  );
  oq3Cases.push(
    await runner.execute({
      id: 'oq3-session-recurring-with-merchant-order-id',
      description:
        'POST /v3/payment/sessions recurring using merchantOrderId instead of order + agreement',
      spec: {
        method: 'POST',
        host: 'api',
        path: '/v3/payment/sessions',
        auth: 'secretAndApiKey',
        body: {
          amount: '10',
          currency: 'EGP',
          merchantOrderId: syntheticOrder('OQ3D'),
          merchantId: env.merchantId,
          expireAt,
          merchantRedirect: 'https://example.com/kashier/callback',
          type: 'one-time',
          saveCard: 'forced',
          agreement: {
            type: 'RECURRING',
          },
          customer: {
            email: 'probe@example.com',
            reference: syntheticCustomer('oq3d'),
          },
        },
      },
    }),
  );

  // OQ-4: Pay-with-Token CONTAUTH vs RECURRING & planId vs plandId
  const oq4Cases: ProbeCaseObservation[] = [];
  const oq4OrderA = syntheticOrder('OQ4A');
  oq4Cases.push(
    await runner.execute({
      id: 'oq4-pay-with-token-contauth',
      description: 'POST /v3/orders with interactionSource="CONTAUTH" (recurring.md)',
      spec: {
        method: 'POST',
        host: 'fep',
        path: '/v3/orders',
        auth: 'secretAndHash',
        hash: {
          kind: 'order',
          orderReference: oq4OrderA,
          amount: '10',
          currency: 'EGP',
          customerReference: syntheticCustomer('oq4'),
        },
        body: {
          apiOperation: 'PAY',
          order: {
            amount: '10',
            currency: 'EGP',
            reference: oq4OrderA,
          },
          merchantId: env.merchantId,
          interactionSource: 'CONTAUTH',
          customer: {
            reference: syntheticCustomer('oq4'),
          },
          paymentMethod: {
            type: 'CARD',
            card: {
              token: nonexistentToken,
              agreement: {
                id: 'probe-agreement-0000',
              },
            },
          },
        },
      },
    }),
  );
  const oq4OrderB = syntheticOrder('OQ4B');
  oq4Cases.push(
    await runner.execute({
      id: 'oq4-pay-with-token-recurring',
      description: 'POST /v3/orders with interactionSource="RECURRING" (pay-with-token.md)',
      spec: {
        method: 'POST',
        host: 'fep',
        path: '/v3/orders',
        auth: 'secretAndHash',
        hash: {
          kind: 'order',
          orderReference: oq4OrderB,
          amount: '10',
          currency: 'EGP',
          customerReference: syntheticCustomer('oq4'),
        },
        body: {
          apiOperation: 'PAY',
          order: {
            amount: '10',
            currency: 'EGP',
            reference: oq4OrderB,
          },
          merchantId: env.merchantId,
          interactionSource: 'RECURRING',
          customer: {
            reference: syntheticCustomer('oq4'),
          },
          paymentMethod: {
            type: 'CARD',
            card: {
              token: nonexistentToken,
              agreement: {
                id: 'probe-agreement-0000',
              },
            },
          },
        },
      },
    }),
  );
  const oq4OrderC = syntheticOrder('OQ4C');
  oq4Cases.push(
    await runner.execute({
      id: 'oq4-pay-with-token-plan-id',
      description: 'POST /v3/orders with installments.planId (docs spelling)',
      spec: {
        method: 'POST',
        host: 'fep',
        path: '/v3/orders',
        auth: 'secretAndHash',
        hash: {
          kind: 'order',
          orderReference: oq4OrderC,
          amount: '10',
          currency: 'EGP',
          customerReference: syntheticCustomer('oq4'),
        },
        body: {
          apiOperation: 'PAY',
          order: {
            amount: '10',
            currency: 'EGP',
            reference: oq4OrderC,
          },
          merchantId: env.merchantId,
          interactionSource: 'ECOMMERCE',
          customer: {
            reference: syntheticCustomer('oq4'),
          },
          paymentMethod: {
            type: 'CARD',
            card: {
              token: nonexistentToken,
            },
          },
          installments: {
            planId: 'probe-plan-0000',
          },
        },
      },
    }),
  );
  const oq4OrderD = syntheticOrder('OQ4D');
  oq4Cases.push(
    await runner.execute({
      id: 'oq4-pay-with-token-pland-id',
      description: 'POST /v3/orders with installments.plandId (openapi.yaml typo)',
      spec: {
        method: 'POST',
        host: 'fep',
        path: '/v3/orders',
        auth: 'secretAndHash',
        hash: {
          kind: 'order',
          orderReference: oq4OrderD,
          amount: '10',
          currency: 'EGP',
          customerReference: syntheticCustomer('oq4'),
        },
        body: {
          apiOperation: 'PAY',
          order: {
            amount: '10',
            currency: 'EGP',
            reference: oq4OrderD,
          },
          merchantId: env.merchantId,
          interactionSource: 'ECOMMERCE',
          customer: {
            reference: syntheticCustomer('oq4'),
          },
          paymentMethod: {
            type: 'CARD',
            card: {
              token: nonexistentToken,
            },
          },
          installments: {
            plandId: 'probe-plan-0000',
          },
        },
      },
    }),
  );

  // OQ-5: Dedicated PUT api/v3/payment/* vs unified PUT fep/v3/orders/{id}, REVERSAL, autoVoid/targetTransactionId
  const oq5Cases: ProbeCaseObservation[] = [];
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-fep-refund',
      description: 'PUT fep/v3/orders/{id} REFUND with targetTransactionId',
      spec: {
        method: 'PUT',
        host: 'fep',
        path: `/v3/orders/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          apiOperation: 'REFUND',
          reason: 'sdk-sandbox-probe',
          transaction: {
            amount: 10,
            targetTransactionId: 'probe-tx-0000',
          },
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-api-refund',
      description: 'PUT api/v3/payment/refund/{id} with targetTransactionId',
      spec: {
        method: 'PUT',
        host: 'api',
        path: `/v3/payment/refund/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          reason: 'sdk-sandbox-probe',
          transaction: {
            amount: 10,
            targetTransactionId: 'probe-tx-0000',
          },
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-fep-void',
      description: 'PUT fep/v3/orders/{id} VOID',
      spec: {
        method: 'PUT',
        host: 'fep',
        path: `/v3/orders/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          apiOperation: 'VOID',
          reason: 'sdk-sandbox-probe',
          transaction: {
            amount: 10,
          },
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-api-void',
      description: 'PUT api/v3/payment/void/{id}',
      spec: {
        method: 'PUT',
        host: 'api',
        path: `/v3/payment/void/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          reason: 'sdk-sandbox-probe',
          transaction: {
            amount: 10,
          },
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-fep-capture-autovoid',
      description: 'PUT fep/v3/orders/{id} CAPTURE with autoVoid',
      spec: {
        method: 'PUT',
        host: 'fep',
        path: `/v3/orders/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          apiOperation: 'CAPTURE',
          transaction: {
            amount: 10,
          },
          autoVoid: true,
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-api-capture-autovoid',
      description: 'PUT api/v3/payment/capture/{id} with autoVoid',
      spec: {
        method: 'PUT',
        host: 'api',
        path: `/v3/payment/capture/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          transaction: {
            amount: 10,
          },
          autoVoid: true,
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-fep-reversal',
      description: 'PUT fep/v3/orders/{id} REVERSAL with transaction payload',
      spec: {
        method: 'PUT',
        host: 'fep',
        path: `/v3/orders/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          apiOperation: 'REVERSAL',
          reason: 'sdk-sandbox-probe',
          transaction: {
            amount: 10,
          },
        },
      },
    }),
  );
  oq5Cases.push(
    await runner.execute({
      id: 'oq5-api-reversal',
      description: 'PUT api/v3/payment/reversal/{id}',
      spec: {
        method: 'PUT',
        host: 'api',
        path: `/v3/payment/reversal/${nonexistentOrderId}`,
        auth: 'secretKey',
        body: {
          reason: 'sdk-sandbox-probe',
        },
      },
    }),
  );

  const buildFixture = (
    id: ProbeQuestionId,
    title: string,
    question: string,
    hosts: readonly HostRole[],
    cases: readonly ProbeCaseObservation[],
  ): ProbeFixtureDocument => {
    const classification = classifyProbeResult(cases, id);
    return sanitizeProbeData(
      {
        id,
        title,
        question,
        mode: 'test' as const,
        generatedAt,
        hosts,
        status: classification.status,
        observedShape: classification.observedShape,
        ...(classification.resolutionStrategy !== undefined
          ? { resolutionStrategy: classification.resolutionStrategy }
          : {}),
        cases,
      },
      sanitizeContext,
    );
  };

  const fixtures: Record<ProbeQuestionId, ProbeFixtureDocument> = {
    'OQ-1': buildFixture(
      'OQ-1',
      'connectedAccount wire format on Payment Sessions',
      'Whether POST /v3/payment/sessions expects connectedAccount as string MID or { merchantId } object.',
      ['api'],
      oq1Cases,
    ),
    'OQ-2': buildFixture(
      'OQ-2',
      '/v3/cards/* authentication headers and DELETE merchantId',
      'Whether GET /v3/cards/customer and DELETE /v3/cards/tokens/{token} require Authorization + Kashier-Hash or Kashier-Hash only, plus merchantId query param on DELETE.',
      ['fep'],
      oq2Cases,
    ),
    'OQ-3': buildFixture(
      'OQ-3',
      'Payment Session customer, type, merchantRedirect, order vs merchantOrderId & agreement',
      'Whether customer is optional without saveCard, accepted type values, raw vs URL-encoded merchantRedirect, and order vs merchantOrderId + agreement on recurring sessions.',
      ['api'],
      oq3Cases,
    ),
    'OQ-4': buildFixture(
      'OQ-4',
      'Pay-with-Token CONTAUTH vs RECURRING and planId vs plandId',
      'Whether POST fep/v3/orders expects interactionSource CONTAUTH vs RECURRING and installments.planId vs plandId.',
      ['fep'],
      oq4Cases,
    ),
    'OQ-5': buildFixture(
      'OQ-5',
      'Order mutation paths, REVERSAL, and autoVoid / targetTransactionId',
      'Whether PUT api/v3/payment/{refund,capture,reversal}/{orderId} matches PUT fep/v3/orders/{orderId}, REVERSAL acceptance, and autoVoid / targetTransactionId handling.',
      ['api', 'fep'],
      oq5Cases,
    ),
  };

  const probesSummary = {} as Record<ProbeQuestionId, ProbeSummaryEntry>;
  for (const id of PROBE_QUESTION_IDS) {
    const fixture = fixtures[id];
    probesSummary[id] = {
      status: fixture.status,
      hosts: fixture.hosts,
      observedShape: fixture.observedShape,
      fixtureFile: PROBE_FIXTURE_FILES[id],
      ...(fixture.resolutionStrategy !== undefined
        ? { resolutionStrategy: fixture.resolutionStrategy }
        : {}),
    };
  }

  const summary: ProbeSummaryDocument = sanitizeProbeData(
    {
      schemaVersion: '1.0.0' as const,
      mode: 'test' as const,
      generatedAt,
      probes: probesSummary,
    },
    sanitizeContext,
  );

  const writtenFiles: string[] = [];
  if (options.writeFiles !== false) {
    const outDir = options.outputDir ?? resolve(process.cwd(), 'test/contract/fixtures');
    mkdirSync(outDir, { recursive: true });

    for (const id of PROBE_QUESTION_IDS) {
      const targetPath = resolve(outDir, PROBE_FIXTURE_FILES[id]);
      writeFileSync(targetPath, `${JSON.stringify(fixtures[id], null, 2)}\n`, 'utf8');
      writtenFiles.push(targetPath);
    }

    const summaryPath = resolve(outDir, 'probe-summary.json');
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    writtenFiles.push(summaryPath);
  }

  return { fixtures, summary, writtenFiles };
}

async function main(): Promise<void> {
  const dotEnv = loadDotEnvFile(resolve(process.cwd(), '.env'));
  const mergedEnv: Record<string, string | undefined> = {
    ...dotEnv,
    ...(process.env as Record<string, string | undefined>),
  };

  const env = loadProbeEnv(mergedEnv);
  console.log('Running Kashier sandbox probes (OQ-1..OQ-5) in forced mode: test ...');

  const result = await runSandboxProbes({ env });

  for (const id of PROBE_QUESTION_IDS) {
    const entry = result.summary.probes[id];
    console.log(
      `[${id}] status=${entry.status} hosts=${entry.hosts.join(',')} -> ${entry.fixtureFile}`,
    );
  }
  console.log(
    `Wrote ${result.writtenFiles.length} sanitized fixture files to test/contract/fixtures/.`,
  );
}

const isDirectExecution =
  (typeof import.meta.main === 'boolean' && import.meta.main) ||
  (typeof process !== 'undefined' &&
    typeof process.argv[1] === 'string' &&
    import.meta.url === pathToFileURL(process.argv[1]).href);

if (isDirectExecution) {
  main().catch((err: unknown) => {
    const rawMessage = err instanceof Error ? err.message : String(err);
    const scrubbed = rawMessage.replace(KSK_KEY_PATTERN, REDACTED_VALUE);
    console.error(`Sandbox probe failed: ${scrubbed}`);
    process.exitCode = 1;
  });
}
