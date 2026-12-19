import { isCurrencyCode } from '@ledger-ai/shared/models';
import { parseCsv } from './csv';
import { toMinor } from './decimal';
import { kyivLocalToUtcIso } from './kyiv-time';
import { categoryFor } from './mcc-category';
import { bestCheck, type HeaderCheck } from './header-check';
import type { ParseError, ParsedRow, ParseResult } from './parsed-row';

/**
 * Header names per statement language. The format is recognised by its header row, never by
 * column position: an export in another app language, or a new column, must not shift values
 * into the wrong fields. Only the English export is known so far; the Ukrainian one is added
 * once its shape is checked with tools/csv-shape.mjs.
 */
const HEADERS = {
  en: {
    date: 'Date and time',
    description: 'Description',
    mcc: 'MCC',
    cardAmount: /^Card currency amount, \(([A-Z]{3})\)$/,
    amount: 'Operation amount',
    currency: 'Operation currency',
    balance: 'Balance',
  },
} as const;

type Columns = Record<
  | 'date'
  | 'description'
  | 'mcc'
  | 'cardAmount'
  | 'amount'
  | 'currency'
  | 'balance',
  number
>;

/** Which Monobank columns the header lacks, for its best-fitting language. */
export function checkMonobankHeader(header: readonly string[]): HeaderCheck {
  const names = header.map((h) => h.trim());
  // The card amount column carries the card's currency in its name: matched by pattern.
  const withCardAmount = names.some((n) =>
    Object.values(HEADERS).some((spec) => spec.cardAmount.test(n)),
  )
    ? [...names, 'Card currency amount, (UAH)']
    : names;
  return bestCheck(
    withCardAmount,
    Object.values(HEADERS).map((spec) => [
      spec.date,
      spec.description,
      spec.mcc,
      'Card currency amount, (UAH)',
      spec.amount,
      spec.currency,
      spec.balance,
    ]),
  );
}

function findColumns(
  header: readonly string[],
): { columns: Columns; cardCurrency: string } | string {
  const names = header.map((h) => h.trim());
  for (const spec of Object.values(HEADERS)) {
    const index = (name: string) => names.indexOf(name);
    const cardAmount = names.findIndex((n) => spec.cardAmount.test(n));
    const columns: Columns = {
      date: index(spec.date),
      description: index(spec.description),
      mcc: index(spec.mcc),
      cardAmount,
      amount: index(spec.amount),
      currency: index(spec.currency),
      balance: index(spec.balance),
    };
    if (Object.values(columns).some((i) => i === -1)) continue;
    const cardCurrency = spec.cardAmount.exec(names[cardAmount])?.[1] ?? '';
    // A USD or EUR card has no UAH amount in the file: it needs NBU rates, not built yet.
    if (cardCurrency !== 'UAH')
      return 'only UAH card statements are supported for now';
    return { columns, cardCurrency };
  }
  return 'not a Monobank statement header (or an unsupported language)';
}

/**
 * Monobank card statement (CSV export from the app) → normalized rows.
 * A pure function: no I/O, no database, so every edge case is a cheap unit test.
 * Rows that cannot be read become errors with a line number; the rest still parse.
 */
export function parseMonobankCsv(text: string): ParseResult {
  const [header, ...records] = parseCsv(text);
  if (!header) return { rows: [], errors: [{ line: 1, reason: 'empty file' }] };

  const found = findColumns(header.fields);
  if (typeof found === 'string')
    return { rows: [], errors: [{ line: header.line, reason: found }] };
  const { columns: c } = found;

  const rows: ParsedRow[] = [];
  const errors: ParseError[] = [];
  for (const { line, fields } of records) {
    const fail = (reason: string) => errors.push({ line, reason });
    if (fields.length !== header.fields.length) {
      fail(`expected ${header.fields.length} columns, got ${fields.length}`);
      continue;
    }

    const bookedAt = kyivLocalToUtcIso(fields[c.date]);
    if (!bookedAt) {
      fail('invalid date');
      continue;
    }
    const amountUahMinor = toMinor(fields[c.cardAmount]);
    const amountMinor = toMinor(fields[c.amount]);
    if (amountUahMinor == null || amountMinor == null) {
      fail('invalid amount');
      continue;
    }
    const currency = fields[c.currency].trim();
    if (!isCurrencyCode(currency)) {
      fail('invalid currency');
      continue;
    }
    const mccRaw = fields[c.mcc].trim();
    const mcc = /^\d{4}$/.test(mccRaw) ? Number(mccRaw) : null;
    if (mccRaw !== '' && mcc === null) {
      fail('invalid MCC');
      continue;
    }
    const balanceMinor = toMinor(fields[c.balance]);
    if (balanceMinor === undefined) {
      fail('invalid balance');
      continue;
    }

    rows.push({
      line,
      bookedAt,
      description: fields[c.description].trim(),
      mcc,
      amount: { amountMinor, currency },
      amountUahMinor,
      balanceMinor,
      category: categoryFor(mcc, amountUahMinor),
    });
  }
  return { rows, errors };
}
