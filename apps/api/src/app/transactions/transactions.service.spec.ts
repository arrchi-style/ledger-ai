import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  buildDemoTransactions,
  type Transaction,
} from '@ledger-ai/shared/models';
import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import { ListTransactionsQuery } from './dto/list-transactions.query';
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

  it('excludes own transfers and income from the summary', async () => {
    const summary = await service.summary(USER, '2026-11');
    const categories = summary.byCategory.map((r) => r.category);
    expect(categories).not.toContain('transfers');
    expect(categories).not.toContain('income');
    expect(summary.totalSpentUahMinor).toBe(
      summary.byCategory.reduce((s, r) => s + r.spentUahMinor, 0),
    );
  });

  it('throws 404 for an unknown id on read and update', async () => {
    await expect(service.findOne(USER, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.update(USER, 'missing', { category: 'other' }),
    ).rejects.toBeInstanceOf(NotFoundException);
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
