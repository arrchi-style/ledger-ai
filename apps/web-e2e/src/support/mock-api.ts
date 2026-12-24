import type { Page, Route } from '@playwright/test';
import {
  budgetFor,
  buildDemoTransactions,
  monthsOf,
  toMonthKey,
  type CategoryId,
  type DisplayCurrency,
  type FeedTransaction,
  type MonthKey,
  type MonthlyBudget,
  type NewCashTransaction,
  type Transaction,
  type Wallet,
} from '@ledger-ai/shared/models';

/** One rate for every day: the per-day conversion is the API's job, tested there. */
const MOCK_UAH_PER_USD = 40;

function displayCurrencyOf(params: URLSearchParams): DisplayCurrency {
  return params.get('displayCurrency') === 'USD' ? 'USD' : 'UAH';
}

/** A row's amount in the display currency: dollars stay exact, the rest at the mock rate. */
function shownOf(t: Transaction, currency: DisplayCurrency): number {
  if (currency === 'UAH') return t.amountUahMinor;
  if (t.amount.currency === 'USD' || t.amount.currency === 'USDT')
    return t.amount.amountMinor;
  return Math.round(t.amountUahMinor / MOCK_UAH_PER_USD);
}

/** The API's filter, applied to the demo rows: period, sources, category, text. */
function filterOf(params: URLSearchParams): (t: Transaction) => boolean {
  const from = params.get('from');
  const to = params.get('to');
  const sources = params.get('sources')?.split(',') ?? [];
  const wallets = params.get('wallets')?.split(',') ?? [];
  const category = params.get('category');
  const query = (params.get('query') ?? '').toLowerCase();
  return (t) => {
    const month = toMonthKey(t.bookedAt);
    return (
      (!from || !to || (month >= from && month <= to)) &&
      (sources.length === 0 || sources.includes(t.source)) &&
      (wallets.length === 0 || wallets.includes(t.walletId ?? '')) &&
      (!category || t.category === category) &&
      t.description.toLowerCase().includes(query)
    );
  };
}

/** What GET /transactions/summary answers: real spending only, every month of the period. */
function summaryOf(
  rows: readonly Transaction[],
  params: URLSearchParams,
  budgets: readonly MonthlyBudget[],
) {
  const currency = displayCurrencyOf(params);
  const spending = rows.filter((t) => t.amountUahMinor < 0 && !t.isTransfer);
  const byCategory = new Map<CategoryId, { spent: number; count: number }>();
  const byMonth = new Map<MonthKey, number>();
  for (const t of spending) {
    const c = byCategory.get(t.category) ?? { spent: 0, count: 0 };
    byCategory.set(t.category, {
      spent: c.spent - shownOf(t, currency),
      count: c.count + 1,
    });
    const month = toMonthKey(t.bookedAt);
    byMonth.set(month, (byMonth.get(month) ?? 0) - shownOf(t, currency));
  }
  const from = params.get('from') as MonthKey | null;
  const to = params.get('to') as MonthKey | null;
  const period = from && to ? { from, to } : null;
  const months = period ? monthsOf(period) : [...byMonth.keys()].sort();
  const categories = [...byCategory]
    .map(([category, c]) => ({
      category,
      spentMinor: c.spent,
      count: c.count,
    }))
    .sort((a, b) => b.spentMinor - a.spentMinor);
  return {
    period,
    currency,
    totalSpentMinor: categories.reduce((s, c) => s + c.spentMinor, 0),
    byCategory: categories,
    byMonth: months.map((month) => {
      const budget = budgetFor(budgets, month);
      const budgetMinor = !budget
        ? null
        : budget.currency === currency
          ? budget.amountMinor
          : currency === 'UAH'
            ? budget.amountMinor * MOCK_UAH_PER_USD
            : Math.round(budget.amountMinor / MOCK_UAH_PER_USD);
      return { month, spentMinor: byMonth.get(month) ?? 0, budgetMinor };
    }),
  };
}

/**
 * A fake NestJS API inside the browser (page.route): the e2e suite tests the web app alone,
 * with no server or database, so it runs anywhere CI does. The API has its own tests.
 */

/** A registered user of the mock API. The demo signs in without a password. */
export const USER_EMAIL = 'me@example.com';
export const USER_PASSWORD = 'long enough pw';
/** The token in the confirmation link the mock "mails" after sign-up. */
export const VERIFY_TOKEN = 'mock-verify-token';

