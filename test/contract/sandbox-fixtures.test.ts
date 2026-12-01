import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyProbeResult,
  loadProbeEnv,
  PROBE_FIXTURE_FILES,
  PROBE_QUESTION_IDS,
  PROBE_REDACTED_KEYS,
  type ProbeCaseObservation,
  type ProbeFixtureDocument,
  type ProbeSummaryDocument,
  REDACTED_MERCHANT_ID,
  REDACTED_VALUE,
  runSandboxProbes,
  sanitizeProbeData,
} from '../../scripts/probe-sandbox';
import { KashierConfigError, normalizeRedactionKey } from '../../src/core/errors';

const FIXTURES_DIR = resolve(process.cwd(), 'test/contract/fixtures');

const VALID_STATUSES = new Set(['verified', 'account_gated', 'unsupported']);
const VALID_HOSTS = new Set(['api', 'fep']);

const UNMASKED_PAN_REGEX = /^\d{13,19}$/;

function assertNoUnredactedSensitiveKeys(value: unknown, path = '$', insideCard = false): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoUnredactedSensitiveKeys(value[i], `${path}[${i}]`, insideCard);
    }
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    const normalized = normalizeRedactionKey(key);
    const nextPath = `${path}.${key}`;
    if (PROBE_REDACTED_KEYS.has(normalized)) {
      expect(entry, `Expected sensitive key at ${nextPath} to be redacted`).toBe(REDACTED_VALUE);
    } else if (
      insideCard &&
      normalized === 'number' &&
      ((typeof entry === 'string' &&
        !entry.includes('*') &&
        UNMASKED_PAN_REGEX.test(entry.replace(/[ -]/g, ''))) ||
        (typeof entry === 'number' &&
          Number.isSafeInteger(entry) &&
          UNMASKED_PAN_REGEX.test(String(entry))))
    ) {
      expect.unreachable(`Found unmasked PAN under card.number at ${nextPath}`);
    } else {
      assertNoUnredactedSensitiveKeys(entry, nextPath, normalized === 'card');
    }
  }
}

