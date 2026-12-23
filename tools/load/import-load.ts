// Load test for statement imports: N synthetic users import their files at the same time, each
// file as the web page sends it (preview, then commit). Prints latency percentiles and errors.
//
// Run it against a local API on a database of its own, never against production:
//   LOAD_DATABASE_URL=postgresql://ledger:ledger@localhost:5432/ledger_load \
//   npx tsx --tsconfig tsconfig.base.json tools/load/import-load.ts --users 50 --files 20 \
//     --api http://localhost:3100/api
//
// It creates the users (load-<n>@load.test) straight in that database and signs their access
// tokens with JWT_SECRET (the dev default when unset), so no sign-up or email is involved.
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { Client } from 'pg';
import { toCsv, twoCards } from './synthetic-monobank';

const { values } = parseArgs({
  options: {
    users: { type: 'string', default: '20' },
    files: { type: 'string', default: '20' },
    'per-day': { type: 'string', default: '8' },
    api: { type: 'string', default: 'http://localhost:3100/api' },
  },
});
const USERS = Number(values.users);
const FILES = Number(values.files); // per user, half black card, half white card
const PER_DAY = Number(values['per-day']);
const API = values.api as string;

const databaseUrl = process.env['LOAD_DATABASE_URL'];
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_load')) {
  console.error(
    'LOAD_DATABASE_URL must point to a database whose name ends in _load',
  );
  process.exit(1);
}

const jwt = new JwtService({
  secret: process.env['JWT_SECRET'] ?? 'dev-only-secret-change-me',
});

/** FILES/2 periods of half a year each, ending now: one file per card per period. */
function filesFor(user: number): { name: string; csv: string }[] {
  const periods = Math.ceil(FILES / 2);
  const end = Date.UTC(2026, 11, 1);
  const files: { name: string; csv: string }[] = [];
  for (let p = 0; p < periods; p++) {
    const to = new Date(end - p * 182 * 86_400_000);
    const from = new Date(to.getTime() - 182 * 86_400_000);
    const { black, white } = twoCards(user * 1000 + p, from, to, PER_DAY);
    files.push({ name: `black-${p}.csv`, csv: toCsv(black, 5_000_000) });
    if (files.length < FILES)
      files.push({ name: `white-${p}.csv`, csv: toCsv(white, 100_000) });
  }
  return files;
}

async function send(
  path: string,
  ip: string,
  token: string,
  file: { name: string; csv: string },
) {
  const form = new FormData();
  form.set('file', new Blob([file.csv], { type: 'text/csv' }), file.name);
  const started = performance.now();
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    // Each user from an address of its own, as real users are (the API trusts one proxy hop).
    headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': ip },
    body: form,
  });
  await res.arrayBuffer();
  return { ms: performance.now() - started, status: res.status };
}

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ??
  0;

async function main() {
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  const users: { id: string; ip: string; token: string }[] = [];
  for (let n = 0; n < USERS; n++) {
    const id = randomUUID();
    const email = `load-${n}-${id.slice(0, 8)}@load.test`;
    await db.query(
      'INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())',
      [id, email],
    );
    users.push({
      id,
      ip: `10.0.${n >> 8}.${n & 255}`,
      token: jwt.sign({ sub: id, email, demo: false }, { expiresIn: '2h' }),
    });
  }

  const prepared = users.map((u, n) => ({ ...u, files: filesFor(n) }));
  const bytes = prepared.reduce(
    (s, u) => s + u.files.reduce((t, f) => t + f.csv.length, 0),
    0,
  );
  console.log(
    `${USERS} users × ${FILES} files, ${(bytes / USERS / FILES / 1024).toFixed(0)} KB a file on average, ${(bytes / 1024 / 1024).toFixed(1)} MB in all`,
  );

  const timings: Record<string, number[]> = { preview: [], commit: [] };
  const statuses = new Map<number, number>();
  const started = performance.now();
  await Promise.all(
    prepared.map(async (u) => {
      for (const file of u.files)
        for (const [step, path] of [
          ['preview', '/imports/preview'],
          ['commit', '/imports'],
        ] as const) {
          const { ms, status } = await send(path, u.ip, u.token, file);
          timings[step].push(ms);
          statuses.set(status, (statuses.get(status) ?? 0) + 1);
        }
    }),
  );
  const wall = (performance.now() - started) / 1000;

  for (const [step, list] of Object.entries(timings)) {
    const sorted = [...list].sort((a, b) => a - b);
    console.log(
      `${step.padEnd(7)} n=${sorted.length}  p50=${pct(sorted, 50).toFixed(0)} ms  p95=${pct(sorted, 95).toFixed(0)} ms  max=${pct(sorted, 100).toFixed(0)} ms`,
    );
  }
  console.log(`statuses: ${JSON.stringify(Object.fromEntries(statuses))}`);
  const rows = await db.query(
    `SELECT count(*)::int AS rows, count(*) FILTER (WHERE is_transfer)::int AS transfers
       FROM transactions WHERE user_id = ANY($1::uuid[])`,
    [users.map((u) => u.id)],
  );
  console.log(
    `wall ${wall.toFixed(1)} s, ${((USERS * FILES) / wall).toFixed(1)} files/s; rows ${rows.rows[0].rows}, own transfers ${rows.rows[0].transfers}`,
  );
  await db.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
