import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { validationPipe } from '../configure-app';
import { buildDemoTransactions } from '@ledger-ai/shared/models';
import { AUTH_OPTIONS } from './auth/auth.options';
import { AuthModule } from './auth/auth.module';
import { BudgetsRepository } from './budgets/budgets.repository';
import { InMemoryBudgetsRepository } from './budgets/in-memory-budgets.repository';
import { InMemoryWalletsRepository } from './wallets/in-memory-wallets.repository';
import { WalletsRepository } from './wallets/wallets.repository';
import { EmailSender, type EmailMessage } from './email/email-sender';
import { ExchangeRatesRepository } from './exchange-rates/exchange-rates.repository';
import { InMemoryExchangeRatesRepository } from './exchange-rates/in-memory-exchange-rates.repository';
import { RateSource } from './exchange-rates/rate-source';
import { FakeRateSource } from './exchange-rates/testing/fake-rate-source';
import { ImportsModule } from './imports/imports.module';
import { InMemoryP2pOrdersRepository } from './p2p/in-memory-p2p-orders.repository';
import { P2pOrdersRepository } from './p2p/p2p-orders.repository';
import { InMemoryTransactionsRepository } from './transactions/in-memory-transactions.repository';
import { TransactionsModule } from './transactions/transactions.module';
import { TransactionsRepository } from './transactions/transactions.repository';
import { InMemorySessionsRepository } from './auth/sessions/in-memory-sessions.repository';
import { SessionsRepository } from './auth/sessions/sessions.repository';
import {
  AiUsageStore,
  InMemoryAiUsageStore,
} from './categorization/ai-usage.store';
import { CategorizationModule } from './categorization/categorization.module';
import { CATEGORIZATION_OPTIONS } from './categorization/categorization.options';
import { CategorySuggestionsRepository } from './categorization/category-suggestions.repository';
import { InMemoryCategorySuggestionsRepository } from './categorization/in-memory-category-suggestions.repository';
import { InMemoryUsersRepository } from './users/in-memory-users.repository';
import { DEMO_USER_ID } from './users/user';
import { UsersRepository } from './users/users.repository';
import {
  InMemoryRateLimitStore,
  RateLimitStore,
} from './rate-limit/rate-limit.store';

/**
 * The whole request path (global guards, validation, controllers, services) with in-memory
 * storage: proves the rules that span modules. Each user sees only their rows; the demo reads
 * but cannot write or upload.
 */
