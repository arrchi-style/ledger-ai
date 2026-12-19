// Checks a real Binance P2P order history against the other statements before the matcher is
// written: which time zone the order times are in, whether the fiat that arrived equals the
// order's total, and how long after the order it arrived. Prints only counts, minute offsets and
// amount DIFFERENCES: never order numbers, amounts, dates, names or descriptions.
// Safe to paste back into a chat.
//
//   npx tsx --tsconfig tsconfig.base.json tools/p2p-check.ts <p2p.csv> <statements...> [--offset 480]
//
// Statements: the Binance transaction history and any Wise / Monobank exports, recognized by
// their header. --offset is the time zone the Binance and Wise files were exported in
// (default 480, UTC+8); Monobank gives Kyiv time and needs none.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { parseBinanceCsv } from '../apps/api/src/app/imports/parsers/binance';
import { parseBinanceP2pCsv } from '../apps/api/src/app/imports/parsers/binance-p2p';
import { detectSource } from '../apps/api/src/app/imports/parsers/detect-source';
import { parseMonobankCsv } from '../apps/api/src/app/imports/parsers/monobank';
import type { ParsedRow } from '../apps/api/src/app/imports/parsers/parsed-row';
import { rowHash } from '../apps/api/src/app/imports/parsers/row-hash';
import { parseWiseCsv } from '../apps/api/src/app/imports/parsers/wise';

const args = process.argv.slice(2);
const offsetAt = args.indexOf('--offset');
const utcOffsetMinutes = offsetAt === -1 ? 480 : Number(args[offsetAt + 1]);
const files = args.filter(
  (a, i) => !a.startsWith('--') && (offsetAt === -1 || i !== offsetAt + 1),
);
if (files.length < 2 || !Number.isInteger(utcOffsetMinutes)) {
  console.error(
    'Usage: tools/p2p-check.ts <p2p.csv> <statements...> [--offset 480]',
  );
  process.exit(1);
}
for (const file of files) {
  if (!existsSync(file) || !statSync(file).isFile()) {
    console.error(`Not a file: ${file}`);
    process.exit(1);
  }
}
const [p2pFile, ...statementFiles] = files;

const p2p = parseBinanceP2pCsv(readFileSync(p2pFile, 'utf8'), {
  utcOffsetMinutes,
});

// Every statement row, deduplicated the way the import does it: the USD Wise export twice (fees
// included and separate) must not count a credit twice.
const history = new Map<string, ParsedRow>(); // Binance, by key
const fiatRows = new Map<string, ParsedRow & { source: string }>();
const fileLines: string[] = [];
for (const file of statementFiles) {
  const text = readFileSync(file, 'utf8');
  const source = detectSource(text);
  if (source === 'binance') {
    const { rows, errors } = parseBinanceCsv(text, { utcOffsetMinutes });
    for (const r of rows) history.set(r.externalId ?? rowHash(source, r), r);
    fileLines.push(
      `  ${basename(file)}: binance, ${rows.length} rows, ${errors.length} errors`,
    );
  } else if (source === 'wise' || source === 'monobank') {
    const { rows, errors } =
      source === 'wise'
        ? parseWiseCsv(text, { utcOffsetMinutes })
        : parseMonobankCsv(text);
    for (const r of rows) fiatRows.set(rowHash(source, r), { ...r, source });
    fileLines.push(
      `  ${basename(file)}: ${source}, ${rows.length} rows, ${errors.length} errors`,
    );
  } else {
    fileLines.push(`  ${basename(file)}: not recognized, ignored`);
  }
}

const minutes = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000);
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const cents = (minor: number) => `${signed(minor / 100)}`;
const DAY = 24 * 60;

console.log(`P2P file:   ${basename(p2pFile)}`);
console.log(
  `time zone:  UTC${utcOffsetMinutes >= 0 ? '+' : ''}${utcOffsetMinutes / 60} (Binance and Wise files)`,
);
console.log(
  `orders:     ${p2p.orders.length} completed, ${p2p.skipped} skipped (not completed), ${p2p.errors.length} errors`,
);
for (const e of p2p.errors) console.log(`  line ${e.line}: ${e.reason}`);
console.log(`statements:`);
for (const l of fileLines) console.log(l);
console.log(`fiat rows:  ${fiatRows.size} (after dedup)`);
console.log('');
console.log(
  'Per order (oldest first). Δ = minutes after the order was created.',
);

const used = new Set<ParsedRow>();
const orders = [...p2p.orders].sort((a, b) =>
  a.orderedAt.localeCompare(b.orderedAt),
);
let inHistory = 0;
let exact = 0;
orders.forEach((o, i) => {
  const parts: string[] = [`#${i + 1} ${o.side} ${o.fiat.currency}`];

  // The coin side, in the transaction history.
  const h = history.get(`p2p:${o.orderNo}:${o.coin.currency}`);
  if (h) {
    inHistory++;
    const coinDiff = Math.abs(h.amount.amountMinor) - o.coin.amountMinor;
    parts.push(
      `history Δ ${signed(minutes(o.orderedAt, h.bookedAt))}, coins ${coinDiff === 0 ? '= quantity' : `quantity ${cents(coinDiff)}`}`,
    );
  } else {
    parts.push('history: not found');
  }

  // The fiat side: money in for a sale, money out for a purchase, within −1 … +3 days.
  const sign = o.side === 'sell' ? 1 : -1;
  const near = [...fiatRows.values()].filter((r) => {
    const d = minutes(o.orderedAt, r.bookedAt);
    return (
      !used.has(r) &&
      r.amount.currency === o.fiat.currency &&
      Math.sign(r.amount.amountMinor) === sign &&
      d >= -DAY &&
      d <= 3 * DAY
    );
  });
  const byTime = (a: ParsedRow, b: ParsedRow) =>
    Math.abs(minutes(o.orderedAt, a.bookedAt)) -
    Math.abs(minutes(o.orderedAt, b.bookedAt));
  const same = near
    .filter((r) => Math.abs(r.amount.amountMinor) === o.fiat.amountMinor)
    .sort(byTime);
  if (same.length > 0) {
    exact++;
    used.add(same[0]);
    parts.push(
      `fiat: ${same.length} with the exact total, nearest Δ ${signed(minutes(o.orderedAt, same[0].bookedAt))} (${same[0].source}, now ${same[0].isTransfer ? 'transfer' : same[0].category})`,
    );
  } else if (near.length > 0) {
    const closest = [...near].sort(
      (a, b) =>
        Math.abs(Math.abs(a.amount.amountMinor) - o.fiat.amountMinor) -
        Math.abs(Math.abs(b.amount.amountMinor) - o.fiat.amountMinor),
    )[0];
    parts.push(
      `fiat: no exact total among ${near.length}; closest differs by ${cents(Math.abs(closest.amount.amountMinor) - o.fiat.amountMinor)} at Δ ${signed(minutes(o.orderedAt, closest.bookedAt))} (${closest.source})`,
    );
  } else {
    parts.push(`fiat: nothing in ${o.fiat.currency} within −1…+3 days`);
  }
  console.log(parts.join('; '));
});
console.log('');
console.log(
  `summary:    in history ${inHistory}/${orders.length}; exact fiat match ${exact}/${orders.length}`,
);
