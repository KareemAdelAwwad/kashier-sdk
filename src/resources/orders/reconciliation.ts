import { isPlainRecord } from '../../core/errors';
import type { ReconciliationStatus } from '../../types/common';
import type { OrderReconciliationAssessment, OrderReconciliationInput } from './types';

const NON_PAYMENT_PRESTEP_OPERATIONS: ReadonlySet<string> = new Set([
  '3dsecure_verify',
  'authenticate_payer',
  '3dsecure_process_acs_result',
]);

const MISMATCH_RECONCILIATIONS: ReadonlySet<string> = new Set(['failed', 'not_exists']);

const NON_TERMINAL_STATUSES: ReadonlySet<string> = new Set(['INITIATED', 'PENDING', 'UNKNOWN']);

const ORDER_PAID_STATUSES: ReadonlySet<string> = new Set(['CAPTURED', 'AUTHORIZED']);

const TERMINAL_OTHER_STATUSES: ReadonlySet<string> = new Set([
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'VOIDED',
  'CANCELLED',
  'REVERSED',
  'CANCEL',
  'REVOKED',
]);

const FAILED_STATUSES: ReadonlySet<string> = new Set(['FAILED', 'FAILURE', 'REJECTED', 'EXPIRED']);

function normalizeReconcilation(value: unknown): ReconciliationStatus | (string & {}) | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? (trimmed as ReconciliationStatus | (string & {})) : undefined;
}

function isMismatchReconcilation(value: string | undefined): boolean {
  return value !== undefined && MISMATCH_RECONCILIATIONS.has(value.toLowerCase());
}

function isNonPaymentPrestep(tx: Record<string, unknown>): boolean {
  return (
    typeof tx.operation === 'string' &&
    NON_PAYMENT_PRESTEP_OPERATIONS.has(tx.operation.trim().toLowerCase())
  );
}

/**
 * Pure, synchronous, fail-closed reconciliation evaluator for Kashier orders and transactions.
 *
 * Never performs I/O and never throws. Returns `outcome: 'confirmed_failed'` with
 * `safeToRetry: true` ONLY when the order/transaction status is in
 * `{'FAILED', 'FAILURE', 'REJECTED', 'EXPIRED'}`, effective single-`i` `reconcilation === 'OK'`,
 * there is no reconciliation mismatch (`'Failed'` / `'Not_Exists'`), and zero financial
 * transactions (excluding case-insensitive 3DS pre-steps `3dsecure_verify`,
 * `authenticate_payer`, and `3dsecure_process_acs_result`) indicate a paid, ambiguous,
 * missing-status, or non-failed attempt.
 */
