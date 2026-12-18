import { Transaction, TransactionFilter } from '@ledger-ai/shared/models';
import {
  availableMonths,
  filterTransactions,
  groupByDay,
  spendingByCategory,
  totalSpent,
} from './transactions.utils';

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? Math.random().toString(36),
    source: 'monobank',
    bookedAt: '2026-12-05T12:00:00Z',
    description: 'Silpo',
    amount: { amountMinor: -10_000, currency: 'UAH' },
    amountUahMinor: -10_000,
    category: 'groceries',
    isTransfer: false,
    mcc: null,
    ...overrides,
  };
}

const allFilter: TransactionFilter = {
  month: null,
  sources: [],
  category: 'all',
  query: '',
};

describe('transactions utils', () => {
  const silpo = tx({ id: 'silpo', bookedAt: '2026-12-02T12:00:00Z' });
  const uber = tx({
    id: 'uber',
    description: 'Uklon',
    category: 'transport',
    amountUahMinor: -30_000,
    bookedAt: '2026-12-03T12:00:00Z',
  });
  const spotify = tx({
    id: 'spotify',
    source: 'wise',
    description: 'Spotify',
    category: 'subscriptions',
    amount: { amountMinor: -1_099, currency: 'EUR' },
    amountUahMinor: -53_411,
    bookedAt: '2026-11-05T12:00:00Z',
  });
  const salary = tx({
    id: 'salary',
    category: 'income',
    amountUahMinor: 9_960_000,
  });
  const transfer = tx({
    id: 'transfer',
    category: 'transfers',
    isTransfer: true,
    amountUahMinor: -4_150_000,
  });
  const all = [silpo, uber, spotify, salary, transfer];

  it('lists months with data, newest first', () => {
    expect(availableMonths(all)).toEqual(['2026-12', '2026-11']);
  });

  it('filters by month, source, category and text, newest first', () => {
    expect(
      filterTransactions(all, { ...allFilter, month: '2026-11' }).map(
        (t) => t.id,
      ),
    ).toEqual(['spotify']);
    expect(
      filterTransactions(all, { ...allFilter, sources: ['wise'] }).map(
        (t) => t.id,
      ),
    ).toEqual(['spotify']);
    expect(
      filterTransactions(all, { ...allFilter, category: 'transport' }).map(
        (t) => t.id,
      ),
    ).toEqual(['uber']);
    expect(
      filterTransactions(all, { ...allFilter, query: '  UKL ' }).map(
        (t) => t.id,
      ),
    ).toEqual(['uber']);
    expect(
      filterTransactions([silpo, uber], allFilter).map((t) => t.id),
    ).toEqual(['uber', 'silpo']);
  });

  it('counts only real spending: no income, no own transfers', () => {
    expect(totalSpent(all)).toBe(10_000 + 30_000 + 53_411);
  });

  it('summarizes spending per category with shares, largest first', () => {
    const summary = spendingByCategory([silpo, uber, transfer, salary]);
    expect(summary).toEqual([
      { category: 'transport', totalUahMinor: 30_000, share: 0.75 },
      { category: 'groceries', totalUahMinor: 10_000, share: 0.25 },
    ]);
  });

  it('groups sorted transactions by day', () => {
    const sameDay = tx({ id: 'atb', bookedAt: '2026-12-03T09:00:00Z' });
    const groups = groupByDay([uber, sameDay, silpo]);
    expect(groups.map((g) => [g.day, g.transactions.map((t) => t.id)])).toEqual(
      [
        ['2026-12-03', ['uber', 'atb']],
        ['2026-12-02', ['silpo']],
      ],
    );
  });
});