describe('scripts/probe-sandbox offline helpers', () => {
  describe('loadProbeEnv', () => {
    it('fails fast when required KASHIER_TEST_* env vars are missing or blank', () => {
      expect(() => loadProbeEnv({})).toThrowError(KashierConfigError);
      expect(() =>
        loadProbeEnv({
          KASHIER_TEST_MERCHANT_ID: '   ',
          KASHIER_TEST_SECRET_KEY: 'ksk_test_abc',
          KASHIER_TEST_PAYMENT_API_KEY: 'pay-key',
        }),
      ).toThrowError(/KASHIER_TEST_MERCHANT_ID/);
    });

    it('rejects ksk_live_ secret keys without echoing the raw secret', () => {
      const liveSecret = 'ksk_live_super_secret_should_never_echo_999';
      let thrown: unknown;
      try {
        loadProbeEnv({
          KASHIER_TEST_MERCHANT_ID: 'MID-12345-678',
          KASHIER_TEST_SECRET_KEY: liveSecret,
          KASHIER_TEST_PAYMENT_API_KEY: 'pay-key-123',
        });
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(KashierConfigError);
      expect((thrown as Error).message).not.toContain(liveSecret);
    });

    it('trims valid test credentials and normalizes optional transferApiKey', () => {
      const loaded = loadProbeEnv({
        KASHIER_TEST_MERCHANT_ID: '  MID-12345-678  ',
        KASHIER_TEST_SECRET_KEY: '  ksk_test_valid_secret  ',
        KASHIER_TEST_PAYMENT_API_KEY: '  11111111-2222-3333-4444-555555555555  ',
        KASHIER_TEST_TRANSFER_API_KEY: '   ',
      });

      expect(loaded).toEqual({
        merchantId: 'MID-12345-678',
        secretKey: 'ksk_test_valid_secret',
        paymentApiKey: '11111111-2222-3333-4444-555555555555',
        transferApiKey: undefined,
      });
    });
  });

  describe('sanitizeProbeData', () => {
    it('scrubs secrets, auth headers, ksk_* patterns, UUID API keys, and real MIDs', () => {
      const merchantId = 'MID-98765-432';
      const secretKey = 'ksk_test_abcdef1234567890';
      const paymentApiKey = 'a1b2c3d4-e5f6-4789-abcd-0123456789ef';
      const transferApiKey = 'fedcba9876543210fedcba9876543210';

      const payload = {
        merchantId,
        anotherMid: 'MID-11111-222',
        alreadyMasked: REDACTED_MERCHANT_ID,
        Authorization: secretKey,
        'api-key': paymentApiKey,
        payment_api_key: paymentApiKey,
        transferApiKey,
        nested: {
          url: `https://payments.kashier.io/?merchantId=${merchantId}&apiKey=${paymentApiKey}&k=ksk_live_leaked999`,
          echoedSecret: `bad key ${secretKey} and ${transferApiKey}`,
          headers: new Headers({
            Authorization: secretKey,
            'api-key': paymentApiKey,
            'Kashier-Hash': 'deadbeef',
            'set-cookie': 'session=secret-cookie',
            'x-request-id': `req-${merchantId}`,
          }),
        },
      };

      const sanitized = sanitizeProbeData(payload, {
        merchantId,
        secrets: [secretKey, paymentApiKey, transferApiKey],
      });

      const serialized = JSON.stringify(sanitized);
      expect(serialized).not.toContain(merchantId);
      expect(serialized).not.toContain('MID-11111-222');
      expect(serialized).not.toContain(secretKey);
      expect(serialized).not.toContain(paymentApiKey);
      expect(serialized).not.toContain(transferApiKey);
      expect(serialized).not.toMatch(/ksk_(?:test|live)_/i);
      expect(serialized).not.toMatch(/\bMID-(?!TEST-REDACTED\b)[A-Za-z0-9_-]+/i);
      expect(sanitized.merchantId).toBe(REDACTED_MERCHANT_ID);
      expect(sanitized.alreadyMasked).toBe(REDACTED_MERCHANT_ID);
      expect(sanitized.Authorization).toBe(REDACTED_VALUE);
      expect(sanitized['api-key']).toBe(REDACTED_VALUE);
      assertNoUnredactedSensitiveKeys(sanitized);
    });

    it('preserves Date instances without converting them to empty objects', () => {
      const createdAt = new Date('2026-11-29T12:34:56.789Z');
      const sanitized = sanitizeProbeData(
        { createdAt, nested: { updatedAt: createdAt } },
        { merchantId: 'MID-12345-678', secrets: [] },
      );

      expect(sanitized.createdAt).toBeInstanceOf(Date);
      expect(sanitized.createdAt.getTime()).toBe(createdAt.getTime());
      expect(sanitized.nested.updatedAt).toBeInstanceOf(Date);
      expect(sanitized.nested.updatedAt.getTime()).toBe(createdAt.getTime());
    });
  });

  describe('classifyProbeResult', () => {
    const baseObs: ProbeCaseObservation = {
      id: 'case-1',
      description: 'test',
      method: 'POST',
      host: 'api',
      path: '/v3/payment/sessions',
      auth: 'secretAndApiKey',
      httpStatus: 200,
      outcome: 'ok',
      responseHeaders: {},
      responseBody: { ok: true },
    };

    it('classifies 2xx and schema-validation 400/404 responses as verified', () => {
      expect(classifyProbeResult([baseObs]).status).toBe('verified');
      expect(
        classifyProbeResult([
          { ...baseObs, httpStatus: 400, outcome: 'api_error', errorMessage: 'Invalid field' },
        ]).status,
      ).toBe('verified');
      expect(
        classifyProbeResult([
          { ...baseObs, httpStatus: 404, outcome: 'api_error', errorMessage: 'Order not found' },
        ]).status,
      ).toBe('verified');
    });

    it('classifies all-401/403 responses as account_gated with resolutionStrategy', () => {
      const result = classifyProbeResult(
        [
          { ...baseObs, httpStatus: 401, outcome: 'api_error', errorMessage: 'Unauthorized' },
          { ...baseObs, httpStatus: 403, outcome: 'api_error', errorMessage: 'Forbidden' },
        ],
        'OQ-2',
      );
      expect(result.status).toBe('account_gated');
      expect(result.resolutionStrategy?.trim().length).toBeGreaterThan(0);
    });

    it('classifies route-not-found / 405 / 501 responses as unsupported with resolutionStrategy', () => {
      const r405 = classifyProbeResult(
        [{ ...baseObs, httpStatus: 405, outcome: 'api_error', errorMessage: 'Method Not Allowed' }],
        'OQ-5',
      );
      expect(r405.status).toBe('unsupported');
      expect(r405.resolutionStrategy?.trim().length).toBeGreaterThan(0);

      const r404 = classifyProbeResult(
        [
          {
            ...baseObs,
            httpStatus: 404,
            outcome: 'api_error',
            errorMessage: 'Cannot PUT /v3/payment/reversal/123',
          },
        ],
        'OQ-5',
      );
      expect(r404.status).toBe('unsupported');
      expect(r404.resolutionStrategy?.trim().length).toBeGreaterThan(0);

      // Non-OQ-4 probes getting token-not-found 404 must not inherit OQ-4 CONTAUTH strategy
      const nonOq4 = classifyProbeResult(
        [{ ...baseObs, httpStatus: 404, outcome: 'api_error', errorMessage: 'token not found' }],
        'OQ-2',
      );
      expect(nonOq4.resolutionStrategy ?? '').not.toContain('CONTAUTH');
    });

    it('classifies OQ-4 synthetic card-token 404 failures as account_gated with resolutionStrategy', () => {
      const result = classifyProbeResult(
        [
          {
            ...baseObs,
            id: 'oq4-pay-with-token-contauth',
            host: 'fep',
            path: '/v3/orders',
            httpStatus: 404,
            outcome: 'api_error',
            errorMessage: 'Unsupported Card Brand',
          },
          {
            ...baseObs,
            id: 'oq4-pay-with-token-recurring',
            host: 'fep',
            path: '/v3/orders',
            httpStatus: 404,
            outcome: 'api_error',
            errorMessage: 'Unsupported Card Brand',
          },
        ],
        'OQ-4',
      );

      expect(result.status).toBe('account_gated');
      expect(result.resolutionStrategy).toBeDefined();
      expect(result.resolutionStrategy?.length).toBeGreaterThan(0);
    });
  });

  describe('runSandboxProbes (mocked fetch, forced test mode)', () => {
    it('routes strictly to test hosts, captures errors without crashing, and scrubs all secrets', async () => {
      const requestedUrls: string[] = [];
      const merchantId = 'MID-55555-777';
      const secretKey = 'ksk_test_mock_secret_value_001';
      const paymentApiKey = '99999999-aaaa-4bbb-8ccc-dddddddddddd';

      const mockFetch = (async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        requestedUrls.push(url);

        if (url.includes('/v3/cards/')) {
          return new Response(
            JSON.stringify({
              error: 'Authorization error',
              message: `Denied for ${merchantId} with ${secretKey}`,
            }),
            {
              status: 401,
              headers: {
                'content-type': 'application/json',
                authorization: secretKey,
              },
            },
          );
        }

        return new Response(
          JSON.stringify({
            status: 'SUCCESS',
            merchantId,
            echoedApiKey: paymentApiKey,
            sessionUrl: `https://payments.kashier.io/?merchantId=${merchantId}`,
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'api-key': paymentApiKey,
            },
          },
        );
      }) as typeof globalThis.fetch;

      const result = await runSandboxProbes({
        env: { merchantId, secretKey, paymentApiKey },
        fetch: mockFetch,
        writeFiles: false,
        now: () => new Date('2026-11-29T12:00:00.000Z'),
      });

      expect(requestedUrls.length).toBeGreaterThan(0);
      for (const url of requestedUrls) {
        expect(
          url.startsWith('https://test-api.kashier.io/') ||
            url.startsWith('https://test-fep.kashier.io/'),
          `Expected forced test host, got ${url}`,
        ).toBe(true);
      }

      expect(result.summary.mode).toBe('test');
      expect(result.summary.probes['OQ-2'].status).toBe('account_gated');
      expect(result.summary.probes['OQ-1'].status).toBe('verified');

      const serialized = JSON.stringify({ fixtures: result.fixtures, summary: result.summary });
      expect(serialized).not.toContain(merchantId);
      expect(serialized).not.toContain(secretKey);
      expect(serialized).not.toContain(paymentApiKey);
      expect(serialized).not.toMatch(/ksk_(?:test|live)_/i);
      expect(serialized).not.toMatch(/\bMID-(?!TEST-REDACTED\b)[A-Za-z0-9_-]+/i);
      assertNoUnredactedSensitiveKeys(result.fixtures);
      assertNoUnredactedSensitiveKeys(result.summary);
    });
  });
});

