import { Transaction } from '@ledger-ai/shared/models';
import { groupByDay, withShares } from './transaction-groups';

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

describe('transaction groups', () => {
  it('adds each category its share of the spending', () => {
    expect(
      withShares([
        { category: 'transport', spentUahMinor: 30_000, count: 2 },
        { category: 'groceries', spentUahMinor: 10_000, count: 1 },
      ]),
    ).toEqual([
      { category: 'transport', totalUahMinor: 30_000, share: 0.75 },
      { category: 'groceries', totalUahMinor: 10_000, share: 0.25 },
    ]);
    expect(withShares([])).toEqual([]);
  });

  it('groups sorted transactions by day', () => {
    const uber = tx({ id: 'uber', bookedAt: '2026-12-03T12:00:00Z' });
    const atb = tx({ id: 'atb', bookedAt: '2026-12-03T09:00:00Z' });
    const silpo = tx({ id: 'silpo', bookedAt: '2026-12-02T12:00:00Z' });
    const groups = groupByDay([uber, atb, silpo]);
    expect(groups.map((g) => [g.day, g.transactions.map((t) => t.id)])).toEqual(
      [
        ['2026-12-03', ['uber', 'atb']],
        ['2026-12-02', ['silpo']],
      ],
    );
  });
});
