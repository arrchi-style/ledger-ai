# Ledger AI

All your spending from every bank, card and cash in one place: import monthly statements
(Monobank, Wise, Binance), add cash by hand, and get AI help with categories and savings.

> Status: early development. The web client runs on generated demo data; the API, statement import,
> Google sign-in and AI features are next.

## Stack

| Layer | Tech |
|---|---|
| Monorepo | Nx — `apps/web`, `apps/api`, `libs/shared/models` (types shared by frontend and backend) |
| Web | Angular 22 (zoneless, signals, standalone, `@defer`), NgRx SignalStore, installable PWA (planned) |
| API | NestJS 12 (planned: MongoDB, Redis, Google OAuth, LLM provider abstraction) |
| Tests | Vitest (unit), Playwright (e2e) |

## Run locally

```bash
npm install
npx nx serve web          # http://localhost:4200
npx nx run-many -t lint test build
npx nx e2e web-e2e -- --project=chromium
```

## Design notes

- **Money in minor units.** Amounts are integers in kopecks/cents, never floats.
- **Own transfers are not spending.** A top-up from Wise to Monobank shows up in both statements;
  it is flagged `isTransfer` and excluded from totals.
- **Swappable data source.** Components depend on the abstract `TransactionsRepository`;
  `app.config.ts` chooses the implementation (`useClass`) — demo data now, HTTP API later.
- **Module boundaries.** Nx tags (`scope:web`, `scope:api`, `scope:shared`) are enforced by ESLint:
  the web app can import only shared code, never API code.
- **Privacy first.** Real statements never go to the repo; AI features will send the minimum data
  needed (merchant names, aggregated totals), not raw transactions.