describe('recorded Kashier sandbox contract fixtures (test/contract/fixtures/)', () => {
  it('contains a valid probe-summary.json covering OQ-1 through OQ-5', () => {
    const summaryPath = resolve(FIXTURES_DIR, 'probe-summary.json');
    expect(
      existsSync(summaryPath),
      `Missing ${summaryPath}. Run bun run probe:sandbox first.`,
    ).toBe(true);

    const summary = JSON.parse(readFileSync(summaryPath, 'utf8')) as ProbeSummaryDocument;
    expect(summary.mode).toBe('test');
    expect(typeof summary.generatedAt).toBe('string');
    expect(summary.generatedAt.length).toBeGreaterThan(0);
    expect(summary.probes).toBeDefined();

    for (const id of PROBE_QUESTION_IDS) {
      const entry = summary.probes[id];
      expect(entry, `Missing ${id} in probe-summary.json`).toBeDefined();
      expect(VALID_STATUSES.has(entry.status), `Invalid status for ${id}: ${entry.status}`).toBe(
        true,
      );
      expect(Array.isArray(entry.hosts) && entry.hosts.length > 0).toBe(true);
      for (const host of entry.hosts) {
        expect(VALID_HOSTS.has(host), `Invalid host for ${id}: ${host}`).toBe(true);
      }
      expect(typeof entry.observedShape).toBe('string');
      expect(entry.observedShape.trim().length).toBeGreaterThan(0);
      expect(entry.fixtureFile).toBe(PROBE_FIXTURE_FILES[id]);

      if (entry.status === 'account_gated' || entry.status === 'unsupported') {
        expect(
          typeof entry.resolutionStrategy === 'string' &&
            entry.resolutionStrategy.trim().length > 0,
          `${id} is ${entry.status} and must document resolutionStrategy in probe-summary.json`,
        ).toBe(true);
      }
    }
  });

  it('contains valid JSON fixture files matching each OQ-1..OQ-5 summary entry', () => {
    const summary = JSON.parse(
      readFileSync(resolve(FIXTURES_DIR, 'probe-summary.json'), 'utf8'),
    ) as ProbeSummaryDocument;

    for (const id of PROBE_QUESTION_IDS) {
      const entry = summary.probes[id];
      const filePath = resolve(FIXTURES_DIR, entry.fixtureFile);
      expect(existsSync(filePath), `Missing fixture file ${filePath}`).toBe(true);

      const fixture = JSON.parse(readFileSync(filePath, 'utf8')) as ProbeFixtureDocument;
      expect(fixture.id).toBe(id);
      expect(fixture.mode).toBe('test');
      expect(fixture.status).toBe(entry.status);
      expect(fixture.hosts).toEqual(entry.hosts);
      expect(fixture.observedShape).toBe(entry.observedShape);
      expect(fixture.resolutionStrategy).toBe(entry.resolutionStrategy);
      expect(Array.isArray(fixture.cases) && fixture.cases.length > 0).toBe(true);
    }

    // Verify OQ-5 explicitly covers refund, void, capture, and reversal across both fep and api
    const oq5 = JSON.parse(
      readFileSync(resolve(FIXTURES_DIR, PROBE_FIXTURE_FILES['OQ-5']), 'utf8'),
    ) as ProbeFixtureDocument;
    const oq5CaseIds = new Set(oq5.cases.map((c) => c.id));
    for (const required of [
      'oq5-fep-refund',
      'oq5-api-refund',
      'oq5-fep-void',
      'oq5-api-void',
      'oq5-fep-capture-autovoid',
      'oq5-api-capture-autovoid',
      'oq5-fep-reversal',
      'oq5-api-reversal',
    ]) {
      expect(oq5CaseIds.has(required), `Missing ${required} in OQ-5 fixture`).toBe(true);
    }
  });

  it('contains zero raw secrets, ksk_* keys, unmasked MID-* values, or unredacted auth headers', () => {
    expect(existsSync(FIXTURES_DIR), `Missing fixtures directory ${FIXTURES_DIR}`).toBe(true);
    const jsonFiles = readdirSync(FIXTURES_DIR).filter((name) => name.endsWith('.json'));
    expect(jsonFiles.length).toBeGreaterThanOrEqual(6);

    for (const fileName of jsonFiles) {
      const fullPath = resolve(FIXTURES_DIR, fileName);
      const rawText = readFileSync(fullPath, 'utf8');

      expect(rawText, `Found ksk_ key pattern in ${fileName}`).not.toMatch(/ksk_(?:test|live)_/i);
      expect(rawText, `Found UUID API key pattern in ${fileName}`).not.toMatch(
        /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
      );
      expect(rawText, `Found unmasked MID- value in ${fileName}`).not.toMatch(
        /\bMID-(?!TEST-REDACTED\b)[A-Za-z0-9_-]+/i,
      );

      const parsed: unknown = JSON.parse(rawText);
      assertNoUnredactedSensitiveKeys(parsed);
    }
  });
});
