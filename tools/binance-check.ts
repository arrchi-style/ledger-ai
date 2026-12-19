// Runs the Binance parser over a real transaction history export and prints only counts and
// Binance's own operation names: never amounts, times, order numbers or the user id.
// Safe to paste back into a chat.
//
//   npx tsx --tsconfig tsconfig.base.json tools/binance-check.ts ~/ledger-private/<file>.csv [utc offset in minutes, e.g. 480]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { parseBinanceCsv } from '../apps/api/src/app/imports/parsers/binance';
import { parseCsv } from '../apps/api/src/app/imports/parsers/csv';
import { toMinorRounded } from '../apps/api/src/app/imports/parsers/decimal';
import { rowHash } from '../apps/api/src/app/imports/parsers/row-hash';

const [file, offsetArg = '480'] = process.argv.slice(2);
if (!file || !existsSync(file) || !statSync(file).isFile()) {
  console.error(
    file
      ? `Not a file: ${file}`
      : 'Usage: tools/binance-check.ts <statement.csv> [utc offset minutes]',
  );
  process.exit(1);
}
const utcOffsetMinutes = Number(offsetArg);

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

const text = readFileSync(file, 'utf8');
const { rows, errors } = parseBinanceCsv(text, { utcOffsetMinutes });

// The dropped Spot ↔ Funding moves: safe to drop only if each moment's moves sum to zero.
const [header, ...records] = parseCsv(text);
const col = (...names: string[]) =>
  header?.fields.findIndex((h) => names.includes(h.trim())) ?? -1;
const [iTime, iOperation, iChange, iRemark] = [
  col('Час', 'UTC_Time'),
  col('Операція', 'Operation'),
  col('Змінити', 'Change'),
  col('Примітка', 'Remark'),
];
const operation = (r: { fields: readonly string[] }) =>
  (r.fields[iOperation] ?? '').trim();
const internal = records.filter((r) => /^Transfer /.test(operation(r)));
// Pair each −X with a +X within a minute: the two halves of one move can be a second apart.
const parseTime = (raw: string) =>
  Date.parse(`${raw.trim().replace(' ', 'T')}Z`);
const legs = internal.map((r) => ({
  at: parseTime(r.fields[iTime] ?? ''),
  minor: toMinorRounded(r.fields[iChange] ?? '') ?? NaN,
  paired: false,
}));
let pairs = 0;
for (const out of legs.filter((l) => l.minor < 0)) {
  const back = legs.find(
    (l) =>
      !l.paired && l.minor === -out.minor && Math.abs(l.at - out.at) <= 60_000,
  );
  if (back) {
    back.paired = true;
    out.paired = true;
    pairs++;
  }
}
const unpaired = legs.filter((l) => !l.paired);
const p2p = records.filter((r) => operation(r) === 'P2P Trading');
const hashes = rows.map((r) => rowHash('binance', r));

console.log(`file:            ${basename(file)}`);
console.log(
  `time zone:       UTC${utcOffsetMinutes >= 0 ? '+' : ''}${utcOffsetMinutes / 60}`,
);
console.log(`lines:           ${records.length}`);
console.log(
  `operations:      ${count(records.map((r) => (/^[A-Za-z0-9 ]{1,40}$/.test(operation(r)) ? operation(r) : '(other)')))}`,
);
console.log(
  `own wallet moves: ${internal.length} lines dropped; pairs (−X and +X within a minute): ${pairs}; unpaired lines: ${unpaired.length} (${unpaired.filter((l) => l.minor > 0).length} in, ${unpaired.filter((l) => l.minor < 0).length} out)`,
);
console.log(
  `P2P lines:       ${p2p.length}, with an order number: ${p2p.filter((r) => /^\d{6,30}$/.test((r.fields[iRemark] ?? '').trim())).length}; buys ${rows.filter((r) => r.description === 'Binance P2P buy').length}, sells ${rows.filter((r) => r.description === 'Binance P2P sell').length}`,
);
console.log(`parsed:          ${rows.length} rows, ${errors.length} errors`);
for (const e of errors) console.log(`  line ${e.line}: ${e.reason}`);
console.log(`categories:      ${count(rows.map((r) => r.category))}`);
console.log(`coins:           ${count(rows.map((r) => r.amount.currency))}`);
console.log(`dup hashes:      ${hashes.length - new Set(hashes).size}`);
