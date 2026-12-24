import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  buildDemoTransactions,
  type Transaction,
} from '@ledger-ai/shared/models';
import { InMemoryBudgetsRepository } from '../budgets/in-memory-budgets.repository';
import { InMemoryWalletsRepository } from '../wallets/in-memory-wallets.repository';
import { WalletsService } from '../wallets/wallets.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { InMemoryExchangeRatesRepository } from '../exchange-rates/in-memory-exchange-rates.repository';
import { FakeRateSource } from '../exchange-rates/testing/fake-rate-source';
import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import {
  FilterQuery,
  ListTransactionsQuery,
} from './dto/list-transactions.query';
import { TransactionsService } from './transactions.service';

// Business rules only: storage is the in-memory repository, no database needed.
// The repository seeds its rows for 'test-user'.
const USER = 'test-user';

/** NBU behind a fake: nothing leaves the process, and the test sees what was asked. */
function serviceOf(
  repository: InMemoryTransactionsRepository,
  source = new FakeRateSource(),
  budgets = new InMemoryBudgetsRepository(),
  wallets = new InMemoryWalletsRepository(),
): TransactionsService {
  return new TransactionsService(
    repository,
    new ExchangeRatesService(new InMemoryExchangeRatesRepository(), source),
    budgets,
    new WalletsService(wallets),
  );
}
describe('TransactionsService', () => {
  let demo: Transaction[];
  let service: TransactionsService;

  beforeEach(() => {
    demo = buildDemoTransactions();
    service = serviceOf(new InMemoryTransactionsRepository([...demo]));
  });

  const query = (overrides: Partial<ListTransactionsQuery> = {}) =>
    Object.assign(new ListTransactionsQuery(), overrides);

  it('pages the feed newest first and reports the total', async () => {
    const page = await service.findAll(USER, query({ limit: 5 }));
    expect(page.items).toHaveLength(5);
    expect(page.total).toBe(demo.length);
    const dates = page.items.map((t) => t.bookedAt);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('filters by source and description', async () => {
    const page = await service.findAll(
      USER,
      query({ sources: ['monobank'], query: 'SILPO' }),
    );
    expect(page.items.length).toBeGreaterThan(0);
    expect(
      page.items.every(
        (t) => t.source === 'monobank' && /silpo/i.test(t.description),
      ),
    ).toBe(true);
  });

  describe('a cash entry', () => {
    const cash = (
      currency: 'UAH' | 'USD' = 'USD',
      bookedAt = '2026-12-15T10:30:00Z',
    ) => ({
      bookedAt,
      description: '  Farmers market  ',
      amount: { amountMinor: -1000, currency },
      category: 'groceries' as const,
    });
    const withSource = (source: FakeRateSource) =>
      serviceOf(new InMemoryTransactionsRepository([...demo]), source);

    it('is converted to UAH at the NBU rate of its day', async () => {
      const service = withSource(
        new FakeRateSource({ '2026-12-15': { USD: '42.1' } }),
      );
      const created = await service.createCash(USER, cash());
      expect(created).toMatchObject({
        source: 'cash',
        description: 'Farmers market',
        amountUahMinor: -42100,
      });
      await expect(service.findOne(USER, created.id)).resolves.toEqual(created);
    });

    it('takes the latest rate before its day when NBU has not set one yet', async () => {
      const service = withSource(
        new FakeRateSource({
          '2026-12-15': {},
          '2026-12-13': { USD: '41.9' },
          '2026-12-14': { USD: '42' },
        }),
      );
      const created = await service.createCash(USER, cash());
      expect(created.amountUahMinor).toBe(-42000);
    });

    it('is refused with a code when there is no rate in the week before', async () => {
      const error = await withSource(new FakeRateSource())
        .createCash(USER, cash())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect(
        (error as UnprocessableEntityException).getResponse(),
      ).toMatchObject({ code: 'no-exchange-rate' });
    });

    it('says with a code that NBU is down, and saves nothing', async () => {
      const source = new FakeRateSource({}, { USD: '42' });
      source.failing = true;
      const service = withSource(source);
      const before = (await service.findAll(USER, query())).total;
      const error = await service
        .createCash(USER, cash())
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(
        (error as ServiceUnavailableException).getResponse(),
      ).toMatchObject({ code: 'rates-unavailable' });
      expect((await service.findAll(USER, query())).total).toBe(before);
    });

    it('in hryvnias asks NBU nothing', async () => {
      const source = new FakeRateSource();
      const created = await withSource(source).createCash(USER, cash('UAH'));
      expect(created.amountUahMinor).toBe(-1000);
      expect(source.asked).toEqual([]);
      expect(source.rangesAsked).toEqual([]);
    });
  });

  const filter = (more: Partial<FilterQuery> = {}): FilterQuery =>
    Object.assign(new FilterQuery(), more);

  it('excludes own transfers and income from the summary', async () => {
    const summary = await service.summary(USER, filter({ month: '2026-11' }));
    const categories = summary.byCategory.map((r) => r.category);
    expect(categories).not.toContain('transfers');
    expect(categories).not.toContain('income');
    expect(summary.totalSpentMinor).toBe(
      summary.byCategory.reduce((s, r) => s + r.spentMinor, 0),
    );
  });

  it('lists every month of the period in the summary, a month without spending as 0', async () => {
    const summary = await service.summary(
      USER,
      filter({ from: '2026-09', to: '2027-01' }),
    );
    expect(summary.period).toEqual({ from: '2026-09', to: '2027-01' });
    expect(summary.byMonth.map((m) => m.month)).toEqual([
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
    expect(summary.byMonth.at(-1)?.spentMinor).toBe(0);
    expect(summary.byMonth.reduce((s, m) => s + m.spentMinor, 0)).toBe(
      summary.totalSpentMinor,
    );
  });

  it.each([
    [{ month: '2026-11', from: '2026-01', to: '2026-02' }, 'not both'],
    [{ from: '2026-01' }, 'go together'],
    [{ to: '2026-01' }, 'go together'],
    [{ from: '2026-03', to: '2026-01' }, 'must not be after'],
  ] as const)('refuses the period %o with 400 (%s)', async (period, reason) => {
    await expect(service.summary(USER, filter(period))).rejects.toThrow(
      new RegExp(reason),
    );
    await expect(
      service.findAll(USER, Object.assign(new ListTransactionsQuery(), period)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws 404 for an unknown id on read and update', async () => {
    await expect(service.findOne(USER, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.update(USER, 'missing', { category: 'other' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('stops calling a payment returned once the user counts it again', async () => {
    const returned: Transaction = {
      ...demo[0],
      id: 'returned-1',
      isTransfer: true,
      returned: true,
    };
    service = serviceOf(
      new InMemoryTransactionsRepository([...demo, returned]),
    );
    await expect(
      service.update(USER, 'returned-1', { category: 'groceries' }),
    ).resolves.toMatchObject({ isTransfer: true, returned: true });
    await expect(
      service.update(USER, 'returned-1', { isTransfer: false }),
    ).resolves.toMatchObject({ isTransfer: false, returned: false });
  });

  it('moves a row to another wallet of its source, or out of any', async () => {
    const wallets = new InMemoryWalletsRepository();
    const row = { ...demo[0], source: 'monobank' as const };
    service = serviceOf(
      new InMemoryTransactionsRepository([row]),
      undefined,
      undefined,
      wallets,
    );
    const white = await wallets.create(USER, {
      source: 'monobank',
      currency: 'UAH',
      name: 'Mono White',
    });
    await expect(
      service.update(USER, row.id, { walletId: white.id }),
    ).resolves.toMatchObject({ walletId: white.id });
    await expect(
      service.update(USER, row.id, { walletId: null }),
    ).resolves.toMatchObject({ walletId: null });
  });

  it('refuses a wallet of another user (404) or of another source (400)', async () => {
    const wallets = new InMemoryWalletsRepository();
    const row = { ...demo[0], source: 'monobank' as const };
    service = serviceOf(
      new InMemoryTransactionsRepository([row]),
      undefined,
      undefined,
      wallets,
    );
    const others = await wallets.create('someone-else', {
      source: 'monobank',
      currency: 'UAH',
      name: 'Theirs',
    });
    const wise = await wallets.create(USER, {
      source: 'wise',
      currency: 'EUR',
      name: 'Wise · EUR',
    });
    await expect(
      service.update(USER, row.id, { walletId: others.id }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.update(USER, row.id, { walletId: wise.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await service.findOne(USER, row.id)).walletId ?? null).toBeNull();
  });

  it('deletes cash entries but refuses bank transactions', async () => {
    const [bank, cash] = [
      demo.find((t) => t.source !== 'cash'),
      demo.find((t) => t.source === 'cash'),
    ];
    if (!bank || !cash)
      throw new Error('demo data must contain bank and cash rows');
    await expect(service.remove(USER, bank.id)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    await service.remove(USER, cash.id);
    await expect(service.findOne(USER, cash.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('TransactionsService in another display currency', () => {
  // Synthetic rows: a hryvnia purchase and a dollar one, on two Kyiv days.
  const rows: Transaction[] = [
    {
      id: 'uah-1',
      source: 'monobank',
      bookedAt: '2026-12-10T10:00:00.000Z',
      description: 'Shop',
      amount: { amountMinor: -41_500, currency: 'UAH' },
      amountUahMinor: -41_500,
      category: 'groceries',
      isTransfer: false,
      mcc: null,
    },
    {
      id: 'usd-1',
      source: 'wise',
      bookedAt: '2026-12-11T10:00:00.000Z',
      description: 'Cafe',
      amount: { amountMinor: -500, currency: 'USD' },
      amountUahMinor: -20_800,
      category: 'restaurants',
      isTransfer: false,
      mcc: null,
    },
  ];
  const usd = { USD: '41.5' };
  let source: FakeRateSource;
  let service: TransactionsService;

  beforeEach(() => {
    source = new FakeRateSource({}, usd);
    const repository = new InMemoryTransactionsRepository(rows);
    repository.addRates('USD', { '2026-12-10': '41.5', '2026-12-11': '41.6' });
    service = serviceOf(repository, source);
  });

  const query = (overrides: Partial<ListTransactionsQuery> = {}) =>
    Object.assign(new ListTransactionsQuery(), overrides);

  it('shows hryvnias without asking NBU for anything', async () => {
    const page = await service.findAll(USER, query());
    expect(page.items.map((t) => t.display)).toEqual([
      { amountMinor: -20_800, currency: 'UAH' },
      { amountMinor: -41_500, currency: 'UAH' },
    ]);
    expect((await service.summary(USER, query())).currency).toBe('UAH');
    expect(source.asked).toEqual([]);
    expect(source.rangesAsked).toEqual([]);
  });

  it('fetches the booking days, then converts each row at its own day', async () => {
    const page = await service.findAll(USER, query({ displayCurrency: 'USD' }));
    // A dollar row keeps its exact original; a hryvnia one is ÷ that day's rate.
    expect(page.items.map((t) => t.display)).toEqual([
      { amountMinor: -500, currency: 'USD' },
      { amountMinor: -1_000, currency: 'USD' },
    ]);
    expect(source.asked.sort()).toEqual(['2026-12-10', '2026-12-11']);
  });

  it('sums the summary in the same currency, months adding up to the total', async () => {
    const summary = await service.summary(
      USER,
      Object.assign(new FilterQuery(), {
        month: '2026-12',
        displayCurrency: 'USD',
      }),
    );
    expect(summary).toMatchObject({
      currency: 'USD',
      totalSpentMinor: 1_500,
      byCategory: [
        { category: 'groceries', spentMinor: 1_000 },
        { category: 'restaurants', spentMinor: 500 },
      ],
      byMonth: [{ month: '2026-12', spentMinor: 1_500 }],
    });
  });

  it('answers 503 when NBU is down and the rates are not cached yet', async () => {
    source.failing = true;
    await expect(
      service.findAll(USER, query({ displayCurrency: 'USD' })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.findAll(USER, query())).resolves.toMatchObject({
      total: 2,
    });
  });
});

describe('TransactionsService summary budgets', () => {
  const filter = (more: Partial<FilterQuery> = {}): FilterQuery =>
    Object.assign(new FilterQuery(), more);

  it('gives each month the budget in force for it, null before the first one', async () => {
    const budgets = new InMemoryBudgetsRepository();
    await budgets.save(USER, {
      fromMonth: '2026-10',
      amountMinor: 20_000_00,
      currency: 'UAH',
    });
    await budgets.save(USER, {
      fromMonth: '2026-12',
      amountMinor: 25_000_00,
      currency: 'UAH',
    });
    const service = serviceOf(
      new InMemoryTransactionsRepository([...buildDemoTransactions()]),
      new FakeRateSource(),
      budgets,
    );
    const summary = await service.summary(
      USER,
      filter({ from: '2026-09', to: '2027-01' }),
    );
    expect(summary.byMonth.map((m) => [m.month, m.budgetMinor])).toEqual([
      ['2026-09', null],
      ['2026-10', 20_000_00],
      ['2026-11', 20_000_00],
      ['2026-12', 25_000_00],
      ['2027-01', 25_000_00],
    ]);
  });

  it('converts a budget set in the other currency at the NBU rate of the month end', async () => {
    const budgets = new InMemoryBudgetsRepository();
    await budgets.save(USER, {
      fromMonth: '2026-01',
      amountMinor: 500_00,
      currency: 'USD',
    });
    const source = new FakeRateSource({
      '2026-10-31': { USD: '41.5' },
      '2026-11-30': { USD: '42' },
    });
    const service = serviceOf(
      new InMemoryTransactionsRepository([]),
      source,
      budgets,
    );
    const summary = await service.summary(
      USER,
      filter({ from: '2026-10', to: '2026-11' }),
    );
    expect(summary.byMonth.map((m) => m.budgetMinor)).toEqual([
      20_750_00, 21_000_00,
    ]);
  });

  it('a UAH budget in dollars: divided by the same rate', async () => {
    const budgets = new InMemoryBudgetsRepository();
    await budgets.save(USER, {
      fromMonth: '2026-11',
      amountMinor: 21_000_00,
      currency: 'UAH',
    });
    const service = serviceOf(
      new InMemoryTransactionsRepository([]),
      new FakeRateSource({}, { USD: '42' }),
      budgets,
    );
    const summary = await service.summary(
      USER,
      filter({ month: '2026-11', displayCurrency: 'USD' }),
    );
    expect(summary.byMonth).toEqual([
      { month: '2026-11', spentMinor: 0, budgetMinor: 500_00 },
    ]);
  });

  it('no NBU rate for the month: no budget shown rather than a wrong one', async () => {
    const budgets = new InMemoryBudgetsRepository();
    await budgets.save(USER, {
      fromMonth: '2026-11',
      amountMinor: 500_00,
      currency: 'USD',
    });
    const service = serviceOf(
      new InMemoryTransactionsRepository([]),
      new FakeRateSource(),
      budgets,
    );
    const summary = await service.summary(USER, filter({ month: '2026-11' }));
    expect(summary.byMonth[0].budgetMinor).toBeNull();
  });
});
