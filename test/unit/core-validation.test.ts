import { describe, expect, it } from 'vitest';
import { KashierConfigError } from '../../src/core/errors';
import {
  hasControlChars,
  requireBoolean,
  requireChargeCurrency,
  requireHttpsUrl,
  requireHttpUrl,
  requireNonNegativeFiniteNumber,
  requireNonNegativeInteger,
  requirePathSegment,
  requirePositiveFiniteNumber,
  requirePositiveInteger,
  requireSortType,
  requireTrimmedString,
  serializeIsoDate,
  validateDateRange,
} from '../../src/core/validation';

describe('src/core/validation primitives', () => {
  describe('requireTrimmedString', () => {
    it('trims valid non-empty strings', () => {
      expect(requireTrimmedString('  hello  ', 'name')).toBe('hello');
      expect(requireTrimmedString('C-12345', 'id')).toBe('C-12345');
    });

    it('throws KashierConfigError on non-strings or blank strings without echoing input', () => {
      for (const bad of [undefined, null, 123, {}, [], '', '   ', '\t\n']) {
        expect(() => requireTrimmedString(bad, 'secretField')).toThrow(KashierConfigError);
      }
    });
  });

  describe('hasControlChars', () => {
    it('detects ASCII control characters <= 0x1f and 0x7f', () => {
      expect(hasControlChars('clean-id_123')).toBe(false);
      expect(hasControlChars('hello world')).toBe(false);
      expect(hasControlChars('id\u0000')).toBe(true);
      expect(hasControlChars('id\nnext')).toBe(true);
      expect(hasControlChars('id\r\n')).toBe(true);
      expect(hasControlChars('id\u001f')).toBe(true);
      expect(hasControlChars('id\u007f')).toBe(true);
    });
  });

  describe('requirePathSegment', () => {
    it('accepts clean trimmed IDs', () => {
      expect(requirePathSegment('  C-1234567890  ', 'id')).toBe('C-1234567890');
      expect(requirePathSegment('507f1f77bcf86cd799439044', 'id')).toBe('507f1f77bcf86cd799439044');
    });

    it('rejects empty, dot traversal, slashes, control chars, and lone surrogates', () => {
      const secretToken = 'ksk_test_never_echo_path_secret';
      const invalidCases = [
        '',
        '   ',
        '.',
        '..',
        '../admin',
        'foo/bar',
        'foo\\bar',
        `${secretToken}/admin`,
        `${secretToken}\u0000`,
        `${secretToken}\n`,
        `${secretToken}\ud800`,
      ];

      for (const bad of invalidCases) {
        let caught: unknown;
        try {
          requirePathSegment(bad, 'id');
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(KashierConfigError);
        if (caught instanceof KashierConfigError) {
          expect(caught.message).not.toContain(secretToken);
          expect(JSON.stringify(caught.toJSON())).not.toContain(secretToken);
        }
      }
    });

    it('allows slashes only when allowSlashes: true while still rejecting dots, embedded traversal, backslashes, control chars, and lone surrogates', () => {
      expect(requirePathSegment('ORD/2026#1', 'orderId', { allowSlashes: true })).toBe(
        'ORD/2026#1',
      );
      for (const bad of [
        '',
        '  ',
        '.',
        '..',
        '../admin',
        'a/../b',
        'a/./b',
        'foo\\bar',
        'foo\\..\\bar',
        'bad\u0000id',
        'bad\ud800id',
      ]) {
        expect(() => requirePathSegment(bad, 'orderId', { allowSlashes: true })).toThrow(
          KashierConfigError,
        );
      }
    });
  });

  describe('requireHttpUrl & requireHttpsUrl', () => {
    it('accepts valid raw http/https URLs', () => {
      expect(requireHttpUrl('  http://localhost:3000/cb  ', 'url')).toBe(
        'http://localhost:3000/cb',
      );
      expect(requireHttpUrl('https://example.com/hook?a=1', 'url')).toBe(
        'https://example.com/hook?a=1',
      );
      expect(requireHttpsUrl('  https://example.com/webhook  ', 'url')).toBe(
        'https://example.com/webhook',
      );
    });

    it('rejects malformed URLs, encoded URLs, whitespace, control chars, and wrong protocols without echoing secrets', () => {
      const secret = 'ksk_live_url_secret_xyz';
      for (const bad of [
        '',
        'not-a-url',
        `ftp://example.com/${secret}`,
        `https://example.com/a b?token=${secret}`,
        `https://example.com/\n${secret}`,
        `https://example.com/hook\r\n`,
        `\thttps://example.com/hook`,
        `https:///missing-host/${secret}`,
        `https%3A%2F%2Fexample.com%2F${secret}`,
      ]) {
        let caught: unknown;
        try {
          requireHttpUrl(bad, 'merchantRedirect');
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(KashierConfigError);
        if (caught instanceof KashierConfigError) {
          expect(caught.message).not.toContain(secret);
        }
      }

      let httpsCaught: unknown;
      try {
        requireHttpsUrl(`http://example.com/${secret}`, 'url');
      } catch (err) {
        httpsCaught = err;
      }
      expect(httpsCaught).toBeInstanceOf(KashierConfigError);
      if (httpsCaught instanceof KashierConfigError) {
        expect(httpsCaught.message).not.toContain(secret);
      }
    });
  });

  describe('numeric and boolean guards', () => {
    it('validates positive and non-negative integers', () => {
      expect(requirePositiveInteger(1, 'page')).toBe(1);
      expect(requirePositiveInteger(50, 'limit')).toBe(50);
      for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null]) {
        expect(() => requirePositiveInteger(bad, 'page')).toThrow(KashierConfigError);
      }

      expect(requireNonNegativeInteger(0, 'maxRetries')).toBe(0);
      expect(requireNonNegativeInteger(3, 'maxRetries')).toBe(3);
      for (const bad of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, '0', null]) {
        expect(() => requireNonNegativeInteger(bad, 'maxRetries')).toThrow(KashierConfigError);
      }
    });

    it('validates positive and non-negative finite numbers', () => {
      expect(requirePositiveFiniteNumber(0.01, 'amount')).toBe(0.01);
      expect(requirePositiveFiniteNumber(15000, 'timeoutMs')).toBe(15000);
      for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, '10', null]) {
        expect(() => requirePositiveFiniteNumber(bad, 'amount')).toThrow(KashierConfigError);
      }

      expect(requireNonNegativeFiniteNumber(0, 'amountFrom')).toBe(0);
      expect(requireNonNegativeFiniteNumber(12.5, 'amountFrom')).toBe(12.5);
      for (const bad of [-0.01, Number.NaN, Number.NEGATIVE_INFINITY, '0', null]) {
        expect(() => requireNonNegativeFiniteNumber(bad, 'amountFrom')).toThrow(KashierConfigError);
      }
    });

    it('validates booleans', () => {
      expect(requireBoolean(true, 'isActive')).toBe(true);
      expect(requireBoolean(false, 'isActive')).toBe(false);
      for (const bad of ['true', 1, 0, null, undefined]) {
        expect(() => requireBoolean(bad, 'isActive')).toThrow(KashierConfigError);
      }
    });
  });

  describe('requireSortType and requireChargeCurrency', () => {
    it('validates sortType 1 | -1', () => {
      expect(requireSortType(1)).toBe(1);
      expect(requireSortType(-1)).toBe(-1);
      for (const bad of [0, 2, -2, '1', '-1', null, undefined]) {
        expect(() => requireSortType(bad)).toThrow(KashierConfigError);
      }
    });

    it('validates ChargeCurrency without echoing invalid input', () => {
      expect(requireChargeCurrency('EGP')).toBe('EGP');
      expect(requireChargeCurrency('USD')).toBe('USD');
      expect(requireChargeCurrency('GBP')).toBe('GBP');
      expect(requireChargeCurrency('EUR')).toBe('EUR');

      const secret = 'ksk_test_currency_leak';
      let caught: unknown;
      try {
        requireChargeCurrency(secret, 'currency');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(KashierConfigError);
      if (caught instanceof KashierConfigError) {
        expect(caught.message).not.toContain(secret);
      }
    });
  });

  describe('serializeIsoDate and validateDateRange', () => {
    it('serializes Date instances and valid ISO 8601 strings', () => {
      const date = new Date('2026-06-15T12:30:00.000Z');
      expect(serializeIsoDate(date, 'startDate')).toBe('2026-06-15T12:30:00.000Z');
      expect(serializeIsoDate('  2026-06-15  ', 'startDate')).toBe('2026-06-15');
      expect(serializeIsoDate('0050-06-15', 'startDate')).toBe('0050-06-15');
      expect(serializeIsoDate('2026-06-15T12:30:00+02:00', 'startDate')).toBe(
        '2026-06-15T12:30:00+02:00',
      );
    });

    it('rejects invalid Dates, calendar rollovers, and out-of-range times/offsets', () => {
      for (const bad of [
        new Date('invalid'),
        '',
        '2026-02-30',
        '2026-13-01',
        '2026-06-15T25:00:00Z',
        '2026-06-15T12:60:00Z',
        '2026-06-15T12:00:00+25:00',
        '15-06-2026',
        1234567890,
      ]) {
        expect(() => serializeIsoDate(bad, 'startDate')).toThrow(KashierConfigError);
      }
    });

    it('validates chronological date ranges with customizable field names', () => {
      expect(() => validateDateRange(undefined, '2026-06-15')).not.toThrow();
      expect(() => validateDateRange('2026-06-01', '2026-06-15')).not.toThrow();
      expect(() => validateDateRange('2026-06-15', '2026-06-15')).not.toThrow();

      expect(() => validateDateRange('2026-06-20', '2026-06-15')).toThrow(
        'Invalid date range: startDate must not be after endDate.',
      );
      expect(() =>
        validateDateRange('2026-06-20', '2026-06-15', 'startDueDate', 'endDueDate'),
      ).toThrow('Invalid date range: startDueDate must not be after endDueDate.');
    });
  });
});
