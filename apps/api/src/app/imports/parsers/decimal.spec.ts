import { toMinor } from './decimal';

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
