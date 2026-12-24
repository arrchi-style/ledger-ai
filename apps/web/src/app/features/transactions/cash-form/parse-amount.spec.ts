import { parseAmountMinor } from './parse-amount';

describe('parseAmountMinor', () => {
  it('reads a point or a comma, and spaces between thousands', () => {
    expect(parseAmountMinor('64')).toBe(6400);
    expect(parseAmountMinor('64.5')).toBe(6450);
    expect(parseAmountMinor('64,05')).toBe(6405);
    expect(parseAmountMinor('1 234,50')).toBe(123450);
    expect(parseAmountMinor('1\u00a0234')).toBe(123400);
  });

  it('refuses what is not a plain positive amount', () => {
    for (const text of ['', '0', '0.00', '-5', '1.234', '1e3', 'abc', '1,2,3'])
      expect(parseAmountMinor(text)).toBeNull();
  });

  it('caps an entry at 100 000', () => {
    expect(parseAmountMinor('100000')).toBe(10_000_000);
    expect(parseAmountMinor('100000.01')).toBeNull();
  });
});
