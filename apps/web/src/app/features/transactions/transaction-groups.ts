import {
  CategoryId,
  CategorySpent,
  Transaction,
} from '@ledger-ai/shared/models';

export interface CategorySpending {
  readonly category: CategoryId;
  /** Positive amount spent, in kopecks. */
  readonly totalUahMinor: number;
  /** Share of the period's spending, 0..1. */
  readonly share: number;
}

export interface DayGroup {
  readonly day: string;
  readonly transactions: readonly Transaction[];
}

/** The server's per-category totals (biggest first) with each one's share, for the bars. */
export function withShares(
  byCategory: readonly CategorySpent[],
): CategorySpending[] {
  const total = byCategory.reduce((sum, c) => sum + c.spentUahMinor, 0);
  return byCategory.map((c) => ({
    category: c.category,
    totalUahMinor: c.spentUahMinor,
    share: total === 0 ? 0 : c.spentUahMinor / total,
  }));
}

/** Groups already-sorted transactions by calendar day, keeping the order. */
export function groupByDay(transactions: readonly Transaction[]): DayGroup[] {
  const groups: { day: string; transactions: Transaction[] }[] = [];
  for (const t of transactions) {
    const day = t.bookedAt.slice(0, 10);
    const last = groups.at(-1);
    if (last?.day === day) {
      last.transactions.push(t);
    } else {
      groups.push({ day, transactions: [t] });
    }
  }
  return groups;
}
