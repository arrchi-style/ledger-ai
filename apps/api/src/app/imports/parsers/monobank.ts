import { isCurrencyCode } from '@ledger-ai/shared/models';
import { parseCsv } from './csv';
import { scientificToMinor, toMinor } from './decimal';
import { kyivLocalToUtcIso } from './kyiv-time';
import { categoryFor } from './mcc-category';
import { bestCheck, type HeaderCheck } from './header-check';
import type { ParseError, ParsedRow, ParseResult } from './parsed-row';

/**
 * Header names per statement language. The format is recognised by its header row, never by
 * column position: an export in another app language, or a new column, must not shift values
 * into the wrong fields. The card amount column carries the card's currency in its name
 * ("(UAH)", "(USD)", "(EUR)"), so it is matched by a pattern.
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
  uk: {
    date: 'Дата і час операції',
    description: 'Деталі операції',
    mcc: 'MCC',
    cardAmount: /^Сума в валюті картки,? \(([A-Z]{3})\)$/,
    amount: 'Сума в валюті операції',
    currency: 'Валюта',
    balance: 'Залишок після операції',
  },
} as const;

type Spec = (typeof HEADERS)[keyof typeof HEADERS];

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

/**
 * A header name as the specs spell it: trimmed, runs of spaces as one, and a Latin "i" next to
 * Cyrillic letters read as the Ukrainian "і" (exports have been seen to mix the two, as in
 * "Дата i час"; they look the same and the column must not be missed for it).
 */
export function headerName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(?<=[Ѐ-ӿ]\s*)i|i(?=\s*[Ѐ-ӿ])/g, 'і');
}

const required = (spec: Spec, cardAmount: string) => [
  spec.date,
  spec.description,
  spec.mcc,
  cardAmount,
  spec.amount,
  spec.currency,
  spec.balance,
];

/** Which Monobank columns the header lacks, for its best-fitting language. */
export function checkMonobankHeader(header: readonly string[]): HeaderCheck {
  const names = header.map(headerName);
  return bestCheck(
    names,
    Object.values(HEADERS).map((spec) =>
      // The card amount column counts as present in any currency.
      required(
        spec,
        names.find((n) => spec.cardAmount.test(n)) ?? spec.cardAmount.source,
      ),
    ),
  );
}

function findColumns(
  header: readonly string[],
): { columns: Columns; cardCurrency: string } | string {
  const names = header.map(headerName);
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
    if (!isCurrencyCode(cardCurrency)) return 'invalid card currency';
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
  const { columns: c, cardCurrency } = found;
  const uahCard = cardCurrency === 'UAH';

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
    // What left or reached the card, in the card's currency.
    const cardMinor = toMinor(fields[c.cardAmount]);
    // The operation amount may come in exponent notation ("-6.543e6" rupiah): shown as the
    // original only, so its rounding by the bank costs nothing. The card amount must be exact.
    const amountMinor =
      toMinor(fields[c.amount]) ?? scientificToMinor(fields[c.amount]);
    if (cardMinor == null || amountMinor == null) {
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
      // A USD or EUR card has no UAH amount in the file: the import prices the card amount at
      // the booking day's NBU rate (not the operation amount: a card in USD paying in IDR lost
      // dollars, whatever the merchant charged).
      amountUahMinor: uahCard ? cardMinor : null,
      ...(!uahCard && {
        priceIn: { amountMinor: cardMinor, currency: cardCurrency },
      }),
      balanceMinor,
      category: categoryFor(mcc, cardMinor),
    });
  }
  return { rows, errors };
}
