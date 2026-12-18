# Ledger AI

[![CI](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml)

All your spending from every bank, card and cash in one place: import monthly statements
(Monobank, Wise, Binance), add cash by hand, and get AI help with categories and savings.

> Status: early development. The web client runs on generated demo data. The API stores transactions
> in PostgreSQL (Prisma) behind a demo JWT login; statement import, Google sign-in and AI features are next.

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
npm run db:up             # Postgres in Docker
npm run db:migrate        # apply migrations
npm run db:seed           # demo transactions (skipped if the table has rows)

npx nx serve web          # http://localhost:4200
npx nx serve api          # http://localhost:3000/api, Swagger at /api/docs
                          # demo login: demo@ledger.local / demo-password (override via DEMO_USER_* env)
npx nx run-many -t lint test build
npx nx run api:test-int    # repository tests on Postgres (ledger_test DB, created automatically)
npx nx e2e web-e2e -- --project=chromium
```

## Design notes

- **Money in minor units.** Amounts are integers in kopecks/cents, never floats.
- **Own transfers are not spending.** A top-up from Wise to Monobank shows up in both statements;
  it is flagged `isTransfer` and excluded from totals.
- **Swappable data source.** Components depend on the abstract `TransactionsRepository`;
  `app.config.ts` chooses the implementation (`useClass`) — demo data now, HTTP API later.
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
4. **AI categorization**: the LLM sees only the merchant name, the user confirms the suggestion.
5. **AI spending chat**: streaming over SSE, tools `getSpendingSummary` / `findTransactions`.
