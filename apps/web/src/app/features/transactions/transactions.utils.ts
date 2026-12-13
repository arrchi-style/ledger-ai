import {
  CategoryId,
  isExpense,
  MonthKey,
  toMonthKey,
  Transaction,
  TransactionFilter,
} from '@ledger-ai/shared/models';

export interface CategorySpending {
  readonly category: CategoryId;
  /** Positive amount spent, in kopecks. */
  readonly totalUahMinor: number;
  /** Share of the month's spending, 0..1. */
  readonly share: number;
}

export interface DayGroup {
  readonly day: string;
  readonly transactions: readonly Transaction[];
}

/** Months that have data, newest first. */
export function availableMonths(transactions: readonly Transaction[]): MonthKey[] {
  return [...new Set(transactions.map((t) => toMonthKey(t.bookedAt)))].sort().reverse();
}

/** Applies the filter and sorts newest first. */
export function filterTransactions(
  transactions: readonly Transaction[],
  filter: TransactionFilter,
): Transaction[] {
  const query = filter.query.trim().toLowerCase();
  return transactions
    .filter(
      (t) =>
        (filter.month === null || toMonthKey(t.bookedAt) === filter.month) &&
        (filter.sources.length === 0 || filter.sources.includes(t.source)) &&
        (filter.category === 'all' || t.category === filter.category) &&
        (query === '' || t.description.toLowerCase().includes(query)),
    )
    .sort((a, b) => b.bookedAt.localeCompare(a.bookedAt));
}

/** Total real spending in kopecks (positive), excluding income and own transfers. */
export function totalSpent(transactions: readonly Transaction[]): number {
  return transactions.filter(isExpense).reduce((sum, t) => sum - t.amountUahMinor, 0);
}

/** Spending per category, largest first. */
export function spendingByCategory(transactions: readonly Transaction[]): CategorySpending[] {
  const totals = new Map<CategoryId, number>();
  for (const t of transactions.filter(isExpense)) {
    totals.set(t.category, (totals.get(t.category) ?? 0) - t.amountUahMinor);
  }
  const total = [...totals.values()].reduce((sum, value) => sum + value, 0);
  return [...totals.entries()]
    .map(([category, totalUahMinor]) => ({
      category,
      totalUahMinor,
      share: total === 0 ? 0 : totalUahMinor / total,
    }))
    .sort((a, b) => b.totalUahMinor - a.totalUahMinor);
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
