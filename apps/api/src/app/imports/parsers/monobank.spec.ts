import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMonobankCsv } from './monobank';
import { rowHash } from './row-hash';

// Synthetic statement with the shape of a real English Monobank export. Never real data.
const fixture = readFileSync(
  join(__dirname, 'fixtures/monobank-en.csv'),
  'utf8',
);
const HEADER = fixture.slice(0, fixture.indexOf('\n'));

describe('parseMonobankCsv in Ukrainian', () => {
  const uk = readFileSync(join(__dirname, 'fixtures/monobank-uk.csv'), 'utf8');

  it('reads the Ukrainian export the same way', () => {
    const { rows, errors } = parseMonobankCsv(uk);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatchObject({
      bookedAt: '2026-11-15T18:30:12.000Z',
      description: 'Сільпо',
      amount: { amountMinor: -84_520, currency: 'UAH' },
      amountUahMinor: -84_520,
      balanceMinor: 1_824_530,
      category: 'groceries',
    });
    expect(rows[3].amount).toEqual({
      amountMinor: -41_310_000,
      currency: 'IDR',
    });
  });

  it('takes "Дата i час" with a Latin i or a Cyrillic і, and a comma before the currency', () => {
    const cyrillic = uk
      .replace('Дата i час', 'Дата і час')
      .replace('картки (UAH)', 'картки, (UAH)');
    expect(parseMonobankCsv(cyrillic).rows).toHaveLength(4);
  });
});

