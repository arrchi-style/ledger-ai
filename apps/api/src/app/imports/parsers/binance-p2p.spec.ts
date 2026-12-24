import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBinanceP2pCsv } from './binance-p2p';

// Synthetic export, never real data: same shape as the real one (BOM, CRLF, Ukrainian headers,
// statuses "Completed" / "System cancelled"), checked with tools/csv-shape.mjs. Its order
// numbers are the P2P rows of fixtures/binance-uk.csv.
const fixture = readFileSync(
  join(__dirname, 'fixtures/binance-p2p-uk.csv'),
  'utf8',
);
const [header, firstLine] = fixture.split('\r\n');
const UTC8 = { utcOffsetMinutes: 480 };

/** The fixture's first order with some fields replaced. */
const withFields = (changes: Record<number, string>) => {
  const fields = firstLine.split(',');
  for (const [i, v] of Object.entries(changes)) fields[Number(i)] = `"${v}"`;
  return `${header}\r\n${fields.join(',')}\r\n`;
};

describe('parseBinanceP2pCsv', () => {
  it('keeps completed orders and counts the cancelled one as skipped', () => {
    const { orders, skipped, errors } = parseBinanceP2pCsv(fixture, UTC8);
    expect(errors).toEqual([]);
    expect(skipped).toBe(1);
    expect(orders).toHaveLength(6);
    expect(orders.filter((o) => o.side === 'sell')).toHaveLength(4);
    expect(orders.filter((o) => o.side === 'buy')).toHaveLength(2);
  });

  it('reads the fiat side, the coins and the creation time in UTC', () => {
    const { orders } = parseBinanceP2pCsv(fixture, UTC8);
    expect(orders[0]).toEqual({
      line: 2,
      orderNo: '22811000000000000006',
      side: 'sell',
      coin: { amountMinor: 41000, currency: 'USDT' },
      fiat: { amountMinor: 40600, currency: 'USD' },
      orderedAt: '2026-12-16T03:48:30.000Z', // 11:48:30 at UTC+8
    });
    expect(orders.find((o) => o.side === 'buy')?.fiat).toEqual({
      amountMinor: 420000,
      currency: 'UAH',
    });
  });

  it('never stores the counterparty', () => {
    const { orders } = parseBinanceP2pCsv(fixture, UTC8);
    expect(JSON.stringify(orders)).not.toContain('SunnyTrader88');
  });

  it.each([
    [{ 0: '12ab' }, 'invalid order number'],
    [{ 1: 'Swap' }, 'unsupported order type'],
    [{ 3: 'usd' }, 'invalid fiat currency'],
    [{ 4: '-406' }, 'invalid amount'],
    [{ 4: '0' }, 'invalid amount'],
    [{ 12: '2026-02-30 10:00:00' }, 'invalid date'],
  ])('rejects a bad line: %o → %s', (changes, reason) => {
    const { orders, errors } = parseBinanceP2pCsv(withFields(changes));
    expect(orders).toEqual([]);
    expect(errors).toMatchObject([{ line: 2, reason }]);
  });

  it('rejects an order number seen twice', () => {
    const { orders, errors } = parseBinanceP2pCsv(
      `${header}\r\n${firstLine}\r\n${firstLine}\r\n`,
    );
    expect(orders).toHaveLength(1);
    expect(errors).toEqual([
      {
        line: 3,
        code: 'duplicate-order-number',
        reason: 'order number repeats an earlier line',
      },
    ]);
  });

  it('refuses a file that is not a P2P order history', () => {
    expect(parseBinanceP2pCsv('"Час","Акаунт"\r\n').errors).toEqual([
      {
        line: 1,
        code: 'not-a-header',
        params: { format: 'binance-p2p' },
        reason: 'not a Binance P2P order history header',
      },
    ]);
  });
});