describe('API (HTTP, in-memory storage)', () => {
  let app: INestApplication;
  let sent: EmailMessage[];
  const statement = readFileSync(
    join(__dirname, 'imports/parsers/fixtures/monobank-en.csv'),
  );

  beforeEach(async () => {
    sent = [];
    const moduleRef = await Test.createTestingModule({
      imports: [
        AuthModule,
        TransactionsModule,
        ImportsModule,
        CategorizationModule,
      ],
    })
      // AI: the keyword fake, no network, no database.
      .overrideProvider(CATEGORIZATION_OPTIONS)
      .useValue({ provider: 'fake' })
      .overrideProvider(AiUsageStore)
      .useValue(new InMemoryAiUsageStore())
      .overrideProvider(CategorySuggestionsRepository)
      .useValue(new InMemoryCategorySuggestionsRepository())
      .overrideProvider(RateLimitStore)
      .useValue(new InMemoryRateLimitStore())
      .overrideProvider(UsersRepository)
      .useValue(
        new InMemoryUsersRepository([
          {
            id: DEMO_USER_ID,
            email: 'demo@ledger.local',
            passwordHash: null,
            isDemo: true,
            emailVerifiedAt: new Date(),
          },
        ]),
      )
      .overrideProvider(SessionsRepository)
      .useValue(new InMemorySessionsRepository())
      .overrideProvider(TransactionsRepository)
      .useValue(
        new InMemoryTransactionsRepository(
          buildDemoTransactions(),
          DEMO_USER_ID,
        ),
      )
      .overrideProvider(ExchangeRatesRepository)
      .useValue(new InMemoryExchangeRatesRepository())
      .overrideProvider(BudgetsRepository)
      .useValue(new InMemoryBudgetsRepository())
      .overrideProvider(WalletsRepository)
      .useValue(new InMemoryWalletsRepository())
      .overrideProvider(P2pOrdersRepository)
      .useValue(new InMemoryP2pOrdersRepository())
      .overrideProvider(RateSource)
      .useValue(new FakeRateSource())
      .overrideProvider(AUTH_OPTIONS)
      .useValue({
        registration: 'open',
        google: null,
        emailTokenSecret: 'email-secret',
        github: null,
        linkedin: null,
      })
      .overrideProvider(EmailSender)
      .useValue({ send: async (m: EmailMessage) => void sent.push(m) })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(validationPipe());
    await app.init();
  });

  afterEach(() => app.close());

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  /** The form, then the link from the mail: what a person does to get an account. */
  async function register(email: string): Promise<string> {
    const res = await http()
      .post('/auth/register')
      .send({ email, password: 'long enough pw' })
      .expect(202);
    expect(res.body).toEqual({ status: 'verification-sent' });
    const token = sent
      .filter((m) => m.to === email)
      .at(-1)
      ?.text.match(/verify-email#token=(\S+)/)?.[1];
    const verified = await http()
      .post('/auth/verify-email')
      .send({ token })
      .expect(200);
    return verified.body.accessToken;
  }

  const upload = (path: string, token: string) =>
    http()
      .post(path)
      .set(bearer(token))
      .field('source', 'monobank')
      .attach('file', statement, 'statement.csv');

  it('lets the demo read its data but not write or upload anything', async () => {
    const { body } = await http().post('/auth/demo').expect(200);
    const demo = body.accessToken;

    const feed = await http()
      .get('/transactions')
      .set(bearer(demo))
      .expect(200);
    expect(feed.body.total).toBe(buildDemoTransactions().length);

    const refused = await upload('/imports/preview', demo).expect(403);
    expect(refused.body.code).toBe('demo-read-only');
    await http()
      .post('/transactions')
      .set(bearer(demo))
      .send({
        bookedAt: '2026-12-01T10:00:00Z',
        description: 'Coffee',
        amount: { amountMinor: -5000, currency: 'UAH' },
        category: 'restaurants',
      })
      .expect(403);
    const someId = feed.body.items[0].id;
    await http()
      .patch(`/transactions/${someId}`)
      .set(bearer(demo))
      .send({ category: 'other' })
      .expect(403);
    await http()
      .put('/budgets/2026-12')
      .set(bearer(demo))
      .send({ amountMinor: 100, currency: 'UAH' })
      .expect(403);
    await http()
      .post('/wallets')
      .set(bearer(demo))
      .send({ source: 'cash', name: 'Cash' })
      .expect(403);
  });

  it('keeps a row in a wallet until the wallet is deleted', async () => {
    const token = await register('alice@test.local');
    const created = await http()
      .post('/wallets')
      .set(bearer(token))
      .send({ source: 'cash', name: '  Cash  ' })
      .expect(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      source: 'cash',
      currency: null,
      name: 'Cash',
    });
    const taken = await http()
      .post('/wallets')
      .set(bearer(token))
      .send({ source: 'cash', name: 'Cash' })
      .expect(409);
    expect(taken.body.code).toBe('wallet-name-taken');
    const blank = await http()
      .post('/wallets')
      .set(bearer(token))
      .send({ source: 'monobank', currency: 'UAH', name: '   ' })
      .expect(400);
    expect(blank.body.params.fields).toEqual(['name']);

    const row = await http()
      .post('/transactions')
      .set(bearer(token))
      .send({
        bookedAt: '2026-12-01T10:00:00Z',
        description: 'Coffee',
        amount: { amountMinor: -5000, currency: 'UAH' },
        category: 'restaurants',
      })
      .expect(201);
    await http()
      .patch(`/transactions/${row.body.id}`)
      .set(bearer(token))
      .send({ walletId: created.body.id })
      .expect(200);
    const walletOf = async () =>
      (await http().get('/transactions').set(bearer(token)).expect(200)).body
        .items[0].walletId;
    expect(await walletOf()).toBe(created.body.id);
    const narrowed = await http()
      .get(`/transactions?wallets=${created.body.id}`)
      .set(bearer(token))
      .expect(200);
    expect(narrowed.body.total).toBe(1);
    await http()
      .get('/transactions?wallets=not-a-uuid')
      .set(bearer(token))
      .expect(400);

    await http()
      .delete(`/wallets/${created.body.id}`)
      .set(bearer(token))
      .expect(204);
    expect(
      await http().get('/wallets').set(bearer(token)).expect(200),
    ).toMatchObject({ body: [] });
  });

  it('saves a budget from a month on, shows it in the summary, and deletes it', async () => {
    const token = await register('alice@test.local');
    const put = (month: string, body: object) =>
      http().put(`/budgets/${month}`).set(bearer(token)).send(body);

    // The path and the body are checked one after the other: each names its own fields.
    const badBody = await put('2026-12', {
      amountMinor: 0,
      currency: 'EUR',
    }).expect(400);
    expect(badBody.body).toMatchObject({ code: 'invalid-request' });
    expect([...badBody.body.params.fields].sort()).toEqual([
      'amountMinor',
      'currency',
    ]);
    const badMonth = await put('2026-13', {
      amountMinor: 1_00,
      currency: 'UAH',
    }).expect(400);
    expect(badMonth.body.params.fields).toEqual(['fromMonth']);

    const { body: saved } = await put('2026-11', {
      amountMinor: 20_000_00,
      currency: 'UAH',
    }).expect(200);
    expect(saved).toEqual({
      fromMonth: '2026-11',
      amountMinor: 20_000_00,
      currency: 'UAH',
    });
    const list = await http().get('/budgets').set(bearer(token)).expect(200);
    expect(list.body).toEqual([saved]);

    const summary = await http()
      .get('/transactions/summary?from=2026-10&to=2026-12')
      .set(bearer(token))
      .expect(200);
    expect(
      summary.body.byMonth.map(
        (m: { budgetMinor: number | null }) => m.budgetMinor,
      ),
    ).toEqual([null, 20_000_00, 20_000_00]);

    await http().delete('/budgets/2026-11').set(bearer(token)).expect(204);
    await http().delete('/budgets/2026-11').set(bearer(token)).expect(404);
    // Each user's own: Bob sees none of Alice's budgets.
    const bob = await register('bob@test.local');
    await put('2026-11', { amountMinor: 1_00, currency: 'USD' }).expect(200);
    expect((await http().get('/budgets').set(bearer(bob))).body).toEqual([]);
  });

  it('adds a cash entry and deletes it, and refuses one past the cap', async () => {
    const token = await register('alice@test.local');
    const cash = (amountMinor: number) =>
      http()
        .post('/transactions')
        .set(bearer(token))
        .send({
          bookedAt: '2026-12-01T10:00:00Z',
          description: 'Market',
          amount: { amountMinor, currency: 'UAH' },
          category: 'groceries',
        });

    const tooBig = await cash(-10_000_001).expect(400);
    expect(tooBig.body).toMatchObject({
      code: 'invalid-request',
      params: { fields: ['amount.amountMinor'] },
    });

    const { body: created } = await cash(-10_000_000).expect(201);
    expect(created).toMatchObject({
      source: 'cash',
      amountUahMinor: -10_000_000,
    });
    await http()
      .delete(`/transactions/${created.id}`)
      .set(bearer(token))
      .expect(204);
    await http()
      .get(`/transactions/${created.id}`)
      .set(bearer(token))
      .expect(404);
  });

  it('saves the language picked, and the next sign-in token carries it', async () => {
    const payload = (token: string) =>
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const first = await register('alice@test.local');
    expect(payload(first).locale).toBeUndefined(); // not picked yet

    await http()
      .patch('/auth/me')
      .set(bearer(first))
      .send({ locale: 'de' })
      .expect(400);
    await http()
      .patch('/auth/me')
      .set(bearer(first))
      .send({ locale: 'uk' })
      .expect(204);

    const { body } = await http()
      .post('/auth/login')
      .send({ email: 'alice@test.local', password: 'long enough pw' })
      .expect(200);
    expect(payload(body.accessToken).locale).toBe('uk');

    // The demo stays read-only: its language lives in the browser only.
    const demo = (await http().post('/auth/demo').expect(200)).body.accessToken;
    await http()
      .patch('/auth/me')
      .set(bearer(demo))
      .send({ locale: 'uk' })
      .expect(403);
  });

  it('saves the time zone, the next token carries it, and the summary cuts months there', async () => {
    const payload = (token: string) =>
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    const first = await register('tz@test.local');
    expect(payload(first).tz).toBeUndefined();

    await http()
      .patch('/auth/me')
      .set(bearer(first))
      .send({ timeZone: 'Mars/Olympus' })
      .expect(400);
    await http()
      .patch('/auth/me')
      .set(bearer(first))
      .send({ timeZone: 'Asia/Makassar' })
      .expect(204);
    const { body } = await http()
      .post('/auth/login')
      .send({ email: 'tz@test.local', password: 'long enough pw' })
      .expect(200);
    expect(payload(body.accessToken).tz).toBe('Asia/Makassar');

    await http()
      .get('/transactions/summary?month=2026-12&tz=Mars/Olympus')
      .set(bearer(body.accessToken))
      .expect(400);
    await http()
      .get('/transactions/months?tz=Asia/Makassar')
      .set(bearer(body.accessToken))
      .expect(200);
  });

  it('serves the period picker, a period summary and the description count', async () => {
    const { body } = await http().post('/auth/demo').expect(200);
    const demo = bearer(body.accessToken);

    const months = await http()
      .get('/transactions/months')
      .set(demo)
      .expect(200);
    expect(months.body.length).toBeGreaterThan(0);
    const [newest] = months.body as string[];
    const oldest = (months.body as string[]).at(-1) as string;

    const summary = await http()
      .get('/transactions/summary')
      .query({ from: oldest, to: newest })
      .set(demo)
      .expect(200);
    expect(summary.body.period).toEqual({ from: oldest, to: newest });
    expect(summary.body.byMonth[0].month).toBe(oldest);
    expect(summary.body.byMonth.at(-1).month).toBe(newest);

    const feed = await http()
      .get('/transactions')
      .query({ from: oldest, to: newest })
      .set(demo)
      .expect(200);
    const { description } = feed.body.items[0];
    const count = await http()
      .get('/transactions/description-count')
      .query({ description })
      .set(demo)
      .expect(200);
    expect(count.body.count).toBeGreaterThanOrEqual(1);

    await http()
      .get('/transactions/summary')
      .query({ from: newest, to: '2000-01' })
      .set(demo)
      .expect(400);
    await http()
      .get('/transactions')
      .query({ from: newest })
      .set(demo)
      .expect(400);
  });

  it("keeps each user's imports to themselves", async () => {
    const alice = await register('alice@test.local');
    const bob = await register('bob@test.local');

    await upload('/imports', alice).expect(200, {
      inserted: 9,
      duplicates: 0,
      errors: [],
    });

    const mine = await http().get('/transactions').set(bearer(alice));
    expect(mine.body.total).toBe(9);
    const theirs = await http().get('/transactions').set(bearer(bob));
    expect(theirs.body.total).toBe(0);

    // Bob cannot read or change Alice's row even with its id: it is simply not found.
    const aliceRow = mine.body.items[0].id;
    await http().get(`/transactions/${aliceRow}`).set(bearer(bob)).expect(404);
    await http()
      .patch(`/transactions/${aliceRow}`)
      .set(bearer(bob))
      .send({ category: 'other' })
      .expect(404);

    // The same statement is new for Bob: hashes are per user.
    await upload('/imports/preview', bob)
      .expect(200)
      .expect((res) => expect(res.body.newCount).toBe(9));
  });

  it('saves a rule, applies it to existing rows, and keeps rules per user', async () => {
    const alice = await register('alice@test.local');
    const bob = await register('bob@test.local');
    await upload('/imports', alice).expect(200);

    const saved = await http()
      .post('/rules')
      .set(bearer(alice))
      .send({ description: 'Top-up from Wise', isTransfer: true })
      .expect(200);
    expect(saved.body).toMatchObject({
      updated: 1,
      rule: {
        description: 'Top-up from Wise',
        isTransfer: true,
        category: null,
      },
    });
    const feed = await http()
      .get('/transactions')
      .query({ query: 'Top-up' })
      .set(bearer(alice));
    expect(feed.body.items[0].isTransfer).toBe(true);

    // A rule that changes nothing is refused.
    await http()
      .post('/rules')
      .set(bearer(alice))
      .send({ description: 'Top-up from Wise' })
      .expect(400);

    // Bob sees no rules and cannot delete Alice's.
    await http().get('/rules').set(bearer(bob)).expect(200, []);
    const ruleId = saved.body.rule.id;
    await http().delete(`/rules/${ruleId}`).set(bearer(bob)).expect(404);
    await http().delete(`/rules/${ruleId}`).set(bearer(alice)).expect(204);
    await http().get('/rules').set(bearer(alice)).expect(200, []);

    // Several at once ("accept all" AI suggestions), checked before anything is saved.
    await http()
      .post('/rules/batch')
      .set(bearer(alice))
      .send({
        rules: [
          { description: 'Top-up from Wise', isTransfer: true },
          { description: 'Nothing' },
        ],
      })
      .expect(400);
    await http().get('/rules').set(bearer(alice)).expect(200, []);
    await http()
      .post('/rules/batch')
      .set(bearer(alice))
      .send({ rules: [] })
      .expect(400);
    const batch = await http()
      .post('/rules/batch')
      .set(bearer(alice))
      .send({
        rules: [
          { description: 'Top-up from Wise', isTransfer: true },
          { description: 'Coffee nowhere', category: 'restaurants' },
        ],
      })
      .expect(200);
    expect(batch.body.updated).toBe(1);
    expect(
      batch.body.rules.map((r: { description: string }) => r.description),
    ).toEqual(['Top-up from Wise', 'Coffee nowhere']);
    await http()
      .get('/rules')
      .set(bearer(alice))
      .expect((res) => expect(res.body).toHaveLength(2));

    // The demo stays read-only for rules too.
    const { body } = await http().post('/auth/demo').expect(200);
    await http()
      .post('/rules')
      .set(bearer(body.accessToken))
      .send({ description: 'Coffee', isTransfer: true })
      .expect(403);
    await http()
      .post('/rules/batch')
      .set(bearer(body.accessToken))
      .send({ rules: [{ description: 'Coffee', isTransfer: true }] })
      .expect(403);
  });

  it('signs no one in before the email is confirmed, and says why with a code', async () => {
    await http()
      .post('/auth/register')
      .send({
        email: 'carol@test.local',
        password: 'long enough pw',
        locale: 'uk',
      })
      .expect(202);
    expect(sent.at(-1)?.text).toContain('/uk/verify-email#token=');

    const login = await http()
      .post('/auth/login')
      .send({ email: 'carol@test.local', password: 'long enough pw' })
      .expect(403);
    expect(login.body.code).toBe('email-not-verified');

    await http()
      .post('/auth/resend-verification')
      .send({ email: 'carol@test.local' })
      .expect(204);
    const bad = await http()
      .post('/auth/verify-email')
      .send({ token: 'forged' })
      .expect(400);
    expect(bad.body.code).toBe('invalid-verification-link');
  });

  it('keeps a device signed in with an httpOnly refresh cookie, until it signs out', async () => {
    await register('dave@test.local');
    const cookieOf = (res: request.Response) =>
      (
        (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []
      ).find((c) => c.startsWith('la_refresh='));

    const login = await http()
      .post('/auth/login')
      .send({ email: 'dave@test.local', password: 'long enough pw' })
      .expect(200);
    const first = cookieOf(login);
    expect(first).toMatch(/HttpOnly/);
    expect(first).toMatch(/SameSite=Strict/);
    expect(first).toMatch(/Path=\/api\/auth/);
    expect(Object.keys(login.body)).toEqual(['accessToken']);

    // An app launch: no access token in memory, only the cookie.
    const pair = (cookie: string | undefined) => cookie?.split(';')[0] ?? '';
    const refreshed = await http()
      .post('/auth/refresh')
      .set('cookie', pair(first))
      .expect(200);
    const me = await http()
      .get('/auth/me')
      .set(bearer(refreshed.body.accessToken))
      .expect(200);
    expect(me.body.email).toBe('dave@test.local');
    const second = cookieOf(refreshed);
    expect(pair(second)).not.toBe(pair(first));

    await http().post('/auth/logout').set('cookie', pair(second)).expect(204);
    const after = await http()
      .post('/auth/refresh')
      .set('cookie', pair(second))
      .expect(401);
    expect(cookieOf(after)).toMatch(/la_refresh=;/);
    await http().post('/auth/refresh').expect(401);
  });

  it('deletes an account only with its password, and signs the device out', async () => {
    const token = await register('erin@test.local');

    expect(
      (await http().get('/auth/account').set(bearer(token)).expect(200)).body,
    ).toEqual({
      email: 'erin@test.local',
      hasPassword: true,
      hasProvider: false,
    });
    const wrong = await http()
      .delete('/auth/me')
      .set(bearer(token))
      .send({ password: 'not the one' })
      .expect(403);
    expect(wrong.body.code).toBe('wrong-confirmation');

    const done = await http()
      .delete('/auth/me')
      .set(bearer(token))
      .send({ password: 'long enough pw' })
      .expect(204);
    expect(
      (done.headers['set-cookie'] as unknown as string[]).join(';'),
    ).toMatch(/la_refresh=;/);
    await http()
      .post('/auth/login')
      .send({ email: 'erin@test.local', password: 'long enough pw' })
      .expect(401);

    const { body } = await http().post('/auth/demo').expect(200);
    await http()
      .delete('/auth/me')
      .set(bearer(body.accessToken))
      .send({ email: 'demo@ledger.local' })
      .expect(403);
  });

  it('gives the demo no refresh cookie', async () => {
    const demo = await http().post('/auth/demo').expect(200);
    expect(String(demo.headers['set-cookie'] ?? '')).not.toContain(
      'la_refresh',
    );
  });

  it('tells anyone whether AI suggestions are on, and nothing else without signing in', async () => {
    // Public: the privacy notice names the provider before anyone signs up.
    await http()
      .get('/categorization/status')
      .expect(200, { enabled: true, provider: 'fake' });
    await http().get('/categorization/suggestions').expect(401);
    await http().post('/categorization/suggestions').expect(401);
  });

  it('rejects a short password with 400 and names the field', async () => {
    const res = await http()
      .post('/auth/register')
      .send({ email: 'alice@test.local', password: 'short' })
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'invalid-request',
      params: { fields: ['password'] },
    });
    expect(res.body.message).toContain('password');
  });

  it('names unknown and invalid fields of one request', async () => {
    const res = await http()
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'long enough 123', admin: true })
      .expect(400);
    expect(res.body.code).toBe('invalid-request');
    expect([...res.body.params.fields].sort()).toEqual(['admin', 'email']);
  });

  it('slows down password guessing: the 11th attempt in a minute gets 429', async () => {
    const attempt = () =>
      http()
        .post('/auth/login')
        .send({ email: 'alice@test.local', password: 'guess' });
    // The limit counts in fixed minute windows, and eleven scrypt checks take seconds: on the
    // real clock a minute boundary between them starts a new window about one run in ten.
    // Only Date is faked and stands still, so every attempt lands in one window.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T10:00:00Z'));
    try {
      for (let i = 0; i < 10; i++) await attempt().expect(401);
      await attempt().expect(429);
    } finally {
      vi.useRealTimers();
    }
    // Ten real scrypt checks (~0.3 s each, slower on CI runners): past the 5 s default.
  }, 30_000);
});
