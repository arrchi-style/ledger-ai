import type { Page, Route } from '@playwright/test';
import {
  buildDemoTransactions,
  type Transaction,
} from '@ledger-ai/shared/models';

/**
 * A fake NestJS API inside the browser (page.route): the e2e suite tests the web app alone,
 * with no server or database, so it runs anywhere CI does. The API has its own tests.
 */

export const DEMO_EMAIL = 'demo@ledger.local';
export const DEMO_PASSWORD = 'demo-password';
const TOKEN_KEY = 'la.accessToken';

/** Unsigned JWT: the client only reads `exp`, it never checks signatures. */
export function fakeJwt(expiresInSeconds = 900): string {
  const b64 = (v: object) =>
    Buffer.from(JSON.stringify(v)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'demo-user', exp })}.sig`;
}

/** Start the page already signed in (token in sessionStorage before the app boots). */
export async function signIn(page: Page): Promise<void> {
  await page.addInitScript(
    ([key, token]) => sessionStorage.setItem(key, token),
    [TOKEN_KEY, fakeJwt()] as const,
  );
}

interface MockOptions {
  /** Every authorized call answers 401, as when the token has expired on the server. */
  sessionExpired?: boolean;
}

export async function mockApi(
  page: Page,
  options: MockOptions = {},
): Promise<void> {
  const transactions = buildDemoTransactions().sort((a, b) =>
    b.bookedAt.localeCompare(a.bookedAt),
  );

  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.pathname === '/api/auth/login' && request.method() === 'POST') {
      const { email, password } = request.postDataJSON() as {
        email: string;
        password: string;
      };
      return email === DEMO_EMAIL && password === DEMO_PASSWORD
        ? route.fulfill({ json: { accessToken: fakeJwt() } })
        : route.fulfill({
            status: 401,
            json: { message: 'Invalid credentials', statusCode: 401 },
          });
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

    if (url.pathname === '/api/transactions') {
      const page = Number(url.searchParams.get('page') ?? 1);
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const items: Transaction[] = transactions.slice(
        (page - 1) * limit,
        page * limit,
      );
      return route.fulfill({
        json: { items, total: transactions.length, page, limit },
      });
    }

    if (url.pathname === '/api/transactions/merchants') {
      const needle = (url.searchParams.get('query') ?? '').toLowerCase();
      const names = [...new Set(transactions.map((t) => t.description))]
        .filter((n) => n.toLowerCase().includes(needle))
        .sort()
        .slice(0, 8);
      return route.fulfill({ json: names });
    }

    // Statement import: a fixed answer, whatever file was uploaded.
    if (url.pathname === '/api/imports/preview') {
      return route.fulfill({
        json: {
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
      return route.fulfill({
        json: { inserted: 1, duplicates: 1, errors: [] },
      });
    }

    return route.fulfill({
      status: 404,
      json: { message: 'Not found in mock', statusCode: 404 },
    });
  });
}
