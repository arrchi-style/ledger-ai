import { scientificToMinor, toMinor, toMinorRounded } from './decimal';

describe('toMinor', () => {
  it.each([
    ['1234.56', 123456],
    ['-1234.5', -123450],
    ['+7', 700],
    ['0.05', 5],
    ['1.00', 100],
    ['  42.10 ', 4210],
    ['−12.30', -1230], // Unicode minus sign
    ['30000000.00', 3_000_000_000], // past 2^31: fine for a JS number
  ])('%s → %i', (raw, expected) => {
    expect(toMinor(raw)).toBe(expected);
  });

  it('is exact where floats are not', () => {
    // parseFloat('1.15') * 100 === 114.99999999999999
    expect(toMinor('1.15')).toBe(115);
  });

  it.each(['—', '–', '-', ''])('treats %j as empty', (raw) => {
    expect(toMinor(raw)).toBeNull();
  });

  it.each(['1,5', '1.234', 'abc', '1e3', '.5', '1.'])('rejects %j', (raw) => {
    expect(toMinor(raw)).toBeUndefined();
  });
});

describe('toMinorRounded', () => {
  it.each([
    ['12.34', 1234],
    ['-50', -5000],
    ['12.345', 1235], // half rounds away from zero
    ['-12.345', -1235],
    ['12.34499999', 1234],
    ['0.00000001', 0],
    ['-0.004', 0], // no "-0"
    ['99.995', 10000],
  ])('%s → %i', (raw, expected) => {
    expect(toMinorRounded(raw)).toBe(expected);
  });

  it.each(['', '—', '1,5', 'abc', '1e3', '.5', '1.'])('rejects %j', (raw) => {
    expect(toMinorRounded(raw)).toBeUndefined();
  });
});

describe('scientificToMinor', () => {
  it.each([
    ['-6.543e6', -654_300_000],
    ['6.543E+6', 654_300_000],
    ['1e3', 100_000],
    ['-1.5e0', -150],
    ['1.234e-1', 12],
    ['1.2345e1', 1235],
    ['0.0012e3', 120],
    ['0.5e1', 500],
    ['−2.25e2', -22_500],
  ])('reads %s as %d minor units', (raw, minor) => {
    expect(scientificToMinor(raw)).toBe(minor);
  });

  it.each(['-1234.50', '', '—', 'e5', '1.2e', '1.2e999', 'abc'])(
    'leaves %j to others',
    (raw) => {
      expect(scientificToMinor(raw)).toBeUndefined();
    },
  );
});
