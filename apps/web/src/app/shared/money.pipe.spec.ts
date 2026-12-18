import { MoneyPipe } from './money.pipe';

// Intl separates groups with (narrow) no-break spaces; \s matches them, so asserts stay readable.
const normalize = (value: string) => value.replace(/\s/g, ' ');

describe('MoneyPipe', () => {
  const pipe = new MoneyPipe();

  it('formats kopecks as hryvnias', () => {
    // The symbol depends on the ICU version ("грн" or "₴"), so assert the number and sign only.
    expect(normalize(pipe.transform(-128_450, 'UAH'))).toMatch(
      /^-1 284,50 (грн|₴)$/,
    );
  });

  it('formats USDT, which is not an ISO currency', () => {
    expect(normalize(pipe.transform(5_420, 'USDT'))).toBe('54,20 USDT');
  });

  it('formats any ISO currency from a statement, e.g. Indonesian rupiah', () => {
    // 150 000 IDR in minor units (1/100); Intl picks the code or symbol for the locale.
    expect(normalize(pipe.transform(-15_000_000, 'IDR'))).toMatch(
      /^-150 000(,00)? (IDR|Rp)$/,
    );
  });
});
