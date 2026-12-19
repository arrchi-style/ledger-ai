import { bookingDay, rateToDecimal, toUahMinor } from './uah';

describe('bookingDay', () => {
  it('uses the Kyiv date, not the UTC one', () => {
    // 22:30 UTC on 30 Nov = 00:30 Kyiv (UTC+2) on 1 Dec.
    expect(bookingDay('2026-11-30T22:30:00.000Z')).toBe('2026-12-01');
    expect(bookingDay('2026-11-30T21:30:00.000Z')).toBe('2026-11-30');
  });

  it('follows summer time (UTC+3)', () => {
    expect(bookingDay('2026-07-31T21:30:00.000Z')).toBe('2026-08-01');
    expect(bookingDay('2026-07-31T20:30:00.000Z')).toBe('2026-07-31');
  });
});

describe('toUahMinor', () => {
  it('converts minor units at a decimal rate', () => {
    expect(toUahMinor(-10_000, '45.3849')).toBe(-453_849); // -$100.00
    expect(toUahMinor(10_000, '45.3849')).toBe(453_849);
  });

  it('is exact where floats are not', () => {
    // -165 000 IDR × 0.0024885 = -410.6025 UAH
    expect(toUahMinor(-16_500_000, '0.0024885')).toBe(-41_060);
  });

  it('rounds halves away from zero, symmetric for spending and income', () => {
    expect(toUahMinor(1, '0.5')).toBe(1);
    expect(toUahMinor(-1, '0.5')).toBe(-1);
    expect(toUahMinor(1, '0.4999')).toBe(0);
    expect(toUahMinor(3, '0.5')).toBe(2); // 1.5 → 2
  });

  it('accepts whole rates and trailing zeros', () => {
    expect(toUahMinor(250, '1')).toBe(250);
    expect(toUahMinor(250, '2.5000000000')).toBe(625);
  });

  it('rejects a malformed rate instead of guessing', () => {
    expect(() => toUahMinor(100, '2.5e-7')).toThrow(RangeError);
    expect(() => toUahMinor(100, '-1')).toThrow(RangeError);
    expect(() => toUahMinor(100, '')).toThrow(RangeError);
  });
});

describe('rateToDecimal', () => {
  it('turns NBU floats into plain decimal strings', () => {
    expect(rateToDecimal(45.3849)).toBe('45.3849');
    expect(rateToDecimal(0.0024885)).toBe('0.0024885');
    expect(rateToDecimal(41)).toBe('41');
    expect(rateToDecimal(40)).toBe('40');
    expect(rateToDecimal(100)).toBe('100');
    expect(rateToDecimal(2.5e-7)).toBe('0.00000025');
  });

  it('rejects what is not a positive number', () => {
    for (const bad of [0, -1, NaN, Infinity, '45.38', null, undefined, 1e-12])
      expect(rateToDecimal(bad)).toBeUndefined();
  });
});
