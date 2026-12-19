// Runs the Wise parser over real statements and prints only counts and Wise's own codes
// (DEBIT, CONVERSION, id patterns with every digit masked): never descriptions, names,
// amounts, dates or balances. Safe to paste back into a chat.
//
//   npx tsx --tsconfig tsconfig.base.json tools/wise-check.ts <statement.csv> [<same period, other fee style>.csv]
//
// With two files (the same balance and period, exported with fees included and with fees shown
// separately) it also checks that both become exactly the same rows.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { parseCsv } from '../apps/api/src/app/imports/parsers/csv';
import type { ParsedRow } from '../apps/api/src/app/imports/parsers/parsed-row';
import { rowHash } from '../apps/api/src/app/imports/parsers/row-hash';
import {
  parseWiseCsv,
  readWiseRows,
} from '../apps/api/src/app/imports/parsers/wise';

const files = process.argv.slice(2);
if (files.length === 0 || files.length > 2) {
  console.error('Usage: tools/wise-check.ts <statement.csv> [<other.csv>]');
  process.exit(1);
}
for (const file of files) {
  if (!existsSync(file) || !statSync(file).isFile()) {
    console.error(`Not a file: ${file}`);
    process.exit(1);
  }
}

const count = (values: string[]) =>
  [
    ...values.reduce(
      (m, v) => m.set(v, (m.get(v) ?? 0) + 1),
      new Map<string, number>(),
    ),
  ]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ') || '—';

