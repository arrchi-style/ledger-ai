# Ledger AI

[![CI](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/arrchi-style/ledger-ai/actions/workflows/ci.yml)

All your spending from every bank, card and cash in one place: import monthly statements
(Monobank, Wise, Binance), add cash by hand, and get AI help with categories and savings.

> Status: deployed (Vercel + Neon), in development, used daily on real statements. Import from three banks, own-transfer
> detection, multi-year history with period views, read-only demo, AI category suggestions. An AI spending chat is next.

![Transactions page: monthly spending by category and a daily feed across Monobank, Wise, Binance and cash (demo data)](docs/screenshot.png)

## What it does

- **One feed for every account.** Monobank cards in UAH, USD and EUR (English or Ukrainian
  export), Wise balances in any currency, Binance (transaction history and P2P orders), and cash
  entered by hand: "+ Add cash" on the feed takes an amount in UAH, USD or EUR, the day and a
  category; a cash row can be deleted again (a bank row cannot: the next import would bring it
  back).
- **Everything in hryvnias, or in dollars.** A foreign amount is converted at the official NBU
  rate of its booking day; the original charge (150 000 IDR) stays visible next to it. A ₴ / $
  switch shows the feed and the summary in dollars, each row at its own day's rate: $100 spent in
  March stays $100 a year later.
- **Real spending only.** Moving money between one's own accounts is neither spending nor
  income. The app finds such moves itself (between Monobank cards, Wise conversions, Binance P2P
  trades and the bank payment behind each) and lets the user add rules for the rest.
- **Any period.** A month, a year, a custom range or all time, across years of history: totals
  per category, per month and the monthly average. Months are picked as a year plus a month,
  so the lists stay short however long the history, and ‹ › step to the previous or next month
  or year with data. Clicking a category in
  the totals filters the feed by it; a second click clears the filter.
- **A monthly budget.** Set a budget in hryvnias or dollars "from this month on"; a card above
  the feed shows spent of budget, what is left or how much over, and a warning when the month is
  over it or, for the current month, on pace to end over it (spent so far against how much of
  the month has passed, in the user's time zone; quiet in the first three days, when one rent
  payment would look like ten times the pace). Over several months each bar gets its budget mark
  and turns red when over. Own transfers and income never count, as in the totals; with a
  category, source or search filter in force the card does not compare a partial sum.
- **Safe import.** Drop several statements at once; the bank is recognized from the file, a
  preview shows what will be added, and importing the same or an overlapping statement again
  never creates duplicates.
- **Corrections that stick.** Re-categorize a row or mark it as an own transfer; "apply to all"
  saves a rule used for every matching row now and in future imports.
- **Which card it was.** Every row belongs to a wallet: a card ("Mono Black", "Mono White", both
  UAH), a Wise balance or a Binance coin ("Wise · EUR", made on first import), or cash. The feed
  labels each row with its wallet and filters by it, so checking a payment needs no trip through
  the bank's app. On import, the wallet of a Monobank statement is suggested and explained; a
  statement imported into the wrong card is fixed by importing it again with the right one.
- **AI category suggestions.** A ✨ beside "Other" in the totals asks an LLM for categories of the
  merchant names nothing could categorize (Wise and Binance give no MCC). The user accepts,
  changes or skips each suggestion, or accepts them all; an accepted one becomes a rule, so a
  name goes to the model once. Only names are sent, never amounts, dates or account details.
- **Accounts and a demo.** Anyone can sign up with an email (confirmed by a link), Google, GitHub
  or LinkedIn;
  anyone can try a read-only demo with generated data. The header shows who is signed in: the
  name from the first provider that gave one, else the email.
- **Privacy notice and account deletion.** A public `/privacy` page says what is stored, who
  processes it (Vercel, Neon, Resend, Cloudflare Turnstile, the sign-in providers, the AI provider) and for how long. **Account** →
  "Delete account" erases the user and all their rows at once, after the password, or the email
  typed by hand when a sign-in provider is linked (a Google user need not remember a password).
- **Ukrainian and English.** The first visit opens in the browser's language; the switch in the
  header remembers the choice on the device and in the account, so another device opens in it
  too. Dates, money and category names follow the language.
- **Months in your own time zone.** A month in the summary and a day in the feed begin at
  midnight where the user lives: a purchase at 00:30 on the 1st in Bali counts in the new month,
  not in the previous one as it would in UTC. The zone is saved in the account (the browser's on
  the first sign-in, changeable on **Account**), so every device shows the same totals.
- **On the phone like an app.** An "Install app" link in the header puts Ledger AI on the home
  screen: in Chrome and Edge it opens the browser's install dialog, on an iPhone (where Safari has
  none) it shows the two taps (Share → Add to Home Screen); once installed it is gone. The app
  opens full screen and starts without a network.
  Below 900px the navigation moves into a side drawer behind a menu button (a native modal
  dialog: focus trap, Esc, backdrop), with the account written out at its foot. A swipe to the
  left along the header opens it and one to the right closes it, the panel following the finger
  (not from the screen edge, where the phone's own back and forward gestures are).

## How it works

The import is a pipeline of small steps, each tested on its own:

1. **Read.** The file is decoded as strict UTF-8 in memory and never stored.
2. **Recognize.** The bank and statement type come from the header row; columns are found by
   name, never by position, so a new column or another export language cannot shift values.
3. **Parse.** One pure function per format turns rows into a common shape: amounts in integer
   minor units (string arithmetic, no floats), times in UTC (Kyiv time with daylight saving for
   Monobank, the export's time zone for Wise and Binance).
4. **Price.** Rows without a UAH amount get one from the NBU rate of the day. Rates are cached in
   the database and shared by all users; a missing year is fetched in a few range requests.
5. **Apply rules, fingerprint, store.** User rules set categories and transfer flags; each row
   gets a fingerprint (the bank's id when it has one, otherwise a hash of the row), and the
   insert skips fingerprints already stored, so an import can be retried safely.
6. **Match.** Two matchers mark own transfers among the stored rows:
   - **Between own cards**: money out on one card and the same money in on another within two
     minutes, including currency exchanges, where one card shows the bought currency and the
     other shows hryvnias.
   - **P2P trades**: each Binance order is paired with the bank payment of exactly its total,
     in a time window after the order.

   Both match exact amounts first and the closest time next, use each row once, and leave alone
   anything the user has already corrected.

Viewing is done on the server: the feed comes a page at a time and the totals are computed in
SQL for the chosen filter, so years of history never travel to the browser.

### Engineering choices worth talking about

- **Verified on real data without seeing it.** Parsers are written against synthetic files of the
  same shape; small check tools run on the real statements locally and print only counts and
  shapes (how many rows, pairs, errors), never amounts or descriptions. That is how the time zone
  of Wise exports and the way Monobank records currency exchanges were found.
- **Exact money.** Integer minor units everywhere, decimal parsing and rate math by string and
  BigInt arithmetic.
- **Idempotent, stateless import.** Preview and commit are two independent requests; no pending
  import is kept on the server.
- **Repository pattern with contract tests.** The service depends on an abstract repository; one
  test suite runs against the in-memory version and against Postgres, so the fake used in unit
  tests is proven to behave like the database. Every query is scoped to its owner.
- **Reactive client.** Angular signals and NgRx SignalStore; a filter change cancels the previous
  request (`switchMap`), typing is debounced, pages are appended with "Show more".
- **NestJS as a serverless function.** The same app as the local server (`configureApp` is
  shared), started without a port inside a Vercel function. It is bundled by webpack with the
  `tsc` compiler, not esbuild, because Nest's dependency injection needs the decorator metadata
  esbuild does not emit; Prisma 7 with the `pg` adapter has no native engine, so it runs there
  as plain JavaScript. Other packages stay in `node_modules`, except `@nestjs/*`: Nest 12 ships
  only as ES modules, which the function's loader cannot `require()`, so they go into the bundle.
- **Translations at build time.** Angular's built-in i18n (`i18n` attributes, `$localize`, XLIFF):
  the build makes one bundle per language (English at `/`, Ukrainian at `/uk/`) with the text
  already inlined, so nothing is looked up at runtime and a missing translation fails the build.
  Plurals are ICU messages, because Ukrainian has three forms (1 рядок, 2 рядки, 5 рядків). The
  bundle is picked before the app starts, so the page never flashes in the other language.
- **Month boundaries in the user's zone, in SQL and in TypeScript alike.** Times are stored as
  UTC instants (`timestamptz`); the zone only decides where a month is cut. The client sends the
  account's IANA zone (`tz=Asia/Makassar`, validated against the IANA list) with the feed, the
  summary and the period picker. A period becomes the instants from midnight of the 1st there,
  found through `Intl` (the offset read twice, so a DST switch inside the month is right), which
  keeps the range on the `booked_at` index; the month of each row for the per-month sums is
  `to_char(booked_at AT TIME ZONE $tz, 'YYYY-MM')`, the zone a bound parameter. The same
  contract tests run on the in-memory repository and on Postgres, so both cut months alike.
- **The API says why, the client says it in its language.** An error the user may see carries
  a `code` (`demo-read-only`, `format-columns-missing`, …) and, where needed, `params` (the
  format a file resembles, the missing columns, a line number) next to an English `message`
  for logs and curl. The codes are one union in the shared library; the client turns each into
  text with a `switch`, so a code added to the API without a translation fails the build. A
  code from a newer API that this build does not know falls back to the English message.
  Statement lines that cannot be read work the same way: each carries a code (`invalid-date`,
  `column-count` with the counts, `nbu-rate-not-published` with the day, which the client writes
  as a date in its language). A request that breaks a DTO rule gets `invalid-request` with the
  failed fields as paths (`amount.currency`): the client names them in its language, and the
  English rules stay in `message`.
- **A budget change never rewrites past months.** A budget is a row per starting month
  (`budgets(user_id, from_month)`), and the budget of a month is the latest row on or before it:
  raising it in December leaves November judged against the old amount, with no copy per month.
  The summary returns each month's budget next to its spending, already in the display currency:
  a budget set in the other one is converted at the NBU rate of the month's last day (today's for
  the current month), so a past month's line stays put. Which month is current and how much of
  it has passed is one pure function in the shared library, tested at the month's edges, in
  February and across time zones.
- **Telling two identical cards apart.** A Monobank statement says the card's currency but not
  which card: a black and a white UAH card export the same columns. The preview suggests a
  wallet by three rules, each speaking only when its answer is unambiguous: rows of the file
  already stored are all in one wallet (overlap); the file's balances continue a wallet's stored
  rows, before or after it (the balance before the file's first row is the one after the
  wallet's last earlier row, or the other way round), with a tie between two cards counting as
  no answer; or there is only one wallet of that bank and currency. Rows booked at the same
  instant come in no trusted order, so each may be the edge. The rules are one pure function
  tested apart; the commit takes the wallet the user confirmed and moves the stored rows of the
  file to it in one SQL statement, which is also how rows imported before wallets got theirs.
- **Installable, but financial data is never cached.** A web app manifest plus Angular's service
  worker (`ngsw-config.json`): the app shell (HTML, JS, CSS, icons) is cached, so it starts
  offline and instantly; there are no `dataGroups`, so every `/api` request goes to the network
  and no transaction ever sits in the browser's cache. Each language bundle registers its own
  worker (`/` and `/uk/`). A new deploy downloads in the background and the app offers a reload
  instead of swapping code under an open page; an installed app checks for one each time it
  comes back to the foreground. It stays signed in between launches (see Sessions below).

### The LLM integration

AI category suggestions are built to be explained, cheap and safe, not just to call an API:

- **Provider-agnostic.** A `CategorySuggester` port with adapters for Groq and Gemini (their
  official SDKs), a local Ollama, and a keyword fake for tests; `AI_PROVIDER` picks one and the
  options are checked at startup. Prompt building and answer checking are shared (template
  method), so a new provider is one file with one method.
- **Structured output, and still not trusted.** The model must answer JSON matching a schema
  whose category is an enum (constrained decoding), naming rows by id instead of echoing names
  back. The answer is then validated anyway: unknown ids, duplicates and categories outside the
  list are dropped. "Not sure" is an explicit answer, and the prompt says a wrong category is
  worse than none.
- **Prompt injection.** Merchant names go in as JSON data, sanitized and length-capped, after a
  system prompt that says the input is data, not instructions; the eval includes an injection
  attempt. The model can only pick a category, and a person confirms every change.
- **Cost control.** The server picks the names from the user's own rows (no client text reaches
  the model), at most 50 per request. Daily limits in Postgres (10 requests per user, 80 for the
  whole app, below the free tier's 100) run before the call: 429 for our limit, 503 when the
  provider cannot answer, each with its own message. Every answer is stored per user and name,
  "not sure" included, so a reload, another device or the next click asks only about new names.
- **Observability.** Requests, failures and tokens (reasoning tokens counted as output) are
  summed per day, provider and model in one atomic upsert, with no user or text in them.
- **Measured, not guessed.** `tools/categorization-eval.ts` scores a provider on 34 synthetic
  merchants: a local qwen3.5:4b got 31/34 in about 14 s, Groq's gpt-oss-20b 30/34 in under 2 s.
- **Privacy.** The `/privacy` page reads the active provider from the server and says what it
  receives; for Gemini's free tier it warns that Google may use the names.

### What is deliberately not in this repository

The code is public; what protects a deployment is kept out of it: secrets and keys, deployment
hosts and settings, and any real financial data. Statements used
for development live outside the repository and never reach it, its tests or its history.

## Stack

| Layer    | Tech                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------- |
| Monorepo | Nx — `apps/web`, `apps/api`, `libs/shared/models` (types shared by frontend and backend)                      |
| Web      | Angular 22 (zoneless, signals, standalone, `@defer`), NgRx SignalStore, installable PWA                       |
| API      | NestJS 12, class-validator, Swagger, JWT, PostgreSQL 18 + Prisma 7 (planned: Redis, LLM provider abstraction) |
| Tests    | Vitest (unit + integration on Postgres), Playwright (e2e)                                                     |

## Run locally

```bash
npm install               # also generates the Prisma client
cp .env.example .env
npm start                 # Postgres in Docker + migrations + demo data + web and API
                          # → http://localhost:4200 (Docker Desktop must be running)
                          # "Try the demo": sample data, read-only, no account

# or step by step
npm run db:up             # Postgres in Docker
npm run db:migrate        # create/apply migrations (dev)
npm run db:seed           # the demo user and its sample data (idempotent)
npx nx serve web          # http://localhost:4200, starts the API too and proxies /api to it
npx nx serve api          # http://localhost:3000/api, Swagger at /api/docs (port: API_PORT in .env)
npx nx run-many -t lint test build
npx nx run api:test-int    # repository tests on Postgres (ledger_test DB, created automatically)
npx nx e2e web-e2e -- --project=chromium
```

### Accounts

- **Demo** (`Try the demo` on the sign-in page): the seeded sample data, read-only. Every request
  that is not a GET gets 403, so visitors can look around but not upload anything.
- **Your own account**: **Create one** on the sign-in page, or sign in with a provider. Sign-up is open
  to anyone; `REGISTRATION=closed` stops new accounts while existing ones keep signing in.
- **GitHub sign-in** (optional): create an OAuth App (GitHub → Settings → Developer settings →
  OAuth Apps, not a GitHub App) with the redirect URIs
  `http://localhost:4200/api/auth/github/callback` and `<APP_URL>/api/auth/github/callback`
  (one app serves both: the API names the one to return to), and put its client id and a
  generated client secret in `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`. A GitHub sign-in with a
  verified email that already has an account opens that account.
- **LinkedIn sign-in** (optional): create an app at
  [LinkedIn Developers](https://www.linkedin.com/developers/apps) (it must be tied to a LinkedIn
  company page), add the product _Sign In with LinkedIn using OpenID Connect_, and on the _Auth_
  tab add the redirect URLs `http://localhost:4200/api/auth/linkedin/callback` and
  `<APP_URL>/api/auth/linkedin/callback`. Its client id and secret go in `LINKEDIN_CLIENT_ID` /
  `LINKEDIN_CLIENT_SECRET`. The identity comes from the OpenID userinfo endpoint; an email
  LinkedIn has not verified never links to or creates an account.
- **Email confirmation**: a password account cannot sign in until its email is confirmed by the
  link mailed to it (valid 24 h; "Send the link again" on the sign-in and sign-up pages).
  Locally, with `EMAIL_PROVIDER=console` (the default), nothing is sent: the mail and its link
  are in the API log. To try real delivery, set `EMAIL_PROVIDER=resend`, a `RESEND_API_KEY` and
  `MAIL_FROM=onboarding@resend.dev`, and sign up with the email of your Resend account (until a
  domain is verified there, Resend delivers only to it).
- **Forgot your password?** on the sign-in page mails a link (valid 1 h, works once) to set a new
  one; it signs in and signs out every other device. Behind the same CAPTCHA as sign-up.
- **Google sign-in** (optional): in a Google Cloud project of its own, set up the consent screen
  (External; while it is in _Testing_, only the listed test users can sign in), then create an
  OAuth client of type _Web application_ with the _Authorized redirect URIs_
  `http://localhost:4200/api/auth/google/callback` and `<APP_URL>/api/auth/google/callback`. Its
  client id and secret go in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. A Google sign-in with
  the same email as an existing account opens that same account.
- **CAPTCHA on sign-up**: a [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile)
  widget (managed mode) with the site's hostname, plus `localhost` for local runs. Its keys go in
  `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`; without them (local, tests, e2e) there is no
  CAPTCHA, and in production the API refuses to start without them. Cloudflare's test keys
  (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`) always pass.
- Set a long random `JWT_SECRET` (`openssl rand -base64 32`). In production the API refuses to
  start without one.

### Importing a real statement

1. Keep statements outside the repo (for example `~/ledger-private/`); `*.csv` is gitignored anyway.
2. Optional dry run that prints only counts, no descriptions or amounts:
   `npx tsx --tsconfig tsconfig.base.json tools/monobank-check.ts ~/ledger-private/<file>.csv`
   (Binance: `tools/binance-check.ts <file> 480`, the last argument being the export's time zone
   in minutes from UTC; Wise: `tools/wise-check.ts`; give it two exports of the same balance and period, one with
   fees included and one with fees shown separately, to check that both become the same rows;
   several Monobank cards together: `tools/mono-transfers-check.ts <card1.csv> <card2.csv> …`
   counts the transfers between them that the import will mark).
3. Sign in to your own account, open **Import**, pick one or several files (the bank is recognized
   from each), check the previews, import.
   Rows belong to your account only; importing an overlapping statement later adds only new rows.
   A Monobank statement asks which card it is (pick a wallet or make one: "Mono Black"); the
   suggestion is filled in when the server can tell. Statements imported before wallets existed:
   import them again with their wallet, and their rows move into it.
4. Fix what the MCC cannot know: ✎ on a row → category and **Own transfer**. Tick
   **Apply to all** to save it as a rule: every row with that exact description changes now, and
   later imports get it too (the preview shows it). Rules are listed, and deleted, under **Rules**.

### AI category suggestions (optional)

Off by default (`AI_PROVIDER=none`): the app works without any model. To try it locally for free,
with nothing leaving your machine:

1. Install [Ollama](https://ollama.com) and keep it running (it idles in the background and loads a
   model into memory only while answering, then unloads it after a few minutes).
2. `ollama pull qwen3.5:4b` (about 4 GB; any model with structured output support works). On an M1 Pro it
   scored 31/34 on the eval below, with no wrong suggestion: about 14 s per 34 names warm, plus
   about 6 s to load the model on the first request.
3. In `.env`: `AI_PROVIDER=ollama` (optional: `AI_MODEL=<model>`, `OLLAMA_URL`, default
   `http://127.0.0.1:11434`).
4. Check how well the model does on synthetic merchant names:
   `AI_PROVIDER=ollama npx tsx --tsconfig tsconfig.base.json tools/categorization-eval.ts`.

Hosted providers, both on free tiers with no card (switch with `AI_PROVIDER`, the rest of the
app does not change):

| `AI_PROVIDER` | Key (`.env`)                                                                              | Default model        | Notes                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `groq`        | `GROQ_API_KEY` from [console.groq.com/keys](https://console.groq.com/keys)                | `openai/gpt-oss-20b` | Strict structured output; inputs not retained by default; free plan about 100 requests a day                               |
| `gemini`      | `GEMINI_API_KEY` from [AI Studio](https://aistudio.google.com/apikey), no billing account | `gemini-3.8-flash`   | Free-tier prompts may be used by Google to improve its products; users in the EEA, UK or Switzerland require the paid tier |

When the free quota runs out (HTTP 429), or the provider times out, the feature answers "temporarily
unavailable" instead of failing the page. There is no automatic failover to another provider:
switching is manual (change `AI_PROVIDER` and its key, redeploy), and the privacy page follows.
`AI_PROVIDER=fake` answers by keyword without any model
(tests). The demo account never sees the feature: it is read-only and must not spend the shared
quota. Production refuses `ollama` and `fake`: there is no Ollama server next to a
serverless function.

### Translations

- `npm start` runs the English app. For Ukrainian: `npx nx serve web --configuration=development-uk`.
- A new text in the UI: mark it (`i18n` in a template, `` $localize`…` `` in code), run
  `npx nx run web:extract-i18n` (updates `apps/web/src/locale/messages.xlf`), then add its
  `<target>` to `messages.uk.xlf`. The production build stops on a text without a translation.
- Hosting: the server must answer `/uk/*` with `/uk/index.html` (and everything else with
  `/index.html`), so a reload deep inside the Ukrainian app gets the Ukrainian bundle.

## Deploy

One Vercel project serves everything from one domain, so there is no CORS to configure:

- the Angular bundles as static files (English at `/`, Ukrainian at `/uk/`);
- the NestJS API as one serverless function behind `/api/*` (`api/index.js` →
  `apps/api/src/serverless.ts`): the app is built once per function instance and reused;
- Postgres on Neon, in the same region as the function.

Each deploy runs `tools/vercel-build.sh`: `prisma migrate deploy` over the direct (unpooled)
connection, the idempotent demo seed, then `nx build` of the web app and the API. Only `main`
deploys (`vercel.json`); the rewrites send `/uk/*` to the Ukrainian `index.html` and the rest to
the English one. Settings come from environment variables set in the Vercel project, never from
the repository:

| Variable                                         | What it is                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED`          | Added by the Neon integration                                         |
| `JWT_SECRET`                                     | Long random value; the API refuses to start in production without it  |
| `EMAIL_PROVIDER`                                 | `resend` (the API refuses to start with `console` in production)      |
| `RESEND_API_KEY`, `MAIL_FROM`                    | Resend key and sender (`Ledger AI <noreply@domain>`, domain verified) |
| `APP_URL`                                        | The site's URL, for links in emails                                   |
| `REGISTRATION`                                   | Optional: `closed` stops new sign-ups                                 |
| `CRON_SECRET`                                    | Long random value; Vercel Cron sends it to `/api/cron/daily`          |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`       | Optional, for GitHub sign-in                                          |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`   | Optional, for LinkedIn sign-in                                        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`       | Optional, for Google sign-in                                          |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`     | Cloudflare Turnstile; the API refuses to start in production without  |
| `AI_PROVIDER`, `GROQ_API_KEY` / `GEMINI_API_KEY` | Optional: `groq` or `gemini` and its key turn AI suggestions on       |

## Scaling

The API keeps no state between requests, so Vercel scales it out: each concurrent import gets a
function instance of its own. What could give way first, and what is done about it:

- **Writes per import.** Rows go in with one `INSERT … ON CONFLICT DO NOTHING`; own transfers and
  P2P payments are marked with one `UPDATE … WHERE id IN (…)`, not a round trip per row.
- **Rate limits across instances.** Sign-in (10/min per IP) and imports (60/min per user, preview
  and commit together) are counted in Postgres (`rate_limits`, one atomic upsert per hit), so they
  hold however many instances run. The generous global limit (300/min per IP) stays in memory: a
  database write on every request would cost more than it protects.
- **NBU outside the user's request.** A daily Vercel Cron (`/api/cron/daily`) caches today's rates
  and backfills the history to 2015, so an import seldom waits for NBU or fails when it is down.
- **Limits by design.** 2 MB per file, parsed in memory; 60 s per request; 3 database connections
  per instance, through Neon's pooler.

**Load test** (`tools/load/`, synthetic Monobank statements only): 30 users at once, each importing
20 half-year files (~205 KB, ~2 300 rows each, 5 years of history), preview then commit, against
one local API process and a local Postgres:

|                           | before (per-row UPDATEs) | after (one UPDATE)   |
| ------------------------- | ------------------------ | -------------------- |
| commit p50 / p95 / max    | 15.3 / 33.3 / 37.3 s     | 12.9 / 22.0 / 22.9 s |
| errors                    | 0 of 1 200               | 0 of 1 200           |
| one user, 20 files in all | 26.4 s                   | 19.1 s               |

1.4 million rows went in per run. Throughput was the same (1.6 files/s): one Node process on one
core was the limit, which Vercel removes by running an instance per request; the latencies above
are that queue, not the database. The "before" run used a database already holding the "after"
run's rows, so it had slightly harder conditions. Not measured yet: the same test against a Neon
branch through a preview deployment, the real ceiling of the database.

For the AI features, already in place: one request per click (at most 50 names), per-user and
app-wide daily limits, and a per-user cache of answers, so a name goes to the model once. Next,
if usage grows: a job queue for LLM calls (batched, in the background), and a merchant →
category cache shared by all users for well-known brands (it saves tokens, but a description can
be a person's name, so it would need care).

## Design notes

- **Money in minor units.** Amounts are integers in kopecks/cents, never floats.
- **One currency on screen.** Every amount is shown in UAH, what actually left the card (Monobank
  gives it per row). The original charge (150 000 IDR) is a tooltip on hover and keyboard focus,
  linked by `aria-describedby`; on touch screens, with no hover, a small line under the amount.
- **Users are a tenant boundary in the repository.** Every repository method takes the owner's
  id, taken from the verified JWT, never from the request body; another user's row id behaves like
  a missing one (404). Row hashes are unique per user. A contract test runs this against Postgres.
- **Passwords**: scrypt (N=2^17, r=8, p=1) with a per-password salt, constant-time comparison,
  and a dummy hash for unknown emails so response time does not reveal who has an account.
  Sign-in routes are rate-limited (10 per minute per IP), counted in Postgres so the limit holds
  across every function instance.
- **Password reset without new tables.** The link is a short-lived JWT (1 h) holding a
  fingerprint of the current password hash, signed with the email-link key and a `purpose` claim
  (a confirmation link is never a reset link, nor the other way round). Setting the password
  changes the hash, so the link is spent after one use, with nothing stored. The reset ends every
  session (whoever knew the old password is out; an access token already issued lives out its
  15 minutes) and confirms the email, since opening the link proves the mailbox.
  `POST /auth/forgot-password` answers 204 for any email, so it tells nobody which emails exist;
  an account that signs in only with a provider gets a link too, and the password becomes a
  second way in.
- **A CAPTCHA on sign-up, checked on the server.** The rate limit counts per IP; bots spread over
  many IPs pass it, so sign-up also needs a Cloudflare Turnstile token. The widget alone proves
  nothing (a bot posts to the API directly): `POST /auth/register` sends the token, the secret and
  the client IP to Cloudflare's `siteverify` before any password hashing or mail, so a refused
  request costs no scrypt and sends nothing. A token works once, so the form asks for a new one
  after every attempt. Cloudflare unreachable → 503, never an unchecked sign-up (fail closed).
  The site key comes from `GET /auth/config`, and Cloudflare's script loads only on the sign-up
  page. Sign-in has none, and neither do provider sign-ins: an account there needs a Google,
  GitHub or LinkedIn identity, which is a bot barrier of its own.
- **Email confirmation against account pre-hijacking.** With open sign-up, anyone could register
  someone else's email with a password; since a provider sign-in links to the account with the same
  email, the real owner would later land in the stranger's account. So a password account works
  only after the link mailed to it is opened, and a provider sign-in on an unconfirmed account
  drops its password before linking. The link is a JWT signed with a key derived from
  `JWT_SECRET` (never usable as an access token), bound to the current password so a later
  sign-up voids older links, and carried in the URL fragment, which never reaches a server log.
  Sign-up answers the same whether the email is new or taken; the owner gets a "you already have
  an account" mail instead. Mail goes through an `EmailSender` interface (console or Resend,
  picked by `EMAIL_PROVIDER` and checked at startup), so another provider is one more class.
- **Sign-in providers in one table.** `oauth_accounts(provider, subject, user_id)`, keyed by the
  provider's stable account id, never the email (it can change there); one user can link several
  providers. Every provider goes through one method: the linked account if there is one, else
  the account with the same email (only if the provider verified it), else a new account.
- **Redirect sign-in (Google, GitHub, LinkedIn).** The authorization code flow runs on the server, so the client
  secret never reaches the browser: `/api/auth/<provider>/start` sets a random `state` in an
  httpOnly, SameSite=Lax cookie and redirects to the provider; the callback checks that state in
  constant time (a forged callback cannot sign a visitor into someone else's account), trades the
  code for the provider's account id and a verified email, and redirects to
  `/login/callback#token=…`.
  The token travels in the fragment, which never reaches a server or a log, and the page takes it
  out of the address bar at once. Every button is our own: no provider script or iframe on the
  sign-in page (Google used to be its Identity Services button; its `sub` is the same, so accounts
  linked then keep working).
- **Statement files are never stored.** Uploads stay in memory for one request, errors name only
  line numbers, and the server logs no row content.
- **Own transfers are not spending.** A top-up from Wise to Monobank shows up in both statements;
  it is flagged `isTransfer` and excluded from totals. The bank cannot say which transfers are own:
  MCC 4829 covers a jar top-up and paying a bike rental alike. So the flag comes from the user's
  **rules** (exact description → category and/or own transfer), never from a guess. Saving a rule
  upserts it and rewrites the matching rows in one DB transaction; a `CHECK` constraint keeps a
  rule from changing nothing. Cash withdrawals (MCC 6010/6011) are spending, in their own category:
  cash is not tracked note by note.
- **Swappable data source.** Components depend on the abstract `TransactionsRepository`;
  `app.config.ts` picks the HTTP implementation, unit tests pass a fake.
- **Deleting an account is one statement.** Every table that belongs to a user references
  `users(id)` with `ON DELETE CASCADE` (transactions, rules, P2P orders, provider links, sessions),
  so `DELETE /api/auth/me` removes the user row and Postgres removes the rest in the same
  transaction; an integration test checks that nothing of that user is left and nobody else's row
  is touched. The confirmation (password or email) goes in the request body, never the URL; the demo is
  refused. The access token already issued expires within 15 minutes and finds no data.
- **Auth on both sides.** The API guards every route with a JWT (`@Public()` opts out); the web
  guard only redirects to the login page, which is UX, not security.
- **Sessions: a short access token in memory, a refresh token in an httpOnly cookie.** The
  15-minute JWT is never stored, so an injected script has no token to read; the refresh token
  (`<session id>.<secret>`) is in an httpOnly, SameSite=Strict cookie scoped to `/api/auth`, and
  the `sessions` table keeps only its sha256 hash. On start the app trades the cookie for an
  access token, so a reload or an installed app reopened on an iPhone (which clears
  sessionStorage) stays signed in; on a 401 it refreshes once and retries the request, and only a
  refused refresh sends the user to sign in, then back where they were. Every refresh rotates the
  token and moves the 30-day idle deadline. The previous token is accepted for 60 s (two tabs
  refreshing at once, a compare-and-set in SQL decides which one rotates); presented later, it is
  a stolen copy, and the session ends. Sign-out ends the device's session on the server. The
  read-only demo gets no session: its token stays in sessionStorage for the tab.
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
- **Privacy first.** Real statements never go to the repo; AI features send the minimum data
  needed (merchant names now, aggregated totals for the chat), not raw transactions.

## Roadmap (MVP)

1. **Transactions API**: cash entries and a filterable feed, spending summary. ✅
   - Periods ✅: a month, a year, a custom range or all time, for years of
     history. The server filters, pages (100 rows, "Show more") and sums: `GET /api/transactions`
     and `/summary` take `from`/`to` (or `month`), the summary adds spending per month (empty
     months as 0) for the per-month bars and the monthly average; `/months` feeds the picker.
2. **PostgreSQL + Prisma**: docker-compose, first migration, repository behind the service. ✅
3. **Statement import**: CSV parsers for Monobank, Wise and Binance; detect own transfers;
   deduplicate re-imported rows by a row hash.
   - Monobank parser ✅: columns found by header name, Kyiv wall-clock time → UTC with DST,
     exact decimal → minor units, MCC → category, sha256 row hash (the balance after the operation
     tells identical rows apart). Any currency (IDR on a Bali card payment), amounts in `BIGINT`.
     English or Ukrainian export; UAH, USD and EUR cards (a USD or EUR card's amount is priced in
     UAH at the NBU rate of the day, the merchant's currency stays as the original).
   - Transfers between own Monobank cards ✅: after each Monobank import, money out on one card and
     the same money in on another within 2 minutes (black → white, buying dollars with hryvnias;
     across currencies the UAH amounts within 3 %) are marked as own transfers. Only pairs with a
     row new in that import, and a rule saying "not a transfer" wins, so manual fixes stay.
   - Import API and page ✅: `POST /api/imports/preview` and `POST /api/imports` (multipart, 2 MB,
     parsed in memory, the file is never stored). Stateless two-step flow: the preview writes nothing,
     the commit re-sends the file and inserts with `ON CONFLICT DO NOTHING` on the row hash, so it is
     idempotent (a retry or double click adds nothing twice).
   - Own transfers ✅: per-user description rules (`GET/POST /api/rules`, `DELETE /api/rules/:id`),
     applied to existing rows when saved and to every import; row editor and a Rules page.
   - NBU exchange rates ✅: Wise and Binance statements have no UAH amount, so it is computed at
     the official rate of the booking day (Kyiv date). Cached in the `exchange_rates` table, shared
     by all users: a day is fetched once from bank.gov.ua and kept, since a past rate never changes;
     a day not published yet is not cached. Many missing days come in one range request (a year of
     every currency in ~3 s instead of ~365 daily requests), a few day by day. Exact decimal math in BigInt,
     USDT/USDC priced as USD, NBU down → 503 instead of a half-converted import. A cash entry
     (`POST /api/transactions`) uses the same rates; when its day has none yet (today, before NBU
     sets it) it takes the latest one of the week before, instead of being refused.
   - ₴ / $ toggle ✅: `GET /api/transactions` and `/summary` take `displayCurrency=USD`. A row in
     dollars (or USDT) keeps its exact amount, the rest is the UAH amount ÷ the USD rate of its
     Kyiv booking day. Sums stay in SQL (a `LATERAL` join to the rate cache, the latest rate on or
     before the day); the days a query needs are fetched from NBU first, once, then cached.
   - Wise parser ✅ (checked with `tools/wise-check.ts` on real USD and IDR statements): one CSV
     per currency balance; dedup by Wise's own id + currency (a conversion has the same id in both
     balances). Fees always end up as a row of their own ("Wise fee", spending), whichever way the
     statement was exported (fees included or shown separately), so the two styles never
     duplicate each other; a conversion between own balances is an own transfer. A transfer the
     receiving bank rejected comes back under the same id: the pair is marked "↩ returned" and
     counts nowhere (neither spending nor income), the fee stays spending unless it was refunded
     too. The category stays what was paid for, and a rule cannot make a returned pair count. Times are local, in the zone
     the file was exported in (found by matching Wise credits with Binance P2P orders), so the
     Import page asks for it, as for Binance.
   - Binance parser ✅ (checked with `tools/binance-check.ts` on a real export: every line
     parsed, the Spot ↔ Funding moves all cancel out in pairs):
     the transaction history export (Ukrainian or English headers). Deposits are income, P2P buys
     and sells are own transfers keyed by the order number, moves between the user's own Spot and
     Funding wallets are left out. Binance writes times in the zone picked at export without saying
     which, so the Import page asks for it (default: this device's, as Binance does) and the server
     stores UTC: the same deposit exported from Bali or from Kyiv stays one row.
   - The bank is recognized from the header row (the three formats share no column names), so
     Import has no bank picker; an unknown or changed format is refused with a clear message,
     never parsed as the wrong bank.
   - Several files at once ✅: the page reads each picked file in turn (one short request per file,
     so no job queue is needed) and imports them one after another; repeats across files are skipped
     by the row hash.
   - P2P trades ✅ (checked with `tools/p2p-check.ts` on real files: 6 of 6 sells found their
     Wise credit): the Binance P2P order history gives each trade's fiat side. Orders are kept in
     `p2p_orders`, and after every import the matcher looks for the payment of each unmatched
     one: same currency, exactly the order's total (in for a sale, out for a purchase), from 15 min
     before to 3 h after the order, closest first, one payment per trade. The payment becomes an
     own transfer, so selling one's USDT is not income. Import order does not matter, and the P2P
     preview shows which payment each trade was matched with.
   - Wallets ✅: `wallets` (CRUD at `/api/wallets`, unique name per user) and `wallet_id` on each
     row (`ON DELETE SET NULL`), plus the card balance after each row for the balance chain. The
     Monobank preview suggests the wallet (overlap → balance chain → the only one), the commit
     takes `walletId` and reports `moved`; Wise and Binance get a wallet per currency. The feed
     and the summary take `?wallets=`, the row editor moves a row, the account page renames and
     deletes.
4. **AI categorization**: the LLM sees only the merchant name, the user confirms the suggestion. ✅
   Groq, Gemini or a local Ollama behind one port; structured output, validated; daily limits,
   answer cache and token accounting; accept, change, skip or accept all; an accepted suggestion
   is a rule.
5. **AI spending chat**: streaming over SSE, tools `getSpendingSummary` / `findTransactions`.

## Ideas after the MVP

- **Automatic failover between AI providers.** Today one provider answers and a failure is a 503
  (switching is manual). A `FallbackCategorySuggester` (a composite behind the same port) could try
  a second provider on `AiUnavailableError` only, never on a bad answer, record usage under the one
  that answered, and later skip a failing provider for a while (circuit breaker). Worth it only
  when the fallback has the same data terms as the primary: failing over to Gemini's free tier
  would send names to Google without the user noticing, so the privacy page would have to name
  both providers all the time.
- **Monobank personal API as an import source** (instead of, or next to, CSV statements).
  A personal token from [api.monobank.ua](https://api.monobank.ua) gives read-only access to your
  own accounts: `GET /personal/client-info` lists accounts, `GET /personal/statement/{account}/{from}/{to}`
  returns transactions as JSON with a documented, stable shape (amounts already in minor units,
  MCC, Unix time, ISO 4217 numeric currency codes, an `id` that makes deduplication trivial).
  Limits to design around: one request per 60 s and at most ~31 days per request, so a history
  backfill is a slow background job; a webhook can push new transactions as they happen.
  The token is a secret: `.env` only, never in the repo or logs. Check the current docs before
  building it: these details are from memory.
- **Two views of the feed.** The current list grouped by day stays the default; a second view shows
  a chart of spending: cumulative spending through the month against the budget line, and a
  breakdown by category. A toggle switches between them, and both use the same filters.
- **A monthly subscription.** Sign-up is open; next, a paid plan (Stripe Checkout + webhooks, a
  `subscriptions` table with the period end; an expired plan turns the account read-only, data is
  never deleted). Needs terms, a privacy policy and a support address before taking money.
- **Family budget.** A _household_ that users join by invitation (a link or an email, accepted by
  the invitee). Rather than a separate page, one switch in the header: **Me / Family**. The same
  feed, summary and budget then show everyone's rows together, with a filter by member.
  - Each member has a color (for example me blue, my wife pink, a child green), picked from a
    palette checked for contrast in light and dark themes and changeable in the household
    settings. A row shows it as a colored stripe on the left plus the member's initial: color is
    never the only cue (color-blind users, grayscale screens), and the initial is also read out
    by screen readers ("Olena: Silpo, −250 ₴"). The summary can split each category bar by member
    in the same colors. Each person still owns their rows and imports; the household only grants viewing.
  - Salaries and spending of both partners. **Money moved between members is never spending or
    income, in any view**: a purchase is spending of whoever paid it, at the moment the money
    leaves the household. Otherwise 2 000 ₴ sent to a partner who buys groceries with it would
    count twice (the transfer and the groceries).
    - Family view: every member's purchases; transfers between members are not shown at all.
    - Personal view: one's own purchases, plus a separate line "sent to the family 12 000 ₴" /
      "received from the family 12 000 ₴", so a member's contribution is visible and not mixed
      with their spending.
    - A transfer gets a kind instead of the single `isTransfer` flag: _own_ (between one's own
      accounts) or _household_ (between members), and a `transfer_links` table keeps which rows
      form a pair (shown in the UI, and a wrong pair can be undone).
  - Finding household transfers, automatic first:
    1. The pair matcher, as between one's own cards: money out on one member's account and the
       same money in on another's. Monobank to Monobank within 2 minutes; to another bank a wider
       window with an exact amount only.
    2. Until the other half is imported, a description rule (Monobank names the recipient), so
       the sender's side is right at once.
    3. Manual corrections win, as they do today.

    Matching runs only inside one household, between members who accepted it, never across
    other users: the household is an explicit boundary next to the per-user one.

  - Size: no special case for two, every rule works for any number of members (partners,
    children, a grandparent). A server-side cap of 8 members per household keeps invitations
    from being abused and the member colors distinct.
  - **Pitfall: one account, two importers.** Some accounts are seen by two people: a card the
    bank issues to a partner on the owner's account (the partner's purchases show up in the
    owner's statement), or a Wise account both spouses log into. If both import its statement,
    every row of it is in the family view twice. Deduplication is per user today, so it would not
    catch this. Plan: an account belongs to one member; an import notices rows another member
    already has (the fingerprint is the same: it comes from the row, or from the bank's id) and
    says so ("120 of these rows are already in Olena's import, skip them?"); the family view
    counts one fingerprint once. A card used only by its owner, or paying for a partner's
    purchase from one's own card, has no such problem: there is one statement and one row.
  - Roles: _adult_ (sees and edits the household budget) and _child_. A child account sees only
    its own pocket money: allowances an adult records ("50 ₴ every Monday"), its own spending and
    what is left, nothing from the adults' accounts. A stranger who borrows the child's phone sees
    nothing about the family.
  - Model: `households`, `household_members(household_id, user_id, role)`, `invitations` (token,
    expiry, one use). Every query keeps the user filter; the family view widens it to the member
    ids the role allows, checked on the server, never trusted from the client.
  - Optional: per-account sharing ("keep my Binance private") before everything is shared.
