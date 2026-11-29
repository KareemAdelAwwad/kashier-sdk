/**
 * Currencies accepted for chargeable Kashier payment operations.
 */
export type ChargeCurrency = 'EGP' | 'USD' | 'GBP' | 'EUR';

/**
 * Transaction-level status values returned by Kashier endpoints.
 */
export type TransactionStatus = 'SUCCESS' | 'FAILURE' | 'PENDING' | 'UNKNOWN';

/**
 * Order-level lifecycle status values returned by Kashier endpoints.
 */
export type OrderStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'CAPTURED'
  | 'AUTHORIZED'
  | 'FAILED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'VOIDED'
  | 'REVERSED';

/**
 * Reconciliation status values returned on Kashier orders (wire field `reconcilation`).
 */
export type ReconciliationStatus = 'OK' | 'NA' | 'Failed' | 'Not_Exists';

/**
 * Literal `"NA"` sentinel string used by Kashier APIs to denote absent/not-applicable values.
 */
export type NotApplicableSentinel = 'NA';

/**
 * Type guard narrowing a value to the literal `"NA"` sentinel.
 */
export function isNotApplicableSentinel(value: unknown): value is NotApplicableSentinel {
  return value === 'NA';
}

/**
 * Normalizes Kashier's `"NA"` sentinel, `null`, and `undefined` to `undefined`,
 * preserving all other concrete values unchanged.
 */
export function normalizeSentinel<T>(
  value: T | NotApplicableSentinel | null | undefined,
): Exclude<T, NotApplicableSentinel> | undefined {
  if (value === 'NA' || value === null || value === undefined) {
    return undefined;
  }
  return value as Exclude<T, NotApplicableSentinel>;
}