/** A Wise code is printed as is; anything else (free text) only as "(other)". */
const code = (v: string) => (/^[A-Z_]{1,30}$/.test(v) ? v : '(other)');
/** "FEE-TRANSFER-1234567890" → "FEE-TRANSFER-#10": the kind of id, never the id. */
const idPattern = (id: string) =>
  id.replace(/\d+/g, (d) => `#${d.length}`).replace(/[^A-Z_#\d-]/g, '?');

/** Wise id → Transaction Details Type, from every file read: decides what is safe to show. */
const detailsTypes = new Map<string, string>();

function check(file: string): ParsedRow[] {
  const text = readFileSync(file, 'utf8');
  const { raw, errors: readErrors } = readWiseRows(text);
  const { rows, errors } = parseWiseCsv(text);
  for (const r of raw) detailsTypes.set(r.id, r.detailsType);

  // Columns the parser does not use, read here only to compare them.
  const [header, ...records] = parseCsv(text);
  const col = (name: string) => header?.fields.indexOf(name) ?? -1;
  const [iDate, iDateTime, iType, iDetails] = [
    'Date',
    'Date Time',
    'Transaction Type',
    'Transaction Details Type',
  ].map(col);
  const field = (fields: readonly string[], i: number) =>
    i === -1 ? '' : (fields[i] ?? '').trim();
  const dateMismatch = records.filter(
    (r) => field(r.fields, iDate) !== field(r.fields, iDateTime).slice(0, 10),
  ).length;
  const firsts = records.map((r) =>
    Number(field(r.fields, iDateTime).slice(0, 2)),
  );
  const seconds = records.map((r) =>
    Number(field(r.fields, iDateTime).slice(3, 5)),
  );

  // Running balance: does each row's balance follow from the next one (file is newest first)?
  let chainNewestFirst = 0;
  let chainOldestFirst = 0;
  for (let i = 0; i + 1 < raw.length; i++) {
    if (raw[i].balanceMinor === raw[i + 1].balanceMinor + raw[i].amountMinor)
      chainNewestFirst++;
    if (
      raw[i + 1].balanceMinor ===
      raw[i].balanceMinor + raw[i + 1].amountMinor
    )
      chainOldestFirst++;
  }

  const ids = new Set(raw.map((r) => r.id));
  const feeRows = raw.filter((r) => r.id.startsWith('FEE-'));
  const withFee = raw.filter((r) => !r.id.startsWith('FEE-') && r.feeMinor > 0);
  const split = withFee.filter(
    (r) => r.amountMinor < 0 && !ids.has(`FEE-${r.id}`),
  );
  const hashes = rows.map((r) => rowHash('wise', r));

  console.log(`file:           ${basename(file)}`);
  console.log(
    `read:           ${raw.length} rows, ${readErrors.length} errors`,
  );
  for (const e of errors) console.log(`  line ${e.line}: ${e.reason}`);
  console.log(`id patterns:    ${count(raw.map((r) => idPattern(r.id)))}`);
  console.log(
    `types:          ${count(records.map((r) => `${code(field(r.fields, iType))}/${code(field(r.fields, iDetails))}`))}`,
  );
  console.log(
    `date order:     first part ≤ ${Math.max(...firsts)}, second part ≤ ${Math.max(...seconds)} (dd-mm expects ≤ 31, ≤ 12)`,
  );
  console.log(`Date ≠ Date Time day: ${dateMismatch} rows`);
  console.log(
    `balance chain:  ${chainNewestFirst}/${raw.length - 1} newest-first, ${chainOldestFirst}/${raw.length - 1} oldest-first`,
  );
  console.log(
    `fee rows:       ${feeRows.length} in the file, ${feeRows.filter((r) => ids.has(r.id.slice(4))).length} of them next to their operation`,
  );
  console.log(
    `fees in rows:   ${withFee.length} rows with Total fees > 0; ${split.length} split off by the parser, ${withFee.filter((r) => r.amountMinor > 0).length} money in (kept whole)`,
  );
  // The same id twice: a payment and money coming back under the same id (a returned transfer?).
  const byId = new Map<string, typeof raw>();
  for (const r of raw) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  const repeated = [...byId.values()].filter((group) => group.length > 1);
  console.log(
    `same id twice:  ${repeated.length} ids (${count(repeated.map((g) => g.map((r) => (r.amountMinor < 0 ? 'out' : 'in')).join('+')))})`,
  );
  for (const group of repeated) {
    const out = group.find((r) => r.amountMinor < 0);
    const back = group.find((r) => r.amountMinor > 0);
    if (!out || !back) continue;
    const sent = -out.amountMinor; // as in the file: with the fee when fees are included
    const fee = Math.max(out.feeMinor, back.feeMinor);
    const kind =
      back.amountMinor === sent
        ? 'the whole amount as in this file'
        : back.amountMinor === sent - fee
          ? 'the amount without the fee'
          : back.amountMinor === sent + fee
            ? 'the amount plus the fee'
            : 'a different amount';
    console.log(
      `  money back = ${kind}; fee on the in row: ${back.feeMinor > 0 ? 'yes' : 'no'}; in row ${back.line > out.line ? 'below' : 'above'} the out row`,
    );
  }
  console.log(`parsed:         ${rows.length} rows`);
  console.log(`categories:     ${count(rows.map((r) => r.category))}`);
  console.log(`own transfers:  ${rows.filter((r) => r.isTransfer).length}`);
  console.log(`currencies:     ${count(rows.map((r) => r.amount.currency))}`);
  console.log(`dup hashes:     ${hashes.length - new Set(hashes).size}`);
  console.log('');
  return [...rows];
}

const parsed = files.map(check);
if (parsed.length === 2) {
  const [a, b] = parsed.map(
    (rows) => new Map(rows.map((r) => [r.externalId ?? '', r])),
  );
  const shared = [...a.keys()].filter((id) => b.has(id));
  /** Which kind of row differs: fee rows or operations, by Wise type; never the values. */
  const wiseId = (key: string) => key.split(':')[0];
  /** Conversion rows only by Wise's own type: an own-transfer flag also covers a returned payment. */
  const isConversion = (key: string) =>
    detailsTypes.get(wiseId(key)) === 'CONVERSION';
  const kind = (id: string) => {
    const r = a.get(id) as ParsedRow;
    if (id.startsWith('FEE-')) return 'fee';
    return `${isConversion(id) ? 'conversion' : 'operation'} ${r.amount.amountMinor < 0 ? 'out' : 'in'}`;
  };
  /**
   * Conversion and fee descriptions hold no names (checked by Wise type, never by our own flags):
   * shown with every digit masked, plus how the
   * first number in the text relates to the row (the masks alone look the same for 50.40 and 50.00).
   */
  const masked = (id: string, rows: Map<string, ParsedRow>) => {
    const r = rows.get(id) as ParsedRow;
    // Anything but a conversion or a fee may name a person or a shop: never printed.
    if (!id.startsWith('FEE-') && !isConversion(id)) return '(text)';
    const number = /\d[\d,]*\.\d{2}/.exec(r.description)?.[0];
    const minor = number
      ? Math.round(Number(number.replace(/,/g, '')) * 100)
      : NaN;
    const amount = Math.abs(r.amount.amountMinor);
    const fee = -(
      (rows.get(`FEE-${id}`) as ParsedRow | undefined)?.amount.amountMinor ?? 0
    );
    const relation = Number.isNaN(minor)
      ? 'no number'
      : minor === amount
        ? 'number = amount'
        : minor === amount + fee
          ? 'number = amount + fee'
          : 'number = something else';
    return `"${r.description.replace(/\d/g, '#')}" (${relation})`;
  };
  const report = (
    label: string,
    pick: (r: ParsedRow) => unknown,
    detail?: (id: string) => string,
  ) => {
    const ids = shared.filter(
      (id) => pick(a.get(id) as ParsedRow) !== pick(b.get(id) as ParsedRow),
    );
    console.log(
      `  ${label.padEnd(20)} ${ids.length}${ids.length ? ` (${count(ids.map(kind))})` : ''}`,
    );
    if (detail)
      for (const d of [...new Set(ids.map(detail))]) console.log(`      ${d}`);
  };
  console.log('comparing the two files:');
  console.log(`  same ids:     ${shared.length}`);
  console.log(`  only in 1st:  ${a.size - shared.length}`);
  console.log(`  only in 2nd:  ${b.size - shared.length}`);
  report('amount differs:', (r) => r.amount.amountMinor);
  report(
    'time differs:',
    (r) => r.bookedAt,
    (id) => {
      const ms =
        Date.parse((b.get(id) as ParsedRow).bookedAt) -
        Date.parse((a.get(id) as ParsedRow).bookedAt);
      return `${kind(id)}: 2nd is ${ms >= 0 ? '+' : ''}${ms / 1000} s`;
    },
  );
  report(
    'description differs:',
    (r) => r.description,
    (id) => `${kind(id)}: ${masked(id, a)} vs ${masked(id, b)}`,
  );
  report('category differs:', (r) => r.category);
}
