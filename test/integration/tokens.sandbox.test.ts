import { describe, expect, it } from 'vitest';
import { normalizeRedactionKey, REDACTED_CANONICAL_KEYS } from '../../src/core/errors';
import {
  Kashier,
  KashierApiError,
  KashierNotFoundError,
  KashierValidationError,
} from '../../src/index';
import { loadSandboxEnv } from './_env';

const {
  merchantId,
  secretKey,
  paymentApiKey,
  transferApiKey,
  cardToken,
  agreementId,
  customerReference,
  hasSandboxCredentials,
  hasVaultedTokenCredentials,
} = loadSandboxEnv();

const SYNTHETIC_NONEXISTENT_TOKEN = 'probe-nonexistent-e05-token-0000';
const TEST_VISA_PAN = '4111111111111111';
const TEST_CVV = '123';

function assertNoUnredactedSensitiveKeys(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoUnredactedSensitiveKeys(value[i], `${path}[${i}]`);
    }
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (REDACTED_CANONICAL_KEYS.has(normalizeRedactionKey(key))) {
      expect(entry, `Expected sensitive key at ${path}.${key} to be redacted`).toBe('[REDACTED]');
    } else {
      assertNoUnredactedSensitiveKeys(entry, `${path}.${key}`);
    }
  }
}

function assertNoCredentialLeak(value: unknown, secrets: readonly string[]): void {
  const jsonPayload = value instanceof KashierApiError ? value.toJSON() : undefined;
  const serialized =
    value instanceof KashierApiError
      ? `${value.message}\n${value.stack ?? ''}\n${JSON.stringify(jsonPayload)}`
      : value instanceof Error
        ? `${value.name}: ${value.message}\n${value.stack ?? ''}`
        : (JSON.stringify(value) ?? String(value));

  for (const secret of secrets) {
    expect(serialized.includes(secret), 'Secret leaked in integration error payload').toBe(false);
  }
  expect(serialized.includes(TEST_VISA_PAN), 'Raw PAN leaked in integration error payload').toBe(
    false,
  );
  expect(/ksk_(?:test|live)_/i.test(serialized), 'ksk_ key pattern leaked in error payload').toBe(
    false,
  );
  if (jsonPayload !== undefined) {
    assertNoUnredactedSensitiveKeys(jsonPayload);
  }
}

function isUndeployedTokenRoute404(err: KashierNotFoundError, method: 'GET' | 'DELETE'): boolean {
  const raw = typeof err.rawBody === 'string' ? err.rawBody : '';
  return (
    raw.includes(`Cannot ${method} /v3/merchants/`) ||
    raw.includes('The specified URL cannot be found')
  );
}

