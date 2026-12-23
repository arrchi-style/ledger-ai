import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBinanceCsv } from './binance';

// Synthetic statement, never real data: same shape as the real export (BOM, CRLF, Ukrainian
// headers, the same operations), checked with tools/csv-shape.mjs.
const fixture = readFileSync(
  join(__dirname, 'fixtures/binance-uk.csv'),
  'utf8',
);
const header = fixture.split('\r\n')[0];
const UTC8 = { utcOffsetMinutes: 480 };

const line = (
  time: string,
  account: string,
  operation: string,
  change: string,
  remark = '',
) =>
  ['100000001', time, account, operation, 'USDT', change, remark]
    .map((v) => `"${v}"`)
    .join(',');

describe('parseBinanceCsv', () => {
  it('keeps deposits and P2P trades, leaves out moves between own wallets', () => {
    const { rows, errors } = parseBinanceCsv(fixture, UTC8);
    expect(errors).toEqual([]);
    // 27 lines: 7 deposits + 6 P2P kept, 14 Spot ↔ Funding moves dropped.
    expect(rows).toHaveLength(13);
    expect(
      rows.filter((r) => r.description === 'Binance deposit'),
    ).toHaveLength(7);
    expect(
      rows.filter((r) => r.description.startsWith('Binance P2P')),
    ).toHaveLength(6);
  });

  it('reads a P2P sale as an own transfer keyed by its order number', () => {
    const { rows } = parseBinanceCsv(fixture, UTC8);
    expect(rows[0]).toEqual({
      line: 2,
      bookedAt: '2026-12-16T04:00:00.000Z', // 12:00 in UTC+8
      description: 'Binance P2P sell',
      category: 'transfers',
      isTransfer: true,
      mcc: null,
      amount: { amountMinor: -41_000, currency: 'USDT' },
      amountUahMinor: null,
      balanceMinor: null,
      externalId: 'p2p:22811000000000000006:USDT',
    });
    expect(rows.find((r) => r.amount.amountMinor === 15_050)).toMatchObject({
      description: 'Binance P2P buy',
      isTransfer: true,
    });
  });

  it('reads a deposit as income', () => {
    const { rows } = parseBinanceCsv(fixture, UTC8);
    expect(rows.find((r) => r.amount.amountMinor === 64_025)).toMatchObject({
      description: 'Binance deposit',
      category: 'income',
      isTransfer: false,
      bookedAt: '2026-11-20T03:11:11.000Z',
    });
  });

  it('tells two identical deposits in the same second apart', () => {
    const twins = parseBinanceCsv(fixture, UTC8).rows.filter(
      (r) => r.amount.amountMinor === 80_000,
    );
    expect(twins).toHaveLength(2);
    expect(new Set(twins.map((r) => r.externalId)).size).toBe(2);
  });

  it('gives the same moment and key whatever time zone the file was exported in', () => {
    const inBali = parseBinanceCsv(
      [header, line('2026-11-10 15:59:59', 'Spot', 'Deposit', '800')].join(
        '\r\n',
      ),
      UTC8,
    );
    const inKyiv = parseBinanceCsv(
      [header, line('2026-11-10 09:59:59', 'Spot', 'Deposit', '800')].join(
        '\r\n',
      ),
      { utcOffsetMinutes: 120 },
    );
    expect(inBali.rows[0].bookedAt).toBe('2026-11-10T07:59:59.000Z');
    expect(inKyiv.rows[0]).toEqual(inBali.rows[0]);
  });

  it('rounds crypto amounts to cents', () => {
    const { rows } = parseBinanceCsv(
      [
        header,
        line('2026-11-10 10:00:00', 'Spot', 'Deposit', '12.345678'),
      ].join('\r\n'),
    );
    expect(rows[0].amount.amountMinor).toBe(1_235);
  });

  it('reports what it does not understand instead of guessing', () => {
    const { rows, errors } = parseBinanceCsv(
      [
        header,
        line('2026-11-10 10:00:00', 'Spot', 'Withdraw', '-10'),
        line('2026-02-30 10:00:00', 'Spot', 'Deposit', '10'),
        line('2026-11-10 10:00:00', 'Spot', 'Deposit', 'ten'),
        line('2026-11-10 10:00:00', 'Spot', 'Deposit', '0.001'),
        line('2026-11-10 10:00:00', 'Spot', 'Deposit', '10'),
      ].join('\r\n'),
    );
    expect(errors).toEqual([
      {
        line: 2,
        code: 'unsupported-operation',
        reason: 'unsupported Binance operation',
      },
      { line: 3, code: 'invalid-date', reason: 'invalid date' },
      { line: 4, code: 'invalid-amount', reason: 'invalid amount' },
      { line: 5, code: 'amount-too-small', reason: 'amount below 0.01' },
    ]);
    expect(rows).toHaveLength(1);
  });

  it('also reads the English export', () => {
    const english =
      '"User_ID","UTC_Time","Account","Operation","Coin","Change","Remark"\n' +
      line('2026-11-10 10:00:00', 'Spot', 'Deposit', '10');
    expect(parseBinanceCsv(english).rows).toHaveLength(1);
  });

  it('refuses a file that is not a Binance statement', () => {
    expect(parseBinanceCsv('a,b\n1,2').errors).toEqual([
      {
        line: 1,
        code: 'not-a-header',
        params: { format: 'binance' },
        reason: 'not a Binance transaction history header',
      },
    ]);
  });
});