export function getReconciliationStatus(
  input: OrderReconciliationInput,
): OrderReconciliationAssessment {
  if (!isPlainRecord(input)) {
    return {
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status: undefined,
      reconcilation: undefined,
      reason: 'Input is not a valid order or transaction object.',
    };
  }

  const rawStatus = input.status;
  const status = typeof rawStatus === 'string' ? rawStatus.trim() : undefined;
  const topReconcilation = normalizeReconcilation(input.reconcilation);

  if (status === undefined || status.length === 0) {
    return {
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status: undefined,
      reconcilation: topReconcilation,
      reason: 'Missing or blank order/transaction status.',
    };
  }

  const financialTxs: Record<string, unknown>[] = [];
  let hasInvalidTransactions = false;

  if (input.transactions !== undefined) {
    if (!Array.isArray(input.transactions)) {
      hasInvalidTransactions = true;
    } else {
      for (const entry of input.transactions) {
        if (!isPlainRecord(entry)) {
          hasInvalidTransactions = true;
          continue;
        }
        if (isNonPaymentPrestep(entry)) {
          continue;
        }
        financialTxs.push(entry);
      }
    }
  }

  let mismatchValue: ReconciliationStatus | (string & {}) | undefined = isMismatchReconcilation(
    topReconcilation,
  )
    ? topReconcilation
    : undefined;

  if (mismatchValue === undefined) {
    for (const tx of financialTxs) {
      const txRecon = normalizeReconcilation(tx.reconcilation);
      if (isMismatchReconcilation(txRecon)) {
        mismatchValue = txRecon;
        break;
      }
    }
  }

  const hasMismatch = mismatchValue !== undefined;

  let effectiveReconcilation: ReconciliationStatus | (string & {}) | undefined;
  if (hasMismatch) {
    effectiveReconcilation = mismatchValue;
  } else if (financialTxs.length > 0) {
    const txRecons = financialTxs.map((tx) => normalizeReconcilation(tx.reconcilation));
    if (topReconcilation === undefined || topReconcilation === 'OK') {
      effectiveReconcilation = txRecons.every((recon) => recon === 'OK')
        ? 'OK'
        : txRecons.find((recon) => recon !== 'OK');
    } else {
      effectiveReconcilation = topReconcilation;
    }
  } else {
    effectiveReconcilation = topReconcilation;
  }

  const isReconciled = effectiveReconcilation === 'OK';

  if (hasInvalidTransactions) {
    return {
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Status '${status}' contains malformed transactions entries; failing closed.`,
    };
  }

  if (NON_TERMINAL_STATUSES.has(status)) {
    return {
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Status '${status}' is non-terminal or unknown; do not retry blindly.`,
    };
  }

  if (ORDER_PAID_STATUSES.has(status)) {
    if (hasMismatch) {
      return {
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: effectiveReconcilation,
        reason: `Status '${status}' has reconciliation mismatch '${String(effectiveReconcilation)}'.`,
      };
    }

    return {
      outcome: 'confirmed_paid',
      safeToRetry: false,
      isPaid: true,
      isTerminal: true,
      isReconciled,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Order status '${status}' confirms payment.`,
    };
  }

  if (status === 'SUCCESS') {
    if (!hasMismatch && isReconciled) {
      return {
        outcome: 'confirmed_paid',
        safeToRetry: false,
        isPaid: true,
        isTerminal: true,
        isReconciled: true,
        status,
        reconcilation: effectiveReconcilation,
        reason: "Transaction status 'SUCCESS' is reconciled ('OK').",
      };
    }

    return {
      outcome: 'ambiguous',
      safeToRetry: false,
      isPaid: false,
      isTerminal: false,
      isReconciled: false,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Transaction status 'SUCCESS' is not reconciled (reconcilation: '${effectiveReconcilation ?? 'undefined'}').`,
    };
  }

  if (TERMINAL_OTHER_STATUSES.has(status)) {
    if (hasMismatch) {
      return {
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: effectiveReconcilation,
        reason: `Terminal status '${status}' has reconciliation mismatch '${String(effectiveReconcilation)}'.`,
      };
    }

    return {
      outcome: 'terminal_other',
      safeToRetry: false,
      isPaid: false,
      isTerminal: true,
      isReconciled,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Order/transaction reached terminal non-retryable status '${status}'.`,
    };
  }

  if (FAILED_STATUSES.has(status)) {
    if (hasMismatch) {
      return {
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: effectiveReconcilation,
        reason: `Failed status '${status}' has reconciliation mismatch '${String(effectiveReconcilation)}'.`,
      };
    }

    for (const tx of financialTxs) {
      const txStatus = typeof tx.status === 'string' ? tx.status.trim() : '';
      if (!FAILED_STATUSES.has(txStatus)) {
        return {
          outcome: 'ambiguous',
          safeToRetry: false,
          isPaid: false,
          isTerminal: false,
          isReconciled: false,
          status,
          reconcilation: effectiveReconcilation,
          reason: `Failed status '${status}' contains non-failed or missing financial transaction status '${txStatus || 'missing'}'.`,
        };
      }
    }

    if (!isReconciled) {
      return {
        outcome: 'ambiguous',
        safeToRetry: false,
        isPaid: false,
        isTerminal: false,
        isReconciled: false,
        status,
        reconcilation: effectiveReconcilation,
        reason: `Failed status '${status}' is not reconciled (reconcilation: '${effectiveReconcilation ?? 'undefined'}').`,
      };
    }

    return {
      outcome: 'confirmed_failed',
      safeToRetry: true,
      isPaid: false,
      isTerminal: true,
      isReconciled: true,
      status,
      reconcilation: effectiveReconcilation,
      reason: `Status '${status}' is reconciled ('OK') with no conflicting financial attempts; safe to retry.`,
    };
  }

  return {
    outcome: 'ambiguous',
    safeToRetry: false,
    isPaid: false,
    isTerminal: false,
    isReconciled,
    status,
    reconcilation: effectiveReconcilation,
    reason: `Unrecognized status '${status}'; failing closed.`,
  };
}

/**
 * Pure, synchronous, fail-closed retry-safety predicate.
 * Strictly equivalent to `getReconciliationStatus(input).safeToRetry`.
 */
export function isSafeToRetry(input: OrderReconciliationInput): boolean {
  return getReconciliationStatus(input).safeToRetry;
}
