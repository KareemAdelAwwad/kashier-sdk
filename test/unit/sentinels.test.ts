import { describe, expect, it } from 'vitest';
import {
  type ChargeCurrency,
  isNotApplicableSentinel,
  type NotApplicableSentinel,
  normalizeSentinel,
} from '../../src/index';

describe('"NA" sentinel helpers and shared base types', () => {
  it('narrows literal "NA" with isNotApplicableSentinel', () => {
    const value: string | NotApplicableSentinel = 'NA';
    expect(isNotApplicableSentinel(value)).toBe(true);
    if (isNotApplicableSentinel(value)) {
      const narrowed: 'NA' = value;
      expect(narrowed).toBe('NA');
    }

    expect(isNotApplicableSentinel('na')).toBe(false);
    expect(isNotApplicableSentinel('N/A')).toBe(false);
    expect(isNotApplicableSentinel('')).toBe(false);
    expect(isNotApplicableSentinel(null)).toBe(false);
    expect(isNotApplicableSentinel(undefined)).toBe(false);
    expect(isNotApplicableSentinel(0)).toBe(false);
  });

  it('normalizes "NA", null, and undefined to undefined while preserving concrete values', () => {
    expect(normalizeSentinel('NA')).toBeUndefined();
    expect(normalizeSentinel(null)).toBeUndefined();
    expect(normalizeSentinel(undefined)).toBeUndefined();

    expect(normalizeSentinel('OK')).toBe('OK');
    expect(normalizeSentinel('')).toBe('');
    expect(normalizeSentinel(0)).toBe(0);
    expect(normalizeSentinel(false)).toBe(false);
    expect(normalizeSentinel({ ok: true })).toEqual({ ok: true });
  });

  it('restricts ChargeCurrency strictly to EGP | USD | GBP | EUR', () => {
    const valid: ChargeCurrency[] = ['EGP', 'USD', 'GBP', 'EUR'];
    expect(valid).toHaveLength(4);

    // @ts-expect-error -- invalid currency must be rejected by TypeScript
    const invalidCurrency: ChargeCurrency = 'SAR';
    expect(invalidCurrency).toBe('SAR');
  });
});
