import {
  CategoryId,
  CategorySpent,
  dayKeyIn,
  FeedTransaction,
} from '@ledger-ai/shared/models';

export interface CategorySpending {
  readonly category: CategoryId;
  /** Positive amount spent, in minor units of the summary's currency. */
  readonly totalMinor: number;
  /** Share of the period's spending, 0..1. */
  readonly share: number;
}

export interface DayGroup {
  readonly day: string;
  readonly transactions: readonly FeedTransaction[];
}

/** The server's per-category totals (biggest first) with each one's share, for the bars. */
export function withShares(
  byCategory: readonly CategorySpent[],
): CategorySpending[] {
  const total = byCategory.reduce((sum, c) => sum + c.spentMinor, 0);
  return byCategory.map((c) => ({
    category: c.category,
    totalMinor: c.spentMinor,
    share: total === 0 ? 0 : c.spentMinor / total,
  }));
}

/** Groups already-sorted transactions by calendar day in the user's zone, keeping the order. */
export function groupByDay(
  transactions: readonly FeedTransaction[],
  timeZone: string,
): DayGroup[] {
  const groups: { day: string; transactions: FeedTransaction[] }[] = [];
  for (const t of transactions) {
    const day = dayKeyIn(t.bookedAt, timeZone);
    const last = groups.at(-1);
    if (last?.day === day) {
      last.transactions.push(t);
    } else {
      groups.push({ day, transactions: [t] });
    }
  }
  return groups;
}
