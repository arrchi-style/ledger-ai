// Runs the Monobank parser over a real statement and prints only counts: never descriptions,
// amounts, dates or balances. Safe to paste back into a chat.
//
//   npx tsx --tsconfig tsconfig.base.json tools/monobank-check.ts ~/ledger-private/<file>.csv
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { parseMonobankCsv } from '../apps/api/src/app/imports/parsers/monobank';
import { rowHash } from '../apps/api/src/app/imports/parsers/row-hash';

const file = process.argv[2];
if (!file || !existsSync(file) || !statSync(file).isFile()) {
  console.error(
    file
      ? `Not a file: ${file}`
      : 'Usage: tools/monobank-check.ts <statement.csv>',
  );
  process.exit(1);
}

const { rows, errors } = parseMonobankCsv(readFileSync(file, 'utf8'));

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

const hashes = rows.map((r) => rowHash('monobank', r));
// MCC codes are merchant types (5411 = grocery), not personal data: listing them helps fill the table.
const otherMccs = rows
  .filter((r) => r.category === 'other' && r.mcc !== null)
  .map((r) => String(r.mcc));

console.log(`file:        ${basename(file)}`);
console.log(`rows:        ${rows.length} parsed, ${errors.length} errors`);
for (const e of errors) console.log(`  line ${e.line}: ${e.reason}`);
console.log(`currencies:  ${count(rows.map((r) => r.amount.currency))}`);
console.log(`categories:  ${count(rows.map((r) => r.category))}`);
console.log(`no MCC:      ${rows.filter((r) => r.mcc === null).length}`);
console.log(`MCC → other: ${count(otherMccs)}`);
console.log(
  `money in:    ${rows.filter((r) => (r.amountUahMinor ?? 0) > 0).length} rows`,
);
console.log(`dup hashes:  ${hashes.length - new Set(hashes).size}`);
