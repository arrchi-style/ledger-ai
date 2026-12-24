import { FeedTransaction } from '@ledger-ai/shared/models';
import { groupByDay, withShares } from './transaction-groups';

function tx(overrides: Partial<FeedTransaction>): FeedTransaction {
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
    display: { amountMinor: -10_000, currency: 'UAH' },
    ...overrides,
  };
}

describe('transaction groups', () => {
  it('adds each category its share of the spending', () => {
    expect(
      withShares([
        { category: 'transport', spentMinor: 30_000, count: 2 },
        { category: 'groceries', spentMinor: 10_000, count: 1 },
      ]),
    ).toEqual([
      { category: 'transport', totalMinor: 30_000, share: 0.75 },
      { category: 'groceries', totalMinor: 10_000, share: 0.25 },
    ]);
    expect(withShares([])).toEqual([]);
  });

  it('groups sorted transactions by day', () => {
    const uber = tx({ id: 'uber', bookedAt: '2026-12-03T12:00:00Z' });
    const atb = tx({ id: 'atb', bookedAt: '2026-12-03T09:00:00Z' });
    const silpo = tx({ id: 'silpo', bookedAt: '2026-12-02T12:00:00Z' });
    const groups = groupByDay([uber, atb, silpo], 'UTC');
    expect(groups.map((g) => [g.day, g.transactions.map((t) => t.id)])).toEqual(
      [
        ['2026-12-03', ['uber', 'atb']],
        ['2026-12-02', ['silpo']],
      ],
    );
  });

  it("puts a purchase on the day it happened in the user's zone", () => {
    // 00:30 on 1 December in Bali is still 30 November in UTC.
    const late = tx({ id: 'late', bookedAt: '2026-11-30T16:30:00Z' });
    const early = tx({ id: 'early', bookedAt: '2026-11-30T15:30:00Z' });
    expect(
      groupByDay([late, early], 'Asia/Makassar').map((g) => g.day),
    ).toEqual(['2026-12-01', '2026-11-30']);
    expect(groupByDay([late, early], 'UTC').map((g) => g.day)).toEqual([
      '2026-11-30',
    ]);
  });
});
