import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ParsedRow } from './parsed-row';
import { parseWiseCsv, readWiseRows, WISE_FEE_DESCRIPTION } from './wise';

// Synthetic statements, never real data: same columns and shape as the real export
// (checked with tools/csv-shape.mjs), both "fees included" and "fees shown separately".
const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const HEADER = fixture('wise-usd-fees-included.csv').split('\n')[0];
const COLUMNS = HEADER.split(',');

/** One statement line from named fields; the rest stay empty. */
function line(fields: Record<string, string>): string {
  return COLUMNS.map((c) => {
    const v = fields[c] ?? '';
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',');
}
const base = {
  'TransferWise ID': 'TRANSFER-900000001',
  Date: '14-11-2026',
  'Date Time': '14-11-2026 09:15:00.123',
  Amount: '-10.00',
  Currency: 'USD',
  Description: 'Sent money to Someone',
  'Running Balance': '90.00',
  'Total fees': '0.00',
  'Transaction Type': 'DEBIT',
  'Transaction Details Type': 'TRANSFER',
};
const csv = (...rows: Record<string, string>[]) =>
  [HEADER, ...rows.map((r) => line({ ...base, ...r }))].join('\n');

/** What the app stores and shows, without file-specific details (line, balance). */
const canonical = (rows: readonly ParsedRow[]) =>
  rows
    .map(
      ({
        externalId,
        bookedAt,
        description,
        amount,
        category,
        isTransfer,
      }) => ({
        externalId,
        bookedAt,
        description,
        amount,
        category,
        isTransfer,
      }),
    )
    .sort((a, b) => String(a.externalId).localeCompare(String(b.externalId)));

describe('parseWiseCsv', () => {
  it('reads times in the zone the user gives; the dedup keys do not change', () => {
    const text = fixture('wise-usd-fees-included.csv');
    const utc = parseWiseCsv(text).rows;
    const bali = parseWiseCsv(text, { utcOffsetMinutes: 480 }).rows;
    expect(bali).toHaveLength(utc.length);
    bali.forEach((row, i) => {
      // 10:00 in Bali is 02:00 UTC: eight hours earlier than the same digits read as UTC.
      expect(Date.parse(utc[i].bookedAt) - Date.parse(row.bookedAt)).toBe(
        8 * 3600_000,
      );
      expect(row.externalId).toBe(utc[i].externalId);
    });
  });

  it('splits a conversion into an own transfer and a fee that counts as spending', () => {
    const { rows, errors } = parseWiseCsv(
      fixture('wise-usd-fees-included.csv'),
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual({
      line: 2,
      bookedAt: '2026-12-05T23:59:59.999Z',
      description: 'Converted 50.00 USD to 825,500.00 IDR',
      mcc: null,
      amount: { amountMinor: -5_000, currency: 'USD' }, // -50.40 in the file, minus the 0.40 fee
      amountUahMinor: null, // priced at the NBU rate on import
      balanceMinor: 64_793,
      category: 'transfers',
      isTransfer: true,
      externalId: 'BALANCE-1000000003:USD:out',
    });
    expect(rows[1]).toEqual({
      line: 2,
      bookedAt: '2026-12-05T23:59:59.999Z',
      description: WISE_FEE_DESCRIPTION,
      mcc: null,
      amount: { amountMinor: -40, currency: 'USD' },
      amountUahMinor: null,
      balanceMinor: null,
      category: 'other',
      isTransfer: false,
      externalId: 'FEE-BALANCE-1000000003:USD:out',
    });
  });

  it.each(['usd', 'idr'])(
    'gives the same rows whether fees are included or shown separately (%s)',
    (currency) => {
      const included = parseWiseCsv(
        fixture(`wise-${currency}-fees-included.csv`),
      );
      const separate = parseWiseCsv(
        fixture(`wise-${currency}-fees-separate.csv`),
      );
      expect(included.errors).toEqual([]);
      expect(separate.errors).toEqual([]);
      expect(canonical(separate.rows)).toEqual(canonical(included.rows));
    },
  );

  it.each([
    'wise-usd-fees-included.csv',
    'wise-usd-fees-separate.csv',
    'wise-idr-fees-included.csv',
    'wise-idr-fees-separate.csv',
  ])('loses no money: the rows add up to the Amount column (%s)', (name) => {
    const text = fixture(name);
    const sum = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);
    const fileTotal = sum(readWiseRows(text).raw.map((r) => r.amountMinor));
    const rows = parseWiseCsv(text).rows;
    expect(sum(rows.map((r) => r.amount.amountMinor))).toBe(fileTotal);
  });

  it('reads IDR transfers: paying a person is spending, the converted money is a transfer', () => {
    const { rows } = parseWiseCsv(fixture('wise-idr-fees-included.csv'));
    const byId = new Map(rows.map((r) => [r.externalId, r]));
    expect(byId.get('TRANSFER-1000000012:IDR:out')).toMatchObject({
      description: 'Sent money to Kos Seminyak Indah, CV',
      amount: { amountMinor: -300_000_000, currency: 'IDR' },
      category: 'other',
      isTransfer: false,
    });
    expect(
      byId.get('FEE-TRANSFER-1000000012:IDR:out')?.amount.amountMinor,
    ).toBe(-1_200_000);
    // No fee, no fee row.
    expect(byId.has('FEE-TRANSFER-1000000013:IDR:out')).toBe(false);
    // The IDR side of a conversion: same Wise id as the USD side, told apart by the currency.
    expect(byId.get('BALANCE-1000000001:IDR:in')).toMatchObject({
      amount: { amountMinor: 165_000_000, currency: 'IDR' },
      category: 'transfers',
      isTransfer: true,
    });
    // A returned transfer: same Wise id as the payment, money in, its own row. "Total fees" on
    // it repeats the payment's fee, which was charged once: nothing is split off.
    // A rejected payment: Wise gave back the amount and the fee. All three rows are returned
    // (and so neutral); the money in shows what the payment was for, not "income".
    expect(byId.get('TRANSFER-1000000015:IDR:in')).toMatchObject({
      amount: { amountMinor: 75_950_000, currency: 'IDR' },
      category: 'other',
      isTransfer: true,
      returned: true,
    });
    expect(byId.get('TRANSFER-1000000015:IDR:out')).toMatchObject({
      amount: { amountMinor: -75_000_000, currency: 'IDR' },
      category: 'other',
      isTransfer: true,
      returned: true,
    });
    expect(byId.get('FEE-TRANSFER-1000000015:IDR:out')).toMatchObject({
      amount: { amountMinor: -950_000, currency: 'IDR' },
      category: 'other',
      isTransfer: true,
      returned: true,
    });
    expect(byId.has('FEE-TRANSFER-1000000015:IDR:in')).toBe(false);
    expect(rows).toHaveLength(9 + 4);
    expect(new Set(rows.map((r) => r.externalId)).size).toBe(rows.length);
  });

  it.each([
    ['without the fee', '500.00', false],
    ['with the fee refunded too', '510.00', true],
  ])('neutralizes a transfer returned %s', (_, back, feeRefunded) => {
    const out = {
      'TransferWise ID': 'TRANSFER-7',
      Currency: 'IDR',
      Amount: '-510.00',
      'Total fees': '10.00',
    };
    const { rows } = parseWiseCsv(
      csv({ ...out, Amount: back, 'Transaction Type': 'CREDIT' }, out, {
        'TransferWise ID': 'TRANSFER-8',
        Currency: 'IDR',
      }),
    );
    expect(
      rows.map((r) => [
        r.externalId,
        r.amount.amountMinor,
        r.isTransfer,
        r.returned ?? false,
      ]),
    ).toEqual([
      ['TRANSFER-7:IDR:in', Number(back.replace('.', '')), true, true],
      ['TRANSFER-7:IDR:out', -50_000, true, true],
      ['FEE-TRANSFER-7:IDR:out', -1_000, feeRefunded, feeRefunded],
      // An unrelated payment is untouched.
      ['TRANSFER-8:IDR:out', -1_000, false, false],
    ]);
    // The money back takes the payment's category, not "income".
    expect(rows[0].category).toBe(rows[1].category);
  });

  it('drops the fee note the "separately" export adds to descriptions', () => {
    const { rows } = parseWiseCsv(
      csv(
        { Description: 'Sent money to Made (fee: 9,500.00 IDR)' },
        {
          Description: 'Converted 50.00 USD to 825,500.00 IDR (fee: 0.40 USD)',
        },
        // Only that exact ending: other brackets stay.
        { Description: 'Sent money to Warung (Ubud)' },
      ),
    );
    expect(rows.map((r) => r.description)).toEqual([
      'Sent money to Made',
      'Converted 50.00 USD to 825,500.00 IDR',
      'Sent money to Warung (Ubud)',
    ]);
  });

  it('classifies money in, top-ups and card payments', () => {
    const { rows } = parseWiseCsv(
      csv(
        {
          'TransferWise ID': 'TRANSFER-1',
          Amount: '25.00',
          'Transaction Type': 'CREDIT',
        },
        {
          'TransferWise ID': 'BALANCE-2',
          Amount: '500.00',
          'Transaction Type': 'CREDIT',
          'Transaction Details Type': 'MONEY_ADDED',
        },
        {
          'TransferWise ID': 'CARD-3',
          Description: 'Card transaction of 4.50 USD issued by Kopi Kenangan',
          Merchant: 'Kopi Kenangan',
          'Transaction Details Type': 'CARD',
        },
      ),
    );
    expect(rows.map((r) => [r.category, r.isTransfer, r.description])).toEqual([
      ['income', false, 'Sent money to Someone'],
      ['transfers', true, 'Sent money to Someone'],
      ['other', false, 'Kopi Kenangan'],
    ]);
  });

  it('gives UAH rows their UAH amount directly', () => {
    const { rows } = parseWiseCsv(
      csv({ Currency: 'UAH', Amount: '-10.50', 'Total fees': '0.50' }),
    );
    expect(rows.map((r) => r.amountUahMinor)).toEqual([-1_000, -50]);
  });

  it('reports a bad line by number and still reads the others', () => {
    const { rows, errors } = parseWiseCsv(
      csv(
        { 'Date Time': '31-02-2026 10:00:00.000' },
        { Amount: 'ten' },
        { 'TransferWise ID': '' },
        { 'Total fees': '-1.00' },
        { Currency: 'usd' },
        {},
      ),
    );
    expect(errors).toEqual([
      { line: 2, code: 'invalid-date', reason: 'invalid date' },
      { line: 3, code: 'invalid-amount', reason: 'invalid amount' },
      {
        line: 4,
        code: 'invalid-transfer-id',
        reason: 'invalid TransferWise ID',
      },
      { line: 5, code: 'invalid-fee', reason: 'invalid fee' },
      { line: 6, code: 'invalid-currency', reason: 'invalid currency' },
    ]);
    expect(rows).toHaveLength(1);
  });

  it('refuses a file that is not a Wise statement', () => {
    expect(parseWiseCsv(fixture('monobank-en.csv'))).toEqual({
      rows: [],
      errors: [
        {
          line: 1,
          code: 'not-a-header',
          params: { format: 'wise' },
          reason: 'not a Wise statement header',
        },
      ],
    });
    expect(parseWiseCsv('').errors).toEqual([
      { line: 1, code: 'empty-file', reason: 'empty file' },
    ]);
  });
});
