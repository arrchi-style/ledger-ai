import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectSource } from './detect-source';

const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('detectSource', () => {
  it.each([
    ['monobank-en.csv', 'monobank'],
    ['wise-usd-fees-included.csv', 'wise'],
    ['wise-idr-fees-separate.csv', 'wise'],
    ['binance-uk.csv', 'binance'],
  ])('recognizes %s as %s', (name, source) => {
    expect(detectSource(fixture(name))).toBe(source);
  });

  it('recognizes the English Binance export', () => {
    expect(
      detectSource(
        '"User_ID","UTC_Time","Account","Operation","Coin","Change","Remark"\n',
      ),
    ).toBe('binance');
  });

  it('recognizes a Monobank statement of a dollar card too: its parser then says why it cannot read it', () => {
    const usdCard = fixture('monobank-en.csv').replace(
      'Card currency amount, (UAH)',
      'Card currency amount, (USD)',
    );
    expect(detectSource(usdCard)).toBe('monobank');
  });

  it.each([
    ['an unknown CSV', 'a,b,c\n1,2,3'],
    ['an empty file', ''],
    ['plain text', 'hello'],
  ])('returns undefined for %s', (_, text) => {
    expect(detectSource(text)).toBeUndefined();
  });
});