/** Unsigned JWT: the client only reads `exp`, it never checks signatures. */
export function fakeJwt(
  expiresInSeconds = 900,
  claims: Record<string, unknown> = {},
): string {
  const b64 = (v: object) =>
    Buffer.from(JSON.stringify(v)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'user-1', exp, ...claims })}.sig`;
}

/**
 * Who holds a session in each page, with the claims of their tokens: the mock's stand-in for
 * the httpOnly refresh cookie, which the app itself never sees.
 */
const sessions = new WeakMap<Page, Record<string, unknown>>();

/**
 * Start the page already signed in, as a device that signed in before: a session the app
 * restores on start (POST /api/auth/refresh), plus the hint that tells the app to try.
 */
export async function signIn(
  page: Page,
  claims: Record<string, unknown> = {},
): Promise<void> {
  sessions.set(page, claims);
  await page.addInitScript(() => localStorage.setItem('la.session', '1'));
}

interface MockOptions {
  /**
   * The server ends the session after the app has started: every authorized call answers
   * 401, and so does every refresh but the first (the one on start).
   */
  sessionExpired?: boolean;
  /**
   * AI category suggestions: on, answering with two suggestions (`ok`), on with those two already
   * stored from an earlier visit (`stored`), refusing with our daily limit (`limit`, 429) or with
   * the provider down (`unavailable`, 503). Unset: the feature is off.
   */
  ai?: 'ok' | 'stored' | 'limit' | 'unavailable';
  /**
   * The user's Monobank UAH wallets. The demo's Monobank rows are in the first one, and a
   * statement preview asks which card it is: a file named `black…` is suggested the first
   * wallet by its balances, any other gets no suggestion. Unset: no wallets, nothing asked.
   */
  wallets?: readonly Pick<Wallet, 'id' | 'name'>[];
}

/** What a test can read back from the mock after the page acted. */
export interface MockApi {
  /** The walletId of each import commit, in order (null: sent without one). */
  readonly committedWallets: readonly (string | null)[];
}

export async function mockApi(
  page: Page,
  options: MockOptions = {},
): Promise<MockApi> {
  const wallets: Wallet[] = (options.wallets ?? []).map((w) => ({
    ...w,
    source: 'monobank',
    currency: 'UAH',
  }));
  const transactions = buildDemoTransactions()
    .map((t) =>
      t.source === 'monobank' && wallets[0]
        ? { ...t, walletId: wallets[0].id }
        : t,
    )
    .sort((a, b) => b.bookedAt.localeCompare(a.bookedAt));
  /** Each commit's walletId, for the tests to check what the page sent. */
  const committedWallets: (string | null)[] = [];

  let refreshes = 0;
  let budgets: MonthlyBudget[] = [];
  // The server's stored AI answers: two names, asked about once.
  const aiAnswers = [
    { description: 'Haircut', category: 'beauty' },
    { description: 'Christmas market', category: 'shopping' },
  ];
  let aiAsked = options.ai === 'stored';
  const aiDismissed = new Set<string>();
  const aiList = () => ({
    suggestions: aiAsked
      ? aiAnswers.filter((a) => !aiDismissed.has(a.description))
      : [],
    unchecked: aiAsked ? 0 : aiAnswers.length,
  });
  const unauthorized = (route: Route) =>
    route.fulfill({
      status: 401,
      json: { message: 'Unauthorized', statusCode: 401 },
    });

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname === '/api/auth/refresh' && request.method() === 'POST') {
      const claims = sessions.get(page);
      refreshes += 1;
      if (!claims || (options.sessionExpired && refreshes > 1))
        return unauthorized(route);
      return route.fulfill({ json: { accessToken: fakeJwt(900, claims) } });
    }

    if (url.pathname === '/api/auth/logout' && request.method() === 'POST') {
      sessions.delete(page);
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/auth/login' && request.method() === 'POST') {
      const { email, password } = request.postDataJSON() as {
        email: string;
        password: string;
      };
      if (email === USER_EMAIL && password === USER_PASSWORD) {
        sessions.set(page, {});
        return route.fulfill({ json: { accessToken: fakeJwt() } });
      }
      return route.fulfill({
        status: 401,
        json: { message: 'Invalid credentials', statusCode: 401 },
      });
    }

    if (url.pathname === '/api/auth/config') {
      return route.fulfill({
        json: {
          registration: 'open',
          oauthProviders: ['google', 'github'],
        },
      });
    }

    if (url.pathname === '/api/auth/demo' && request.method() === 'POST') {
      return route.fulfill({
        json: { accessToken: fakeJwt(900, { demo: true }) },
      });
    }

    // Sign-up mails a link and signs no one in; the link's token is VERIFY_TOKEN here.
    if (url.pathname === '/api/auth/register' && request.method() === 'POST') {
      return route.fulfill({
        status: 202,
        json: { status: 'verification-sent' },
      });
    }

    if (
      url.pathname === '/api/auth/verify-email' &&
      request.method() === 'POST'
    ) {
      const { token } = request.postDataJSON() as { token: string };
      if (token === VERIFY_TOKEN) {
        sessions.set(page, {});
        return route.fulfill({ json: { accessToken: fakeJwt() } });
      }
      return route.fulfill({
        status: 400,
        json: {
          statusCode: 400,
          code: 'invalid-verification-link',
          message: 'This confirmation link is invalid or has expired.',
        },
      });
    }

    if (
      url.pathname === '/api/auth/resend-verification' &&
      request.method() === 'POST'
    ) {
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/auth/me' && request.method() === 'PATCH') {
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/auth/account') {
      return route.fulfill({
        json: { email: USER_EMAIL, hasPassword: true, hasProvider: false },
      });
    }

    if (url.pathname === '/api/auth/me' && request.method() === 'DELETE') {
      if (request.postDataJSON()?.password !== USER_PASSWORD)
        return route.fulfill({
          status: 403,
          json: {
            statusCode: 403,
            code: 'wrong-confirmation',
            message: 'The password does not match.',
          },
        });
      return route.fulfill({ status: 204 });
    }

    // Public, as on the server: the privacy notice reads it before anyone signs in.
    if (url.pathname === '/api/categorization/status' && options.ai) {
      return route.fulfill({ json: { enabled: true, provider: 'groq' } });
    }

    if (
      options.sessionExpired ||
      !request.headers()['authorization']?.startsWith('Bearer ')
    ) {
      return route.fulfill({
        status: 401,
        json: { message: 'Unauthorized', statusCode: 401 },
      });
    }

    // A cash entry, as the API: priced in UAH (1:1 here), kept for the next requests.
    if (url.pathname === '/api/transactions' && request.method() === 'POST') {
      const body = request.postDataJSON() as NewCashTransaction;
      const created: Transaction = {
        id: `cash-${transactions.length + 1}`,
        source: 'cash',
        ...body,
        amountUahMinor: body.amount.amountMinor,
        isTransfer: false,
        mcc: null,
      };
      transactions.push(created);
      transactions.sort((a, b) => b.bookedAt.localeCompare(a.bookedAt));
      return route.fulfill({ status: 201, json: created });
    }
    const cashId = /^\/api\/transactions\/([^/]+)$/.exec(url.pathname)?.[1];
    if (cashId && request.method() === 'DELETE') {
      const index = transactions.findIndex((t) => t.id === cashId);
      if (index < 0 || transactions[index].source !== 'cash')
        return route.fulfill({
          status: 400,
          json: {
            statusCode: 400,
            code: 'only-cash-deletable',
            message: 'Only cash',
          },
        });
      transactions.splice(index, 1);
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/transactions') {
      const page = Number(url.searchParams.get('page') ?? 1);
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const matching = transactions.filter(filterOf(url.searchParams));
      const currency = displayCurrencyOf(url.searchParams);
      const items: FeedTransaction[] = matching
        .slice((page - 1) * limit, page * limit)
        .map((t) => ({
          ...t,
          display: { amountMinor: shownOf(t, currency), currency },
        }));
      return route.fulfill({
        json: { items, total: matching.length, page, limit },
      });
    }

    if (url.pathname === '/api/transactions/summary') {
      const rows = transactions.filter(filterOf(url.searchParams));
      return route.fulfill({
        json: summaryOf(rows, url.searchParams, budgets),
      });
    }

    if (url.pathname === '/api/budgets' && request.method() === 'GET') {
      return route.fulfill({
        json: [...budgets].sort((a, b) =>
          a.fromMonth.localeCompare(b.fromMonth),
        ),
      });
    }

    const budgetPath = /^\/api\/budgets\/(\d{4}-\d{2})$/.exec(url.pathname);
    if (budgetPath && request.method() === 'PUT') {
      const fromMonth = budgetPath[1] as MonthKey;
      const body = request.postDataJSON() as Omit<MonthlyBudget, 'fromMonth'>;
      const saved = { fromMonth, ...body };
      budgets = [...budgets.filter((b) => b.fromMonth !== fromMonth), saved];
      return route.fulfill({ json: saved });
    }
    if (budgetPath && request.method() === 'DELETE') {
      budgets = budgets.filter((b) => b.fromMonth !== budgetPath[1]);
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/transactions/months') {
      const months = [
        ...new Set(transactions.map((t) => toMonthKey(t.bookedAt))),
      ];
      return route.fulfill({ json: months.sort().reverse() });
    }

    if (url.pathname === '/api/transactions/description-count') {
      const description = url.searchParams.get('description');
      return route.fulfill({
        json: {
          count: transactions.filter((t) => t.description === description)
            .length,
        },
      });
    }

    if (url.pathname === '/api/rules/batch' && request.method() === 'POST') {
      const { rules } = request.postDataJSON() as {
        rules: { description: string; category?: string }[];
      };
      return route.fulfill({
        json: {
          rules: rules.map((r, i) => ({
            id: `rule-${i + 1}`,
            description: r.description,
            category: r.category ?? null,
            isTransfer: null,
            createdAt: '2026-12-24T00:00:00.000Z',
          })),
          updated: transactions.filter((t) =>
            rules.some((r) => r.description === t.description),
          ).length,
        },
      });
    }

    if (url.pathname === '/api/rules' && request.method() === 'POST') {
      const body = request.postDataJSON() as {
        description: string;
        category?: string;
        isTransfer?: boolean;
      };
      return route.fulfill({
        json: {
          rule: {
            id: 'rule-1',
            description: body.description,
            category: body.category ?? null,
            isTransfer: body.isTransfer ?? null,
            createdAt: '2026-12-18T00:00:00.000Z',
          },
          updated: transactions.filter(
            (t) => t.description === body.description,
          ).length,
        },
      });
    }

    if (url.pathname === '/api/categorization/suggestions' && options.ai) {
      if (request.method() === 'GET') return route.fulfill({ json: aiList() });
      if (options.ai === 'limit')
        return route.fulfill({
          status: 429,
          json: { message: 'Daily limit', statusCode: 429 },
        });
      if (options.ai === 'unavailable')
        return route.fulfill({
          status: 503,
          json: { message: 'Unavailable', statusCode: 503 },
        });
      aiAsked = true;
      return route.fulfill({ json: aiList() });
    }

    if (
      url.pathname === '/api/categorization/suggestions/dismiss' &&
      options.ai
    ) {
      const { description } = request.postDataJSON() as {
        description: string;
      };
      aiDismissed.add(description);
      return route.fulfill({ status: 204 });
    }

    if (url.pathname === '/api/transactions/merchants') {
      const needle = (url.searchParams.get('query') ?? '').toLowerCase();
      const names = [...new Set(transactions.map((t) => t.description))]
        .filter((n) => n.toLowerCase().includes(needle))
        .sort()
        .slice(0, 8);
      return route.fulfill({ json: names });
    }

    if (url.pathname === '/api/wallets' && request.method() === 'GET') {
      return route.fulfill({
        json: [...wallets].sort((a, b) => a.name.localeCompare(b.name)),
      });
    }
    if (url.pathname === '/api/wallets' && request.method() === 'POST') {
      const body = request.postDataJSON() as Omit<Wallet, 'id'>;
      if (wallets.some((w) => w.name === body.name))
        return route.fulfill({
          status: 409,
          json: {
            statusCode: 409,
            code: 'wallet-name-taken',
            message: 'A wallet with this name exists',
          },
        });
      const made = { ...body, id: `wallet-${wallets.length + 1}` };
      wallets.push(made);
      return route.fulfill({ status: 201, json: made });
    }

    // Statement import: a fixed answer, whatever file was uploaded.
    if (url.pathname === '/api/imports/preview') {
      const fileName = /filename="([^"]*)"/.exec(request.postData() ?? '')?.[1];
      const suggested = fileName?.startsWith('black') ? wallets[0] : undefined;
      return route.fulfill({
        json: {
          ...(options.wallets && {
            wallet: {
              suggestedId: suggested?.id ?? null,
              reason: suggested ? 'balance' : null,
              source: 'monobank',
              currency: 'UAH',
            },
          }),
          source: 'monobank',
          newCount: 1,
          duplicateCount: 1,
          errors: [],
          rows: [
            {
              line: 2,
              bookedAt: '2026-11-14T17:42:10.000Z',
              description: 'Warung Makan Sari',
              amount: { amountMinor: -16_500_000, currency: 'IDR' },
              amountUahMinor: -41_250,
              category: 'restaurants',
              isTransfer: false,
              returned: false,
              duplicate: false,
            },
            {
              line: 3,
              bookedAt: '2026-11-13T06:00:00.000Z',
              description: 'Kopi Kenangan',
              amount: { amountMinor: -2_200_000, currency: 'IDR' },
              amountUahMinor: -5_500,
              category: 'restaurants',
              duplicate: true,
            },
          ],
        },
      });
    }
    if (url.pathname === '/api/imports' && request.method() === 'POST') {
      const walletId = /name="walletId"\r\n\r\n([^\r]*)/.exec(
        request.postData() ?? '',
      )?.[1];
      committedWallets.push(walletId ?? null);
      return route.fulfill({
        json: { inserted: 1, duplicates: 1, errors: [] },
      });
    }

    return route.fulfill({
      status: 404,
      json: { message: 'Not found in mock', statusCode: 404 },
    });
  });
  return { committedWallets };
}