describe.skipIf(!hasSandboxCredentials)(
  'Tokens & Recurring opt-in sandbox integration suite (test-api & test-fep)',
  () => {
    const activeSecrets: string[] = [
      secretKey as string,
      paymentApiKey as string,
      ...(transferApiKey !== undefined ? [transferApiKey] : []),
    ];

    function createSandboxClient(): {
      client: Kashier;
      requestedCalls: Array<{
        method: string;
        url: string;
        hasAuthorization: boolean;
        hasKashierHash: boolean;
      }>;
      sentHashes: string[];
    } {
      const requestedCalls: Array<{
        method: string;
        url: string;
        hasAuthorization: boolean;
        hasKashierHash: boolean;
      }> = [];
      const sentHashes: string[] = [];

      const guardedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (
          !url.startsWith('https://test-api.kashier.io/') &&
          !url.startsWith('https://test-fep.kashier.io/')
        ) {
          throw new Error(`Refusing non-test Kashier request in tokens integration test: ${url}`);
        }
        const headers = new Headers(init?.headers);
        expect(headers.has('idempotency-key')).toBe(false);
        const authHeader = headers.get('authorization') ?? '';
        expect(authHeader.startsWith('Bearer ')).toBe(false);
        const kashierHash = headers.get('kashier-hash')?.trim();
        if (kashierHash !== undefined && kashierHash.length > 0) {
          sentHashes.push(kashierHash);
        }
        requestedCalls.push({
          method: init?.method ?? 'GET',
          url,
          hasAuthorization: headers.has('authorization'),
          hasKashierHash: headers.has('kashier-hash'),
        });
        return globalThis.fetch(input, init);
      }) as typeof globalThis.fetch;

      const client = new Kashier({
        merchantId: merchantId as string,
        secretKey: secretKey as string,
        paymentApiKey: paymentApiKey as string,
        transferApiKey,
        mode: 'test',
        fetch: guardedFetch,
      });

      return { client, requestedCalls, sentHashes };
    }

    it('verifies merchant GET/DELETE api/v3/payment/tokenization/tokens* live behavior or undeployed 404 normalization (OQ-E05-1)', async () => {
      const { client, requestedCalls, sentHashes } = createSandboxClient();

      try {
        const listed = await client.tokens.list({ page: 1, limit: 10, sortType: -1 });
        expect(typeof listed).toBe('object');
        expect(listed).not.toBeNull();
        if (listed.data !== undefined) {
          expect(Array.isArray(listed.data)).toBe(true);
        }
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        const notFound = err as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        expect(isUndeployedTokenRoute404(notFound, 'GET')).toBe(true);
      }

      const beforeDeleteCalls = requestedCalls.length;
      try {
        const deleted = await client.tokens.delete(SYNTHETIC_NONEXISTENT_TOKEN);
        expect(typeof deleted).toBe('object');
        expect(deleted).not.toBeNull();
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        const notFound = err as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        expect(isUndeployedTokenRoute404(notFound, 'DELETE')).toBe(true);
      }
      // Mutation must stop after exactly 1 attempt (0 retries)
      expect(requestedCalls.length - beforeDeleteCalls).toBe(1);
      expect(requestedCalls[beforeDeleteCalls]).toMatchObject({
        method: 'DELETE',
        url: `https://test-api.kashier.io/v3/payment/tokenization/tokens/${SYNTHETIC_NONEXISTENT_TOKEN}`,
        hasAuthorization: true,
        hasKashierHash: false,
      });
    }, 30_000);

    it('verifies merchant GET api/v3/payment/tokenization/tokens/export binary response or undeployed 404 normalization (OQ-E05-2)', async () => {
      const { client, requestedCalls, sentHashes } = createSandboxClient();

      try {
        const exported = await client.tokens.export();
        expect(exported.data).toBeInstanceOf(Uint8Array);
        expect(exported.data.byteLength).toBeGreaterThanOrEqual(0);
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        expect(err).toBeInstanceOf(KashierNotFoundError);
        const notFound = err as KashierNotFoundError;
        expect(notFound.httpStatus).toBe(404);
        expect(isUndeployedTokenRoute404(notFound, 'GET')).toBe(true);
      }

      expect(
        requestedCalls.some(
          (call) =>
            call.method === 'GET' &&
            call.url === 'https://test-api.kashier.io/v3/payment/tokenization/tokens/export' &&
            call.hasAuthorization,
        ),
      ).toBe(true);
    }, 30_000);

    it('verifies customer fep /v3/cards/* lifecycle (create -> get -> listByCustomer -> synthetic deleteByCustomer -> disposable cleanup) with Kashier-Hash only (OQ-E05-3)', async () => {
      const { client, requestedCalls, sentHashes } = createSandboxClient();
      const disposableCustomerRef = `sdk-e05-cust-${Date.now()}`;
      let disposableToken: string | undefined;

      try {
        const beforeCreate = requestedCalls.length;
        const created = await client.tokens.create({
          customerReference: disposableCustomerRef,
          card: {
            number: TEST_VISA_PAN,
            expiry: { month: '12', year: '29' },
            nameOnCard: 'SDK Sandbox Test',
            securityCode: TEST_CVV,
          },
        });
        expect(requestedCalls.length - beforeCreate).toBe(1);
        expect(requestedCalls[beforeCreate]).toMatchObject({
          method: 'POST',
          url: 'https://test-fep.kashier.io/v3/cards/tokens',
          hasAuthorization: false,
          hasKashierHash: true,
        });

        expect(created.status).toBe('SUCCESS');
        disposableToken = created.response?.paymentMethod?.card?.cardToken;
        expect(typeof disposableToken).toBe('string');
        expect((disposableToken ?? '').length).toBeGreaterThan(0);
        expect(created.response?.paymentMethod?.card?.number).toContain('*');
        expect(created.response?.paymentMethod?.card?.number).not.toContain(TEST_VISA_PAN);
        expect(typeof created.response?.paymentMethod?.card?.agreement?.id).toBe('string');

        // GET /v3/cards/tokens/{token} with Kashier-Hash + { merchantId, customerReference }
        const fetched = await client.tokens.get(disposableToken as string, {
          customerReference: disposableCustomerRef,
        });
        expect(fetched.status).toBe('SUCCESS');
        expect(fetched.response?.paymentMethod?.card?.cardToken).toBe(disposableToken);
        expect(fetched.response?.paymentMethod?.card?.number).toContain('*');

        // GET /v3/cards/customer (standalone-created tokens may not appear in checkout saved cards -> HTTP 400)
        try {
          const listed = await client.tokens.listByCustomer(disposableCustomerRef);
          expect(listed.status).toBe('SUCCESS');
        } catch (listErr) {
          assertNoCredentialLeak(listErr, [...activeSecrets, ...sentHashes]);
          expect(listErr).toBeInstanceOf(KashierValidationError);
          expect((listErr as KashierValidationError).httpStatus).toBe(400);
          expect((listErr as KashierValidationError).message).toMatch(/no cards with this token/i);
        }

        // DELETE /v3/cards/tokens/{synthetic} must stop after 1 attempt with Kashier-Hash only
        const beforeSyntheticDelete = requestedCalls.length;
        const syntheticDelete = await client.tokens.deleteByCustomer(
          SYNTHETIC_NONEXISTENT_TOKEN,
          disposableCustomerRef,
        );
        expect(requestedCalls.length - beforeSyntheticDelete).toBe(1);
        expect(requestedCalls[beforeSyntheticDelete]).toMatchObject({
          method: 'DELETE',
          hasAuthorization: false,
          hasKashierHash: true,
        });
        expect(syntheticDelete.status).toBe('SUCCESS');
        expect(syntheticDelete.response?.token).toBe(SYNTHETIC_NONEXISTENT_TOKEN);
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        throw err;
      } finally {
        // Strictly clean up ONLY the disposable token created in this test — NEVER touch KASHIER_TEST_CARD_TOKEN
        if (disposableToken !== undefined && disposableToken !== cardToken) {
          try {
            await client.tokens.deleteByCustomer(disposableToken, disposableCustomerRef);
          } catch (cleanupErr) {
            assertNoCredentialLeak(cleanupErr, [...activeSecrets, ...sentHashes]);
          }
        }
      }
    }, 30_000);

    it('empirically settles POST fep/v3/orders CIT (ECOMMERCE), MIT (CONTAUTH vs RECURRING), MIT (MOTO), and installments (planId vs plandId) on a disposable active token (OQ-E05-4, OQ-4)', async () => {
      const { client, requestedCalls, sentHashes } = createSandboxClient();
      const disposableCustomerRef = `sdk-e05-pay-${Date.now()}`;
      let disposableToken: string | undefined;
      let disposableAgreementId: string | undefined;

      try {
        // Synthetic nonexistent cardToken fails fast with HTTP 400 Invalid Card Details after 1 attempt
        const beforeSyntheticCharge = requestedCalls.length;
        const syntheticErr = await client.tokens
          .charge({
            interactionSource: 'CONTAUTH',
            cardToken: SYNTHETIC_NONEXISTENT_TOKEN,
            agreement: { id: 'probe-agreement-0000' },
            order: {
              reference: `SDK-E05-SYN-${Date.now()}`,
              amount: '10',
              currency: 'EGP',
            },
            customer: { reference: disposableCustomerRef },
          })
          .catch((e: unknown) => e);
        assertNoCredentialLeak(syntheticErr, [...activeSecrets, ...sentHashes]);
        expect(requestedCalls.length - beforeSyntheticCharge).toBe(1);
        expect(syntheticErr).toBeInstanceOf(KashierValidationError);
        expect((syntheticErr as KashierValidationError).httpStatus).toBe(400);
        expect((syntheticErr as KashierValidationError).message).toMatch(
          /card details is invalid/i,
        );

        // Mint a disposable active token so OQ-4 is settled live without touching KASHIER_TEST_CARD_TOKEN
        const created = await client.tokens.create({
          customerReference: disposableCustomerRef,
          card: {
            number: TEST_VISA_PAN,
            expiry: { month: '12', year: '29' },
            nameOnCard: 'SDK Sandbox Charge',
            securityCode: TEST_CVV,
          },
        });
        disposableToken = created.response?.paymentMethod?.card?.cardToken;
        disposableAgreementId = created.response?.paymentMethod?.card?.agreement?.id;
        expect(typeof disposableToken).toBe('string');
        expect(typeof disposableAgreementId).toBe('string');

        const ts = Date.now();

        // 1. CIT ECOMMERCE -> HTTP 200 AUTHENTICATION_INITIATED (3DS challenge)
        const beforeCit = requestedCalls.length;
        const citResult = await client.tokens.charge({
          interactionSource: 'ECOMMERCE',
          cardToken: disposableToken as string,
          securityCode: TEST_CVV,
          order: { reference: `SDK-E05-CIT-${ts}`, amount: '10', currency: 'EGP' },
          customer: { reference: disposableCustomerRef },
        });
        expect(requestedCalls.length - beforeCit).toBe(1);
        expect(requestedCalls[beforeCit]).toMatchObject({
          method: 'POST',
          url: 'https://test-fep.kashier.io/v3/orders',
          hasAuthorization: false,
          hasKashierHash: true,
        });
        const citOutcome = client.tokens.getChargeOutcome(citResult);
        expect(citOutcome.outcome).toBe('authentication_required');
        expect(citOutcome.requires3DS).toBe(true);
        expect(citOutcome.isMeezaNotAllowed).toBe(false);
        expect(typeof citOutcome.redirectUrl).toBe('string');
        expect((citOutcome.redirectUrl ?? '').length).toBeGreaterThan(0);

        // 2. MIT CONTAUTH (OQ-4 verified winner) -> HTTP 200 CAPTURED
        const beforeContauth = requestedCalls.length;
        const contauthResult = await client.tokens.charge({
          interactionSource: 'CONTAUTH',
          cardToken: disposableToken as string,
          agreement: { id: disposableAgreementId as string },
          order: { reference: `SDK-E05-CONTAUTH-${ts}`, amount: '10', currency: 'EGP' },
          customer: { reference: disposableCustomerRef },
        });
        expect(requestedCalls.length - beforeContauth).toBe(1);
        const contauthOutcome = client.tokens.getChargeOutcome(contauthResult);
        expect(contauthOutcome.outcome).toBe('captured');
        expect(contauthOutcome.isCaptured).toBe(true);
        expect(contauthOutcome.requires3DS).toBe(false);
        expect(contauthOutcome.isMeezaNotAllowed).toBe(false);

        // 3. MIT RECURRING (OQ-4 contrast) -> HTTP 400 MPGS INVALID_REQUEST (transaction.source must be MERCHANT)
        const beforeRecurring = requestedCalls.length;
        const recurringErr = await client.tokens
          .charge({
            interactionSource: 'RECURRING',
            cardToken: disposableToken as string,
            agreement: { id: disposableAgreementId as string },
            order: { reference: `SDK-E05-RECURRING-${ts}`, amount: '10', currency: 'EGP' },
            customer: { reference: disposableCustomerRef },
          })
          .catch((e: unknown) => e);
        assertNoCredentialLeak(recurringErr, [...activeSecrets, ...sentHashes]);
        expect(requestedCalls.length - beforeRecurring).toBe(1);
        expect(recurringErr).toBeInstanceOf(KashierValidationError);
        expect((recurringErr as KashierValidationError).httpStatus).toBe(400);
        expect((recurringErr as KashierValidationError).message).toMatch(
          /transaction\.source must be set to MERCHANT/i,
        );

        // 4. MIT MOTO -> HTTP 200 CAPTURED
        const beforeMoto = requestedCalls.length;
        const motoResult = await client.tokens.charge({
          interactionSource: 'MOTO',
          cardToken: disposableToken as string,
          order: { reference: `SDK-E05-MOTO-${ts}`, amount: '10', currency: 'EGP' },
          customer: { reference: disposableCustomerRef },
        });
        expect(requestedCalls.length - beforeMoto).toBe(1);
        const motoOutcome = client.tokens.getChargeOutcome(motoResult);
        expect(motoOutcome.outcome).toBe('captured');
        expect(motoOutcome.isCaptured).toBe(true);

        // 5. Installments planId vs plandId -> both reach plan validation (HTTP 400 Invalid plan)
        for (const [label, installments] of [
          ['PLAN', { planId: 'probe-plan-0000' }],
          ['PLAND', { plandId: 'probe-plan-0000' }],
        ] as const) {
          const beforePlan = requestedCalls.length;
          const planErr = await client.tokens
            .charge({
              interactionSource: 'ECOMMERCE',
              cardToken: disposableToken as string,
              securityCode: TEST_CVV,
              installments,
              order: { reference: `SDK-E05-${label}-${ts}`, amount: '10', currency: 'EGP' },
              customer: { reference: disposableCustomerRef },
            })
            .catch((e: unknown) => e);
          assertNoCredentialLeak(planErr, [...activeSecrets, ...sentHashes]);
          expect(requestedCalls.length - beforePlan).toBe(1);
          expect(planErr).toBeInstanceOf(KashierValidationError);
          expect((planErr as KashierValidationError).httpStatus).toBe(400);
          expect((planErr as KashierValidationError).message).toMatch(/plan/i);
        }
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        throw err;
      } finally {
        if (disposableToken !== undefined && disposableToken !== cardToken) {
          try {
            await client.tokens.deleteByCustomer(disposableToken, disposableCustomerRef);
          } catch (cleanupErr) {
            assertNoCredentialLeak(cleanupErr, [...activeSecrets, ...sentHashes]);
          }
        }
      }
    }, 45_000);

    it('verifies POST api/v3/payment/sessions accepts extended SessionAgreement schedule fields (OQ-E05-5)', async () => {
      const { client, requestedCalls, sentHashes } = createSandboxClient();
      const expireAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const agreementExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      try {
        const beforeCreate = requestedCalls.length;
        const session = await client.sessions.create({
          amount: '10.00',
          currency: 'EGP',
          order: `SDK-E05-SESS-${Date.now()}`,
          expireAt,
          merchantRedirect: 'https://example.com/kashier-sdk-e05-callback',
          customer: {
            reference: customerReference ?? `sdk-e05-rec-${Date.now()}`,
            email: 'sandbox-test@example.com',
          },
          saveCard: 'forced',
          interactionSource: 'RECURRING',
          agreement: {
            type: 'RECURRING',
            amountVariability: 'VARIABLE',
            paymentFrequency: 'MONTHLY',
            expiryDate: agreementExpiry,
            minimumDaysBetweenPayments: 30,
            maximumAmountPerPayment: 500,
            numberOfPayments: 12,
          },
        });

        expect(requestedCalls.length - beforeCreate).toBe(1);
        expect(requestedCalls[beforeCreate]).toMatchObject({
          method: 'POST',
          url: 'https://test-api.kashier.io/v3/payment/sessions',
          hasAuthorization: true,
          hasKashierHash: false,
        });
        expect(session.status).toBe('CREATED');
        expect(typeof session.sessionUrl).toBe('string');
        expect(session.paymentParams?.saveCard).toBe('forced');
        expect(session.paymentParams?.interactionSource).toBe('RECURRING');
        expect(session.paymentParams?.agreement).toMatchObject({
          type: 'RECURRING',
          amountVariability: 'VARIABLE',
          paymentFrequency: 'MONTHLY',
          expiryDate: agreementExpiry,
          minimumDaysBetweenPayments: 30,
          maximumAmountPerPayment: 500,
          numberOfPayments: 12,
        });
      } catch (err) {
        assertNoCredentialLeak(err, [...activeSecrets, ...sentHashes]);
        throw err;
      }
    }, 30_000);

    describe.skipIf(!hasVaultedTokenCredentials)(
      'Vaulted KASHIER_TEST_CARD_TOKEN read/charge-only probes (never deletes vaulted token)',
      () => {
        const vaultedSecrets: string[] = [
          ...activeSecrets,
          // Never check cardToken/agreementId here as Kashier legitimately echoes token/agreement IDs on 200;
          // credential leak checks still verify secretKey, paymentApiKey, transferApiKey, Kashier-Hash, and ksk_* patterns.
        ];

        it('exercises read-only listByCustomer/get and non-destructive CONTAUTH/RECURRING charges against vaulted KASHIER_TEST_CARD_TOKEN', async () => {
          const { client, requestedCalls, sentHashes } = createSandboxClient();
          const vaultedToken = cardToken as string;
          const vaultedAgreement = agreementId as string;
          const vaultedCustomer = customerReference as string;

          // Read-only listByCustomer
          try {
            const listed = await client.tokens.listByCustomer(vaultedCustomer);
            expect(listed.status).toBe('SUCCESS');
          } catch (err) {
            assertNoCredentialLeak(err, [...vaultedSecrets, ...sentHashes]);
            expect(err).toBeInstanceOf(KashierValidationError);
            expect((err as KashierValidationError).httpStatus).toBe(400);
          }

          // Read-only get
          try {
            const fetched = await client.tokens.get(vaultedToken, {
              customerReference: vaultedCustomer,
            });
            expect(fetched.status).toBe('SUCCESS');
          } catch (err) {
            assertNoCredentialLeak(err, [...vaultedSecrets, ...sentHashes]);
            expect(err).toBeInstanceOf(KashierValidationError);
            expect((err as KashierValidationError).httpStatus).toBe(400);
          }

          // Charge-only probes (CONTAUTH and RECURRING) with distinct order references; 1 attempt each
          const ts = Date.now();
          for (const source of ['CONTAUTH', 'RECURRING'] as const) {
            const beforeCharge = requestedCalls.length;
            try {
              const res = await client.tokens.charge({
                interactionSource: source,
                cardToken: vaultedToken,
                agreement: { id: vaultedAgreement },
                order: {
                  reference: `SDK-E05-VAULT-${source}-${ts}`,
                  amount: '10',
                  currency: 'EGP',
                },
                customer: { reference: vaultedCustomer },
              });
              const assessment = client.tokens.getChargeOutcome(res);
              expect(['captured', 'authentication_required', 'declined', 'pending']).toContain(
                assessment.outcome,
              );
            } catch (err) {
              assertNoCredentialLeak(err, [...vaultedSecrets, ...sentHashes]);
              expect(err).toBeInstanceOf(KashierValidationError);
              expect((err as KashierValidationError).httpStatus).toBe(400);
            }
            expect(requestedCalls.length - beforeCharge).toBe(1);
          }

          // Safety invariant: NEVER issued any DELETE call against KASHIER_TEST_CARD_TOKEN
          expect(
            requestedCalls.some(
              (call) => call.method === 'DELETE' && call.url.includes(vaultedToken),
            ),
          ).toBe(false);
        }, 30_000);
      },
    );
  },
);
