// Runs the Monobank parser over several card statements (black, white, USD, EUR) and the
// own-transfer pairing between them. Prints only counts and time gaps: never descriptions,
// amounts, dates or balances. Safe to paste back into a chat.
//
//   npx tsx --tsconfig tsconfig.base.json tools/mono-transfers-check.ts ~/ledger-private/mono-*.csv
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import {
  OWN_TRANSFER_WINDOW_MS,
  pairOwnTransfers,
  type TransferCandidate,
} from '../apps/api/src/app/imports/own-transfers';
import {
  checkMonobankHeader,
  parseMonobankCsv,
} from '../apps/api/src/app/imports/parsers/monobank';
import { parseCsv } from '../apps/api/src/app/imports/parsers/csv';

const files = process.argv.slice(2);
if (
  files.length === 0 ||
  files.some((f) => !existsSync(f) || !statSync(f).isFile())
) {
  console.error(
    'Usage: tools/mono-transfers-check.ts <card1.csv> <card2.csv> …',
  );
  process.exit(1);
}

// Without NBU rates offline, a card in USD or EUR stands in its own currency: its sign is right,
// so exact pairs are found; cross-currency ones are only counted as "close in time".
const rows: (TransferCandidate & { file: number })[] = [];
files.forEach((file, f) => {
  const text = readFileSync(file, 'utf8');
  const { rows: parsed, errors } = parseMonobankCsv(text);
  const card = parsed[0]?.priceIn?.currency ?? (parsed.length ? 'UAH' : '?');
  console.log(
    `[${f + 1}] ${basename(file)}: card ${card}, ${parsed.length} rows, ${errors.length} errors`,
  );
  const records = parseCsv(text);
  const headerFields = records[0]?.fields ?? [];
  for (const e of errors.slice(0, 5)) {
    console.log(`      line ${e.line}: ${e.reason}`);
    // The shape of the amount fields only (digits → d, letters → a), never their values.
    const fields = records.find((r) => r.line === e.line)?.fields ?? [];
    headerFields.forEach((name, i) => {
      if (!/amount|balance|сума|залишок|курс|rate/i.test(name)) return;
      const shape = (fields[i] ?? '<missing>')
        .replace(/\p{L}/gu, 'a')
        .replace(/\d/g, 'd');
      console.log(`        ${name.trim()}: "${shape}"`);
    });
  }
  if (parsed.length === 0) {
    const header = parseCsv(text)[0]?.fields ?? [];
    const check = checkMonobankHeader(header);
    console.log(
      `      header: ${check.missing.length} of ${check.required} columns missing: ${check.missing.join(' | ')}`,
    );
  }
  parsed.forEach((r, i) =>
    rows.push({
      id: `${f}:${i}`,
      file: f,
      bookedAt: r.bookedAt,
      amount: r.amount,
      amountUahMinor: r.amountUahMinor ?? r.priceIn?.amountMinor ?? 0,
    }),
  );
});

const pairs = pairOwnTransfers(rows).filter((p) => p.match === 'exact');
const fileOf = (id: string) => Number(id.split(':')[0]) + 1;
const gaps = pairs.map(
  (p) =>
    Math.abs(Date.parse(p.in.bookedAt) - Date.parse(p.out.bookedAt)) / 1000,
);
const between = new Map<string, number>();
for (const p of pairs) {
  const key = `[${fileOf(p.out.id)}]→[${fileOf(p.in.id)}]`;
  between.set(key, (between.get(key) ?? 0) + 1);
}
console.log(
  `exact pairs: ${pairs.length} (${[...between].map(([k, n]) => `${k} ${n}`).join(', ') || '—'})`,
);
console.log(
  `  same file: ${pairs.filter((p) => fileOf(p.out.id) === fileOf(p.in.id)).length} (refunds within ${OWN_TRANSFER_WINDOW_MS / 60_000} min)`,
);
console.log(
  `  gap, s: max ${gaps.length ? Math.max(...gaps) : '—'}, 0 s: ${gaps.filter((g) => g === 0).length}`,
);

// Out on one card, in on another within the window, not paired exactly: candidates for the
// cross-currency rule (or coincidences). Counted by the pair of operation currencies.
const used = new Set(pairs.flatMap((p) => [p.out.id, p.in.id]));
const loose = new Map<string, number>();
const sorted = rows
  .filter((r) => !used.has(r.id))
  .sort((a, b) => a.bookedAt.localeCompare(b.bookedAt));
for (let i = 0; i < sorted.length; i++)
  for (let j = i + 1; j < sorted.length; j++) {
    const [a, b] = [sorted[i], sorted[j]];
    if (
      Date.parse(b.bookedAt) - Date.parse(a.bookedAt) >
      OWN_TRANSFER_WINDOW_MS
    )
      break;
    if (
      a.file === b.file ||
      Math.sign(a.amountUahMinor) === Math.sign(b.amountUahMinor)
    )
      continue;
    const [out, into] = a.amountUahMinor < 0 ? [a, b] : [b, a];
    const key = `out ${out.amount.currency} [${out.file + 1}] / in ${into.amount.currency} [${into.file + 1}]`;
    loose.set(key, (loose.get(key) ?? 0) + 1);
  }
console.log(
  `close in time, not exact: ${[...loose].map(([k, n]) => `${k}: ${n}`).join('; ') || '—'}`,
);

// Diagnosis, for transfers the pairing misses. Months only, no days or amounts.
console.log('periods:');
files.forEach((_, f) => {
  const months = rows
    .filter((r) => r.file === f)
    .map((r) => r.bookedAt.slice(0, 7))
    .sort();
  console.log(
    `  [${f + 1}] ${months[0] ?? '—'} … ${months.at(-1) ?? '—'}, ${new Set(months).size} months with rows`,
  );
});

// Between two cards: rows of exactly the same money with opposite signs (out on one card, in
// on the other), each out row taken with the nearest such in row. Counted by the time gap: if
// own transfers show up only past 2 minutes, the window is too narrow; if not at all, the
// amounts differ (a fee) or the money is written another way.
const BUCKETS: [string, number][] = [
  ['≤2m', 2 * 60_000],
  ['≤10m', 10 * 60_000],
  ['≤1h', 3_600_000],
  ['≤1d', 86_400_000],
  ['≤7d', 7 * 86_400_000],
];
const same = new Map<string, number[]>();
for (const out of rows.filter((r) => r.amountUahMinor < 0)) {
  let best: { file: number; gap: number } | null = null;
  for (const into of rows) {
    if (into.file === out.file || into.amountUahMinor <= 0) continue;
    if (
      into.amount.currency !== out.amount.currency ||
      into.amount.amountMinor !== -out.amount.amountMinor
    )
      continue;
    const gap = Math.abs(Date.parse(into.bookedAt) - Date.parse(out.bookedAt));
    if (gap <= BUCKETS.at(-1)![1] && (!best || gap < best.gap))
      best = { file: into.file, gap };
  }
  if (!best) continue;
  const key = `[${out.file + 1}]→[${best.file + 1}]`;
  const counts = same.get(key) ?? BUCKETS.map(() => 0);
  counts[BUCKETS.findIndex(([, limit]) => best.gap <= limit)]++;
  same.set(key, counts);
}
console.log('same money out/in between cards, by time gap:');
for (const [key, counts] of [...same].sort())
  console.log(
    `  ${key} ${BUCKETS.map(([label], i) => `${label} ${counts[i]}`).join(', ')}`,
  );
if (same.size === 0) console.log('  —');
