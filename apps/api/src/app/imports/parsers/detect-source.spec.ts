import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detect, detectSource } from './detect-source';

const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** The reason a file was not recognized; fails the test if it was. */
function reasonOf(text: string): string {
  const detection = detect(text);
  if (detection.source !== undefined)
    throw new Error(`recognized as ${detection.source}`);
  return detection.reason;
}

describe('detectSource', () => {
  it.each([
    ['monobank-en.csv', 'monobank'],
    ['monobank-uk.csv', 'monobank'],
    ['monobank-en-usd.csv', 'monobank'],
    ['wise-usd-fees-included.csv', 'wise'],
    ['wise-idr-fees-separate.csv', 'wise'],
    ['binance-uk.csv', 'binance'],
    ['binance-p2p-uk.csv', 'binance-p2p'],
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

describe('detect: the reason when nothing matches', () => {
  const wiseHeader = fixture('wise-usd-fees-included.csv').split('\n')[0];

  it('names the bank a changed export resembles and the missing column', () => {
    const renamed = wiseHeader.replace('Running Balance', 'Balance After');
    expect(detect(renamed)).toEqual({
      code: 'format-columns-missing',
      params: { format: 'wise', columns: ['Running Balance'] },
      reason:
        'This looks like a Wise statement, but a column is missing: "Running Balance". ' +
        'Wise may have changed its export format.',
    });
  });

  it('lists several missing columns', () => {
    const header = fixture('monobank-en.csv')
      .split('\n')[0]
      .replace('"MCC"', '"Category code"')
      .replace('"Balance"', '"Rest"');
    expect(reasonOf(header)).toMatch(
      /looks like a Monobank statement, but columns are missing: "MCC", "Balance"/,
    );
  });

  it('works for the English Binance export too', () => {
    expect(
      reasonOf(
        '"User_ID","UTC_Time","Account","Operation","Coin","Amount","Remark"',
      ),
    ).toMatch(/Binance transaction history, but a column is missing: "Change"/);
  });

  it('says only "unknown" for a file like none of them', () => {
    expect(reasonOf('Date,Payee,Amount\n2026-11-01,X,1')).toBe(
      'Unknown statement format: CSV exports from Monobank, Wise and Binance (transaction history, P2P orders) are supported',
    );
  });

  it('never repeats anything from the file', () => {
    const header = wiseHeader.replace('Running Balance', 'SECRET-COLUMN-NAME');
    expect(reasonOf(header)).not.toContain('SECRET');
  });
});
