import { describe, expect, it } from 'vitest';
import {
  getReconciliationStatus,
  isSafeToRetry,
  Kashier,
  type OrderReconciliationInput,
  RECONCILED_ORDER_STATUSES,
  RECONCILED_TRANSACTION_STATUSES,
  RECONCILIATION_STATUSES,
  type ReconciledOrder,
  type ReconciledOrderTransaction,
} from '../../src/index';

describe('Order & transaction fail-closed reconciliation helpers (AD-22)', () => {
  const client = new Kashier({
    merchantId: 'MID-RECON-TEST',
    secretKey: 'ksk_test_recon_secret',
    paymentApiKey: 'recon-pay-key',
    mode: 'test',
  });

  function evaluate(input: OrderReconciliationInput) {
    const assessment = getReconciliationStatus(input);
    const retry = isSafeToRetry(input);
    const boundAssessment = client.orders.getReconciliationStatus(input);
    const boundRetry = client.orders.isSafeToRetry(input);

    expect(retry).toBe(assessment.safeToRetry);
    expect(boundAssessment).toEqual(assessment);
    expect(boundRetry).toBe(retry);
    expect(assessment.reason.length).toBeGreaterThan(0);

    return assessment;
  }

  it('exports frozen readonly status constants matching contract.yaml', () => {
    expect(Object.isFrozen(RECONCILED_ORDER_STATUSES)).toBe(true);
    expect(RECONCILED_ORDER_STATUSES).toEqual([
      'INITIATED',
      'PENDING',
      'CAPTURED',
      'AUTHORIZED',
      'FAILED',
      'REFUNDED',
      'PARTIALLY_REFUNDED',
      'VOIDED',
      'CANCELLED',
      'REVERSED',
      'EXPIRED',
      'REJECTED',
    ]);

    expect(Object.isFrozen(RECONCILED_TRANSACTION_STATUSES)).toBe(true);
    expect(RECONCILED_TRANSACTION_STATUSES).toEqual([
      'SUCCESS',
      'FAILURE',
      'PENDING',
      'UNKNOWN',
      'INITIATED',
      'EXPIRED',
      'CANCEL',
      'REVOKED',
    ]);

    expect(Object.isFrozen(RECONCILIATION_STATUSES)).toBe(true);
    expect(RECONCILIATION_STATUSES).toEqual(['OK', 'NA', 'Failed', 'Not_Exists']);
  });

  it('Case 1: fails closed on null, non-object, missing status, or blank status without throwing', () => {
    const badInputs: unknown[] = [
      null,
      undefined,
      'FAILED',
      42,
      true,
      [],
      {},
      { status: '' },
      { status: '   ' },
      { status: 123, reconcilation: 'OK' },
    ];

    for (const bad of badInputs) {
      // biome-ignore lint/suspicious/noExplicitAny: intentional malformed runtime input test
      const res = evaluate(bad as any);
      expect(res.outcome).toBe('ambiguous');
      expect(res.safeToRetry).toBe(false);
      expect(res.isPaid).toBe(false);
      expect(res.isTerminal).toBe(false);
      expect(res.isReconciled).toBe(false);
      expect(res.status).toBeUndefined();
    }
  });

  it('Case 2: marks INITIATED, PENDING, and UNKNOWN (sandbox 05/37) as ambiguous and unsafe to retry', () => {
    for (const status of ['INITIATED', 'PENDING', 'UNKNOWN'] as const) {
      const withOk = evaluate({ status, reconcilation: 'OK', transactions: [] });
      expect(withOk).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: true,
        status,
        reconcilation: 'OK',
      });

      const withNa = evaluate({ status, reconcilation: 'NA', transactions: [] });
      expect(withNa).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: 'NA',
      });
    }
  });

  it('Case 3: marks CAPTURED or AUTHORIZED with reconciliation mismatch (Failed / Not_Exists) as ambiguous', () => {
    for (const status of ['CAPTURED', 'AUTHORIZED'] as const) {
      for (const mismatch of ['Failed', 'Not_Exists'] as const) {
        const topMismatch = evaluate({ status, reconcilation: mismatch, transactions: [] });
        expect(topMismatch).toMatchObject({
          outcome: 'ambiguous',
          safeToRetry: false,
          isPaid: false,
          isTerminal: false,
          isReconciled: false,
          status,
          reconcilation: mismatch,
        });

        const txMismatch = evaluate({
          status,
          reconcilation: 'OK',
          transactions: [{ operation: 'pay', status: 'SUCCESS', reconcilation: mismatch }],
        });
        expect(txMismatch).toMatchObject({
          outcome: 'ambiguous',
          safeToRetry: false,
          isPaid: false,
          isTerminal: false,
          isReconciled: false,
          status,
          reconcilation: mismatch,
        });
      }
    }
  });

  it('Case 4: marks CAPTURED and AUTHORIZED without mismatch as confirmed_paid and not retryable', () => {
    for (const status of ['CAPTURED', 'AUTHORIZED'] as const) {
      const reconciled = evaluate({
        status,
        reconcilation: 'OK',
        transactions: [
          { operation: '3dsecure_verify', status: 'SUCCESS', reconcilation: 'NA' },
          { operation: 'pay', status: 'SUCCESS', reconcilation: 'OK' },
        ],
      });
      expect(reconciled).toMatchObject({
        outcome: 'confirmed_paid',
        safeToRetry: false,
        isPaid: true,
        isTerminal: true,
        isReconciled: true,
        status,
        reconcilation: 'OK',
      });

      const unreconciled = evaluate({ status, reconcilation: 'NA' });
      expect(unreconciled).toMatchObject({
        outcome: 'confirmed_paid',
        safeToRetry: false,
        isPaid: true,
        isTerminal: true,
        isReconciled: false,
        status,
        reconcilation: 'NA',
      });
    }
  });

  it('Case 5 & 6: classifies transaction-level SUCCESS strictly by effective reconcilation === OK', () => {
    const txPaid: ReconciledOrderTransaction = {
      operation: 'pay',
      status: 'SUCCESS',
      reconcilation: 'OK',
      transactionId: 'TX-100',
    };
    expect(evaluate(txPaid)).toMatchObject({
      outcome: 'confirmed_paid',
      safeToRetry: false,
      isPaid: true,
      isTerminal: true,
      isReconciled: true,
      status: 'SUCCESS',
      reconcilation: 'OK',
    });

    for (const recon of ['NA', 'Failed', 'Not_Exists', undefined, 'PENDING_CHECK']) {
      const res = evaluate({ status: 'SUCCESS', reconcilation: recon });
      expect(res).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status: 'SUCCESS',
      });
    }
  });

  it('Case 7 & 8: classifies terminal other statuses with and without reconciliation mismatch', () => {
    const statuses = [
      'REFUNDED',
      'PARTIALLY_REFUNDED',
      'VOIDED',
      'CANCELLED',
      'REVERSED',
      'CANCEL',
      'REVOKED',
    ] as const;

    for (const status of statuses) {
      const clean = evaluate({ status, reconcilation: 'OK' });
      expect(clean).toMatchObject({
        outcome: 'terminal_other',
        safeToRetry: false,
        isPaid: false,
        isTerminal: true,
        isReconciled: true,
        status,
        reconcilation: 'OK',
      });

      const cleanNa = evaluate({ status, reconcilation: 'NA' });
      expect(cleanNa).toMatchObject({
        outcome: 'terminal_other',
        safeToRetry: false,
        isPaid: false,
        isTerminal: true,
        isReconciled: false,
        status,
        reconcilation: 'NA',
      });

      const mismatch = evaluate({ status, reconcilation: 'Failed' });
      expect(mismatch).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: 'Failed',
      });
    }
  });

  it('Case 9: fails closed when FAILED/FAILURE/REJECTED/EXPIRED has paid, ambiguous, or mismatched financial tx', () => {
    for (const conflictStatus of [
      'SUCCESS',
      'CAPTURED',
      'AUTHORIZED',
      'UNKNOWN',
      'PENDING',
      'INITIATED',
    ] as const) {
      const res = evaluate({
        status: 'FAILED',
        reconcilation: 'OK',
        transactions: [{ operation: 'pay', status: conflictStatus, reconcilation: 'OK' }],
      });
      expect(res).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
      });
    }

    const txMismatch = evaluate({
      status: 'FAILED',
      reconcilation: 'OK',
      transactions: [{ operation: 'pay', status: 'FAILURE', reconcilation: 'Not_Exists' }],
    });
    expect(txMismatch).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      reconcilation: 'Not_Exists',
    });

    const malformedTxs = evaluate({
      status: 'FAILED',
      reconcilation: 'OK',
      // biome-ignore lint/suspicious/noExplicitAny: intentional malformed transactions entry test
      transactions: ['not-an-object' as any],
    });
    expect(malformedTxs).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
    });

    const nonArrayTxs = evaluate({
      status: 'FAILED',
      reconcilation: 'OK',
      // biome-ignore lint/suspicious/noExplicitAny: intentional non-array transactions test
      transactions: { operation: 'pay', status: 'SUCCESS' } as any,
    });
    expect(nonArrayTxs).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
    });

    const nonArrayPaid = evaluate({
      status: 'CAPTURED',
      reconcilation: 'OK',
      // biome-ignore lint/suspicious/noExplicitAny: intentional non-array transactions on paid order
      transactions: { operation: 'pay', status: 'SUCCESS' } as any,
    });
    expect(nonArrayPaid).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
    });

    const missingChildStatus = evaluate({
      status: 'FAILED',
      reconcilation: 'OK',
      transactions: [{ operation: 'pay', reconcilation: 'OK' }],
    });
    expect(missingChildStatus).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
    });

    for (const childRecon of ['Pending', 'NA', undefined] as const) {
      const unreconciledChild = evaluate({
        status: 'FAILED',
        reconcilation: 'OK',
        transactions: [{ operation: 'pay', status: 'FAILURE', reconcilation: childRecon }],
      });
      expect(unreconciledChild).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
      });
    }

    for (const mismatchVariant of ['FAILED', 'NOT_EXISTS'] as const) {
      const paidMismatch = evaluate({
        status: 'CAPTURED',
        reconcilation: mismatchVariant,
        transactions: [],
      });
      expect(paidMismatch).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        reconcilation: mismatchVariant,
      });
    }
  });

  it('Case 10: returns confirmed_failed (safeToRetry: true) only for reconciled failures, excluding 3DS pre-steps', () => {
    for (const status of ['FAILED', 'FAILURE', 'REJECTED', 'EXPIRED'] as const) {
      const order: ReconciledOrder = {
        merchantOrderId: 'ORD-DECLINED-1',
        orderId: 'NA',
        status,
        transactions: [
          { operation: '3DSecure_Verify', status: 'SUCCESS', reconcilation: 'NA' },
          { operation: 'AUTHENTICATE_PAYER', status: 'PENDING', reconcilation: 'NA' },
          { operation: '3dsecure_process_acs_result', status: 'SUCCESS', reconcilation: 'NA' },
          {
            operation: 'pay',
            status: 'FAILURE',
            reconcilation: 'OK',
            merchantWebhookReconciliation: 'OK',
          },
        ],
      };

      expect(evaluate(order)).toMatchObject({
        outcome: 'confirmed_failed',
        safeToRetry: true,
        isPaid: false,
        isTerminal: true,
        isReconciled: true,
        status,
        reconcilation: 'OK',
      });
    }

    // Top-level reconcilation: 'OK' with no transactions (e.g. direct transaction decline)
    const txDecline: ReconciledOrderTransaction = {
      operation: 'pay',
      status: 'FAILURE',
      reconcilation: 'OK',
    };
    expect(evaluate(txDecline)).toMatchObject({
      outcome: 'confirmed_failed',
      safeToRetry: true,
      isPaid: false,
      isTerminal: true,
      isReconciled: true,
      status: 'FAILURE',
      reconcilation: 'OK',
    });
  });

  it('Case 11: fails closed when FAILED/FAILURE/REJECTED/EXPIRED has non-OK effective reconcilation', () => {
    for (const recon of ['NA', 'Failed', 'Not_Exists', undefined, 'UNKNOWN_RECON']) {
      const res = evaluate({
        status: 'FAILED',
        reconcilation: recon,
        transactions: [{ operation: '3dsecure_verify', status: 'SUCCESS', reconcilation: 'NA' }],
      });
      expect(res).toMatchObject({
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
      });
    }

    // Multiple financial txs where only one is OK and another is NA -> not reconciled
    const mixedTxs = evaluate({
      status: 'FAILED',
      transactions: [
        { operation: 'pay', status: 'FAILURE', reconcilation: 'OK' },
        { operation: 'pay', status: 'FAILURE', reconcilation: 'NA' },
      ],
    });
    expect(mixedTxs).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      reconcilation: 'NA',
    });
  });

  it('Case 12: fails closed on any unrecognized status string', () => {
    const withOk = evaluate({ status: 'CHARGEBACK_OPEN', reconcilation: 'OK' });
    expect(withOk).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: true,
      status: 'CHARGEBACK_OPEN',
      reconcilation: 'OK',
    });

    const withUndefined = evaluate({ status: 'SOME_FUTURE_STATUS' });
    expect(withUndefined).toMatchObject({
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status: 'SOME_FUTURE_STATUS',
      reconcilation: undefined,
    });
  });
});
