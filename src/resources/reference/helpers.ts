import type { InstallmentBank, InstallmentBankPlanGroup, NormalizedInstallmentBank } from './types';

/**
 * Pure synchronous `AD-5` companion helper that extracts the minimum installment amount from
 * either a Step 1 `InstallmentBank` (`minimunInstallmentAmount` typo) or a Step 2
 * `InstallmentBankPlanGroup` (`'Minimum installment amount'` spaced key).
 *
 * Returns a finite `number` or `undefined` without throwing on nullish or malformed inputs.
 */
export function getMinimumInstallmentAmount(
  input: InstallmentBank | InstallmentBankPlanGroup | null | undefined,
): number | undefined {
  if (input == null || typeof input !== 'object') {
    return undefined;
  }

  const raw =
    'minimunInstallmentAmount' in input && input.minimunInstallmentAmount !== undefined
      ? input.minimunInstallmentAmount
      : 'Minimum installment amount' in input
        ? input['Minimum installment amount']
        : undefined;

  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Pure synchronous `AD-5` companion helper that returns a clean view of an `InstallmentBank`
 * with `minimumInstallmentAmount` (from `minimunInstallmentAmount`) and `bankSystemId`
 * (from `banknSystemID`) alongside all original properties, without mutating the input object.
 */
export function normalizeInstallmentBank(bank: InstallmentBank): NormalizedInstallmentBank {
  if (bank == null || typeof bank !== 'object') {
    return {
      minimumInstallmentAmount: undefined,
      bankSystemId: undefined,
    };
  }

  const minimumInstallmentAmount = getMinimumInstallmentAmount(bank);
  const bankSystemId = typeof bank.banknSystemID === 'string' ? bank.banknSystemID : undefined;

  return {
    ...bank,
    minimumInstallmentAmount,
    bankSystemId,
  };
}