describe('parseMonobankCsv', () => {
  const { rows, errors } = parseMonobankCsv(fixture);

  it('reads every row of a valid statement', () => {
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(9);
  });

  it('keeps the UAH charge as the main amount and the original currency next to it', () => {
    expect(rows[0]).toEqual({
      line: 2,
      bookedAt: '2026-11-14T17:42:10.000Z', // Kyiv winter time, +2
      description: 'Warung Makan Sari',
      mcc: 5812,
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: -41_250,
      balanceMinor: 1_824_530,
      category: 'restaurants',
    });
  });

  it('categorizes by MCC', () => {
    expect(rows.map((r) => r.category)).toEqual([
      'restaurants',
      'groceries',
      'restaurants',
      'restaurants',
      'subscriptions',
      'transport',
      'travel',
      'transfers',
      'groceries',
    ]);
  });

  it('reads a description with a comma inside quotes', () => {
    expect(rows[1].description).toBe('Bintang Supermarket, Seminyak');
    expect(rows[1].category).toBe('groceries');
  });

  it('keeps amounts past 2^31 minor units exact', () => {
    expect(rows[6].amount).toEqual({
      amountMinor: -3_000_000_000,
      currency: 'IDR',
    });
  });

  it('treats a dash as an empty value and incoming card-to-card as a transfer', () => {
    expect(rows[7]).toMatchObject({
      bookedAt: '2026-10-31T22:30:00.000Z',
      amountUahMinor: 9_532_028,
      category: 'transfers',
    });
  });

  it('converts summer time with +3', () => {
    expect(rows[8].bookedAt).toBe('2026-10-25T00:30:00.000Z');
  });

  it('gives identical coffees in the same second different hashes thanks to the balance', () => {
    const [a, b] = [rows[2], rows[3]];
    expect({ ...a, line: 0, balanceMinor: 0 }).toEqual({
      ...b,
      line: 0,
      balanceMinor: 0,
    });
    expect(rowHash('monobank', a)).not.toBe(rowHash('monobank', b));
  });

  it('gives the same row the same hash on a re-import', () => {
    const again = parseMonobankCsv(fixture).rows;
    expect(rows.map((r) => rowHash('monobank', r))).toEqual(
      again.map((r) => rowHash('monobank', r)),
    );
  });

  it('reports bad lines by number without their values and keeps the good ones', () => {
    const text = [
      HEADER,
      '"31.02.2026 10:00:00","Bad date","5411","-1.00","-1.00","UAH","—","—","—","1.00"',
      '"01.11.2026 10:00:00","Bad amount","5411","abc","-1.00","UAH","—","—","—","1.00"',
      '"01.11.2026 10:00:00","Bad currency","5411","-1.00","-1.00","usd","—","—","—","1.00"',
      '"01.11.2026 10:00:00","Too short","5411"',
      '"01.11.2026 10:00:00","Fine","","-1.00","-1.00","UAH","—","—","—","1.00"',
    ].join('\n');
    const result = parseMonobankCsv(text);
    expect(result.errors).toEqual([
      { line: 2, code: 'invalid-date', reason: 'invalid date' },
      { line: 3, code: 'invalid-amount', reason: 'invalid amount' },
      { line: 4, code: 'invalid-currency', reason: 'invalid currency' },
      {
        line: 5,
        code: 'column-count',
        params: { expected: 10, got: 3 },
        reason: 'expected 10 columns, got 3',
      },
    ]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      line: 6,
      mcc: null,
      category: 'other',
    });
  });

  it('finds columns by name, not position', () => {
    const swapped =
      'Balance,MCC,Description,Operation currency,Operation amount,"Card currency amount, (UAH)",Date and time\n' +
      '100.00,5411,Silpo,UAH,-5.00,-5.00,01.11.2026 10:00:00';
    expect(parseMonobankCsv(swapped)).toEqual({
      errors: [],
      cardCurrency: 'UAH',
      rows: [
        expect.objectContaining({
          description: 'Silpo',
          amountUahMinor: -500,
          balanceMinor: 10_000,
        }),
      ],
    });
  });

  it('rejects a file that is not a Monobank statement', () => {
    expect(parseMonobankCsv('Date,Amount\n2026-11-01,5')).toEqual({
      rows: [],
      errors: [
        {
          line: 1,
          code: 'not-a-header',
          params: { format: 'monobank' },
          reason:
            'not a Monobank statement header (or an unsupported language)',
        },
      ],
    });
  });

  it('leaves a USD card row to be priced at the NBU rate: the card amount, not the merchant one', () => {
    const usd = parseMonobankCsv(
      readFileSync(join(__dirname, 'fixtures/monobank-en-usd.csv'), 'utf8'),
    );
    expect(usd.errors).toEqual([]);
    expect(usd.rows[0]).toMatchObject({
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: null,
      priceIn: { amountMinor: -1000, currency: 'USD' },
      balanceMinor: 9000,
      category: 'restaurants',
    });
    // The sign of the card amount decides money in: the exchange is income until it is matched.
    expect(usd.rows[1]).toMatchObject({
      amountUahMinor: null,
      priceIn: { amountMinor: 10_000, currency: 'USD' },
    });
  });

  it('keeps the hashes of UAH rows as they were, and gives card currency rows their own', () => {
    expect(rows[0].priceIn).toBeUndefined();
    const usdRow = {
      ...rows[0],
      amountUahMinor: null,
      priceIn: { amountMinor: -1, currency: 'USD' },
    };
    expect(rowHash('monobank', usdRow)).not.toBe(rowHash('monobank', rows[0]));
  });

  it('refuses a card currency that is not a currency code', () => {
    const bad = HEADER.replace('(UAH)', '(U5D)');
    expect(parseMonobankCsv(bad).errors[0].reason).toMatch(/not a Monobank/);
  });

  it('reads an operation amount in exponent notation, but never the card amount', () => {
    const line = (card: string, operation: string) =>
      `${HEADER}\n"14.11.2026 09:15:00","Villa","7011","${card}","${operation}","IDR","0.0025","—","—","100.00"`;
    const big = parseMonobankCsv(line('-16357.50', '-6.543e6'));
    expect(big.errors).toEqual([]);
    expect(big.rows[0]).toMatchObject({
      amount: { amountMinor: -654_300_000, currency: 'IDR' },
      amountUahMinor: -1_635_750,
    });
    expect(parseMonobankCsv(line('-1.6e4', '-6543000.00')).errors).toEqual([
      { line: 2, code: 'invalid-amount', reason: 'invalid amount' },
    ]);
  });

  it('handles an empty file', () => {
    expect(parseMonobankCsv('')).toEqual({
      rows: [],
      errors: [{ line: 1, code: 'empty-file', reason: 'empty file' }],
    });
  });
});
