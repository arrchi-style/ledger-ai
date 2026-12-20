import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  buildDemoTransactions,
  type Transaction,
} from '@ledger-ai/shared/models';
import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import {
  FilterQuery,
  ListTransactionsQuery,
} from './dto/list-transactions.query';
import { TransactionsService } from './transactions.service';

// Business rules only: storage is the in-memory repository, no database needed.
// The repository seeds its rows for 'test-user'.
const USER = 'test-user';
describe('TransactionsService', () => {
  let demo: Transaction[];
  let service: TransactionsService;

  beforeEach(() => {
    demo = buildDemoTransactions();
    service = new TransactionsService(
      new InMemoryTransactionsRepository([...demo]),
    );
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

  it('creates a cash entry converted to UAH kopecks', async () => {
    const created = await service.createCash(USER, {
      bookedAt: '2026-12-15T10:30:00Z',
      description: '  Farmers market  ',
      amount: { amountMinor: -1000, currency: 'USD' },
      category: 'groceries',
    });
    expect(created).toMatchObject({
      source: 'cash',
      description: 'Farmers market',
      amountUahMinor: -41500,
    });
    await expect(service.findOne(USER, created.id)).resolves.toEqual(created);
  });

  const filter = (more: Partial<FilterQuery> = {}): FilterQuery =>
    Object.assign(new FilterQuery(), more);

  it('excludes own transfers and income from the summary', async () => {
    const summary = await service.summary(USER, filter({ month: '2026-11' }));
    const categories = summary.byCategory.map((r) => r.category);
    expect(categories).not.toContain('transfers');
    expect(categories).not.toContain('income');
    expect(summary.totalSpentUahMinor).toBe(
      summary.byCategory.reduce((s, r) => s + r.spentUahMinor, 0),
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
    expect(summary.byMonth.at(-1)?.spentUahMinor).toBe(0);
    expect(summary.byMonth.reduce((s, m) => s + m.spentUahMinor, 0)).toBe(
      summary.totalSpentUahMinor,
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
    service = new TransactionsService(
      new InMemoryTransactionsRepository([...demo, returned]),
    );
    await expect(
      service.update(USER, 'returned-1', { category: 'groceries' }),
    ).resolves.toMatchObject({ isTransfer: true, returned: true });
    await expect(
      service.update(USER, 'returned-1', { isTransfer: false }),
    ).resolves.toMatchObject({ isTransfer: false, returned: false });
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
