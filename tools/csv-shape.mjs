#!/usr/bin/env node
// Describes the STRUCTURE of a bank statement CSV without printing any of its values:
// encoding, delimiter, header names and, per column, what the values look like
// (date pattern, number format, sign, length). Safe to share for writing a parser.
//
//   node tools/csv-shape.mjs ~/ledger-private/monobank-2026-11.csv
//
// Masks: d = digit, a = letter. A date "03.11.2026 12:40:05" becomes "dd.dd.dddd dd:dd:dd".
// Free text (descriptions, names, IBANs) is reported only as "text, up to N chars".
// Even on a parse error no row content is printed.
//
// Opt-in: --values "Operation,Account" lists the distinct values of the columns YOU name, for
// columns that hold a bank's own codes (operation types, account names). It refuses a column
// that looks like free text: more than 15 distinct values, a value over 40 chars, or a number (3+ digits) in it.
//   node tools/csv-shape.mjs ~/ledger-private/binance.csv --values "Операція,Акаунт,Монета"
import { existsSync, readFileSync, statSync } from 'node:fs';

const args = process.argv.slice(2);
const valuesAt = args.indexOf('--values');
const valueColumns =
  valuesAt === -1
    ? []
    : (args[valuesAt + 1] ?? '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
const file = args.find(
  (a, i) => !a.startsWith('--') && (valuesAt === -1 || i !== valuesAt + 1),
);
if (!file) {
  console.error(
    'Usage: node tools/csv-shape.mjs <statement.csv> [--values "Col A,Col B"]',
  );
  process.exit(1);
}

if (!existsSync(file) || !statSync(file).isFile()) {
  console.error(`Not a file: ${file}`);
  console.error('Check the name with: ls ~/ledger-private');
  process.exit(1);
}

const bytes = readFileSync(file);
const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
let text = bytes.toString('utf8');
const notUtf8 = text.includes('�');
if (hasBom) text = text.slice(1);

/** RFC 4180: quoted fields may contain the delimiter, quotes ("") and line breaks. */
function parse(input, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const firstLine = text.slice(
  0,
  text.search(/\r?\n/) === -1 ? undefined : text.search(/\r?\n/),
);
const delimiter = [',', ';', '\t', '|']
  .map((d) => ({ d, n: firstLine.split(d).length }))
  .sort((a, b) => b.n - a.n)[0].d;
const lineBreak = text.includes('\r\n') ? 'CRLF' : 'LF';

const [header, ...rows] = parse(text, delimiter);
const widths = new Map();
for (const r of rows) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);

const mask = (v) => v.replace(/\p{L}/gu, 'a').replace(/\d/g, 'd'); // letters first: 'd' is a letter
const NUMBER = /^[-+−]?\s?(\d{1,3}([  .,]\d{3})*|\d+)([.,]\d+)?$/;
const DATEISH = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}([ T]\d{1,2}:\d{2}(:\d{2})?)?/;
const CODE = /^[A-Z]{3}$/; // currency codes: not personal, listed as is

function describe(values) {
  const present = values.filter((v) => v.trim() !== '');
  const empty = values.length - present.length;
  if (present.length === 0) return 'always empty';
  const note = empty ? `, empty in ${empty}/${values.length} rows` : '';

  if (present.every((v) => DATEISH.test(v.trim()))) {
    const patterns = [...new Set(present.map((v) => mask(v.trim())))];
    return `date: ${patterns.slice(0, 3).join(' | ')}${note}`;
  }
  if (present.every((v) => NUMBER.test(v.trim()))) {
    const t = present.map((v) => v.trim());
    const decimals = t.map((v) => v.match(/[.,](\d+)$/)?.[1].length ?? 0);
    const separators = new Set(
      t.map((v) => v.match(/([.,])\d+$/)?.[1]).filter(Boolean),
    );
    const signs = [
      t.some((v) => /^[-−]/.test(v)) && 'negative',
      t.some((v) => !/^[-−]/.test(v)) && 'positive',
    ]
      .filter(Boolean)
      .join(' and ');
    const grouping = t.some((v) => /\d[  ]\d{3}/.test(v))
      ? ', space thousands separator'
      : '';
    return (
      `number: ${signs}, up to ${Math.max(...decimals)} decimals` +
      `${separators.size ? `, decimal mark "${[...separators].join('" or "')}"` : ''}${grouping}${note}`
    );
  }
  if (present.every((v) => CODE.test(v.trim()))) {
    return `code: ${[...new Set(present.map((v) => v.trim()))].sort().join(', ')}${note}`;
  }
  const lengths = present.map((v) => v.length);
  return `text, ${Math.min(...lengths)}–${Math.max(...lengths)} chars${note}`;
}

console.log(`file:       ${file.split('/').pop()}`);
console.log(
  `encoding:   ${notUtf8 ? 'NOT valid UTF-8 (maybe Windows-1251)' : 'UTF-8'}${hasBom ? ' with BOM' : ''}`,
);
console.log(
  `delimiter:  ${JSON.stringify(delimiter)}   line breaks: ${lineBreak}`,
);
console.log(`rows:       ${rows.length} (+ header)`);
if (widths.size > 1 || !widths.has(header.length)) {
  console.log(
    `warning:    rows have ${[...widths.keys()].join('/')} fields, header has ${header.length}`,
  );
}
console.log('columns:');
header.forEach((name, i) => {
  console.log(
    `  ${String(i + 1).padStart(2)}. ${JSON.stringify(name.trim())}: ${describe(rows.map((r) => r[i] ?? ''))}`,
  );
});

for (const name of valueColumns) {
  const i = header.findIndex((h) => h.trim() === name);
  if (i === -1) {
    console.log(`values of ${JSON.stringify(name)}: no such column`);
    continue;
  }
  const counts = new Map();
  for (const r of rows) {
    const v = (r[i] ?? '').trim();
    if (v !== '') counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const values = [...counts.keys()];
  const refuse =
    values.length > 15
      ? `${values.length} distinct values`
      : values.some((v) => v.length > 40)
        ? 'a value over 40 chars'
        : values.some((v) => /\d{3,}/.test(v))
          ? 'numbers in values'
          : '';
  if (refuse) {
    console.log(
      `values of ${JSON.stringify(name)}: not listed (${refuse}: looks like free text)`,
    );
    continue;
  }
  console.log(`values of ${JSON.stringify(name)}:`);
  for (const [v, n] of [...counts].sort((a, b) => b[1] - a[1]))
    console.log(`  ${JSON.stringify(v)} ×${n}`);
}
