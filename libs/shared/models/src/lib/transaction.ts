import { CategoryId } from './category';
import { Money } from './money';
import { SourceId } from './source';

/** Calendar month in the form 'YYYY-MM', e.g. '2026-12'. */
export type MonthKey = `${number}-${string}`;

/** 'YYYY-MM' with a real month (01–12). */
export const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === 'string' && MONTH_KEY_PATTERN.test(value);
}

/**
 * A span of whole calendar months, both ends included: one month is `from === to`, a year is
 * January to December. Months, not days: statements and summaries think in months.
 */
export interface Period {
  readonly from: MonthKey;
  readonly to: MonthKey;
}

/** '2026-12' + 1 → '2027-01'; negative steps go back. */
export function addMonths(month: MonthKey, steps: number): MonthKey {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + (m - 1) + steps;
  const y = Math.floor(index / 12);
  return `${y}-${String((index % 12) + 1).padStart(2, '0')}` as MonthKey;
}

/** Both ends are months and `from` is not after `to` (YYYY-MM compares as text). */
export function isValidPeriod(period: Period): boolean {
  return (
    isMonthKey(period.from) && isMonthKey(period.to) && period.from <= period.to
  );
}

/** Every month of the period, oldest first. */
export function monthsOf(period: Period): MonthKey[] {
  if (!isValidPeriod(period)) return [];
  const months: MonthKey[] = [];
  for (let m = period.from; m <= period.to; m = addMonths(m, 1)) months.push(m);
  return months;
}

export const singleMonth = (month: MonthKey): Period => ({
  from: month,
  to: month,
});

export const yearPeriod = (year: number): Period => ({
  from: `${year}-01` as MonthKey,
  to: `${year}-12` as MonthKey,
});

/** The twelve months ending with `latest` (this month, usually). */
export const last12Months = (latest: MonthKey): Period => ({
  from: addMonths(latest, -11),
  to: latest,
});

export interface Transaction {
  readonly id: string;
  readonly source: SourceId;
  /** ISO 8601 date-time when the operation was booked. */
  readonly bookedAt: string;
  readonly description: string;
  /** Original amount and currency. Negative = money out, positive = money in. */
  readonly amount: Money;
  /** The same amount converted to UAH at the booking-date rate, in kopecks. */
  readonly amountUahMinor: number;
  readonly category: CategoryId;
  /** A transfer between the user's own accounts: neither an expense nor income. */
  readonly isTransfer: boolean;
  /**
   * One of the rows of a payment that came back (a Wise transfer the receiving bank rejected):
   * the payment, the money returned and a refunded fee. Always with `isTransfer`, so it counts
   * nowhere; the category stays what was paid for. Absent = false.
   */
  readonly returned?: boolean;
  /** Merchant Category Code from the bank (5411 = grocery store); null for cash and unknown. */
  readonly mcc: number | null;
}

export interface TransactionFilter {
  /** Null = all time. */
  readonly period: Period | null;
  /** Empty array = all sources. */
  readonly sources: readonly SourceId[];
  readonly category: CategoryId | 'all';
  readonly query: string;
}

export function toMonthKey(isoDate: string): MonthKey {
  return isoDate.slice(0, 7) as MonthKey;
}

/** Real spending: money out that is not a transfer between own accounts. */
export function isExpense(transaction: Transaction): boolean {
  return !transaction.isTransfer && transaction.amountUahMinor < 0;
}

export interface CategorySpent {
  readonly category: CategoryId;
  /** Positive kopecks. */
  readonly spentUahMinor: number;
  readonly count: number;
}

export interface MonthSpent {
  readonly month: MonthKey;
  /** Positive kopecks; 0 for a month of the period with no spending. */
  readonly spentUahMinor: number;
}

/** Real spending (money out, own transfers excluded) for a filter: GET /transactions/summary. */
export interface SpendingSummary {
  /** Null = all time. */
  readonly period: Period | null;
  readonly totalSpentUahMinor: number;
  /** Biggest first. */
  readonly byCategory: readonly CategorySpent[];
  /** Every month of the period, oldest first; for all time, the months that have spending. */
  readonly byMonth: readonly MonthSpent[];
}
