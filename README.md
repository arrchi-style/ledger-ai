# Ledger AI

[![CI](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml)

All your spending from every bank, card and cash in one place: import monthly statements
(Monobank, Wise, Binance), add cash by hand, and get AI help with categories and savings.

> Status: early development. The web client signs in to the API (demo login) and shows transactions
> stored in PostgreSQL (seeded with generated demo data); statement import, Google sign-in and AI
> features are next.

![Transactions page: monthly spending by category and a daily feed across Monobank, Wise, Binance and cash (demo data)](docs/screenshot.png)

## Stack

| Layer    | Tech                                                                                                                        |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| Monorepo | Nx — `apps/web`, `apps/api`, `libs/shared/models` (types shared by frontend and backend)                                    |
| Web      | Angular 22 (zoneless, signals, standalone, `@defer`), NgRx SignalStore, installable PWA (planned)                           |
| API      | NestJS 12, class-validator, Swagger, JWT, PostgreSQL 18 + Prisma 7 (planned: Redis, Google OAuth, LLM provider abstraction) |
| Tests    | Vitest (unit + integration on Postgres), Playwright (e2e)                                                                   |

## Run locally

```bash
npm install               # also generates the Prisma client
cp .env.example .env
npm start                 # Postgres in Docker + pending migrations + web and API
                          # → http://localhost:4200 (Docker Desktop must be running)
                          # sign in: demo@ledger.local / demo-password
npm run db:seed           # once: demo transactions (skipped if the table has rows)

# or step by step
npm run db:up             # Postgres in Docker
npm run db:migrate        # create/apply migrations (dev)
npx nx serve web          # http://localhost:4200, starts the API too and proxies /api to it
npx nx serve api          # http://localhost:3000/api, Swagger at /api/docs (port: API_PORT in .env)
npx nx run-many -t lint test build
npx nx run api:test-int    # repository tests on Postgres (ledger_test DB, created automatically)
npx nx e2e web-e2e -- --project=chromium
```

The demo login comes from `DEMO_USER_EMAIL` / `DEMO_USER_PASSWORD` in `.env` (defaults above).
Before importing real statements, set your own password and a long random `JWT_SECRET` there:
the defaults are public in this repo.

### Importing a real statement

1. Keep statements outside the repo (for example `~/ledger-private/`); `*.csv` is gitignored anyway.
2. `npm run db:reset` once: empties the database, so demo rows do not mix with real ones
   (`npm run db:seed` brings the demo back).
3. Optional dry run that prints only counts, no descriptions or amounts:
   `npx tsx --tsconfig tsconfig.base.json tools/monobank-check.ts ~/ledger-private/<file>.csv`
4. `npm start`, sign in, open **Import**, choose the file, check the preview, import.
   Importing an overlapping statement later adds only the new rows.

## Design notes

- **Money in minor units.** Amounts are integers in kopecks/cents, never floats.
- **One currency on screen.** Every amount is shown in UAH, what actually left the card (Monobank
  gives it per row). The original charge (150 000 IDR) is a tooltip on hover and keyboard focus,
  linked by `aria-describedby`; on touch screens, with no hover, a small line under the amount.
- **Statement files are never stored.** Uploads stay in memory for one request, errors name only
  line numbers, and the server logs no row content.
- **Own transfers are not spending.** A top-up from Wise to Monobank shows up in both statements;
  it is flagged `isTransfer` and excluded from totals.
- **Swappable data source.** Components depend on the abstract `TransactionsRepository`;
  `app.config.ts` picks the HTTP implementation, unit tests pass a fake.
- **Auth on both sides.** The API guards every route with a JWT (`@Public()` opts out); the web
  guard only redirects to the login page, which is UX, not security. A 401 from the API ends the
  session and returns the user to where they were after signing in. The access token lives in
  sessionStorage for now; the plan is memory + an httpOnly refresh cookie with Google sign-in.
- **E2E without a backend.** Playwright mocks the API in the browser (`page.route`), so the web
  suite runs anywhere; the API is covered by its own unit and Postgres integration tests.
- **Repository behind the service.** `TransactionsService` holds business rules and depends on the
  abstract `TransactionsRepository`: Prisma in the app, an in-memory array in unit tests. Prisma
  types never leave the repository; filtering, paging and per-category sums run in SQL.
- **Contract tests.** One suite runs against both repositories: the in-memory one with the unit tests,
  the Prisma one against a real Postgres in CI. The fake the service tests rely on is proven to behave
  like the database.
- **Module boundaries.** Nx tags (`scope:web`, `scope:api`, `scope:shared`) are enforced by ESLint:
  the web app can import only shared code, never API code.
- **Privacy first.** Real statements never go to the repo; AI features will send the minimum data
  needed (merchant names, aggregated totals), not raw transactions.

## Roadmap (MVP)

1. **Transactions API**: cash entries and a filterable feed, spending summary. ✅
2. **PostgreSQL + Prisma**: docker-compose, first migration, repository behind the service. ✅
3. **Statement import**: CSV parsers for Monobank, Wise and Binance; detect own transfers;
   deduplicate re-imported rows by a row hash.
   - Monobank parser ✅: columns found by header name, Kyiv wall-clock time → UTC with DST,
     exact decimal → minor units, MCC → category, sha256 row hash (the balance after the operation
     tells identical rows apart). Any currency (IDR on a Bali card payment), amounts in `BIGINT`.
   - Import API and page ✅: `POST /api/imports/preview` and `POST /api/imports` (multipart, 2 MB,
     parsed in memory, the file is never stored). Stateless two-step flow: the preview writes nothing,
     the commit re-sends the file and inserts with `ON CONFLICT DO NOTHING` on the row hash, so it is
     idempotent (a retry or double click adds nothing twice).
   - Next: own-transfer rules per bank (description patterns), Wise and Binance parsers.
4. **AI categorization**: the LLM sees only the merchant name, the user confirms the suggestion.
5. **AI spending chat**: streaming over SSE, tools `getSpendingSummary` / `findTransactions`.

## Ideas after the MVP

- **Monobank personal API as an import source** (instead of, or next to, CSV statements).
  A personal token from [api.monobank.ua](https://api.monobank.ua) gives read-only access to your
  own accounts: `GET /personal/client-info` lists accounts, `GET /personal/statement/{account}/{from}/{to}`
  returns transactions as JSON with a documented, stable shape (amounts already in minor units,
  MCC, Unix time, ISO 4217 numeric currency codes, an `id` that makes deduplication trivial).
  Limits to design around: one request per 60 s and at most ~31 days per request, so a history
  backfill is a slow background job; a webhook can push new transactions as they happen.
  The token is a secret: `.env` only, never in the repo or logs. Check the current docs before
  building it: these details are from memory.
- **Monthly budget.** Set a rough spending budget for a month (later maybe per category) and see
  how the month is going: spent vs budget, what is left, and a warning when spending goes over it,
  or is on pace to (spent so far compared with how much of the month has passed). Transfers and
  income do not count, the same rule as the spending summary.
- **Two views of the feed.** The current list grouped by day stays the default; a second view shows
  a chart of spending: cumulative spending through the month against the budget line, and a
  breakdown by category. A toggle switches between them, and both use the same filters.
- **₴ / $ toggle at the rate of the booking day.** Convert on the server
  (`GET /transactions?displayCurrency=USD`) with the official NBU rate for each transaction's date,
  cached in an `exchange_rates(date, currency, rate)` table (a past day's rate never changes, so each
  day is fetched once). The day's rate, not today's: $100 spent in March stays $100 a year later.
  The same table fills in the UAH amount for Wise and Binance, whose statements have none.
- **Month boundaries in the user's time zone.** Months are UTC ranges today, so a purchase at
  00:30 Kyiv time on the 1st counts in the previous month. A time zone setting would fix that.
