import { CategoryId } from './category';
import { DisplayCurrency, KnownCurrency, Money } from './money';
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
  /** The card or balance it was paid from or into (`Wallet.id`). Absent or null = not known yet. */
  readonly walletId?: string | null;
}

/**
 * A row of the feed: the transaction plus its amount in the currency the feed was asked in,
 * at the NBU rate of its booking day. In UAH it is `amountUahMinor`.
 */
/** POST /api/transactions: a cash entry typed in by hand. */
export interface NewCashTransaction {
  /** ISO instant; the client sends noon of the chosen day in the user's zone. */
  readonly bookedAt: string;
  readonly description: string;
  /** Negative = money out. */
  readonly amount: {
    readonly amountMinor: number;
    readonly currency: KnownCurrency;
  };
  readonly category: CategoryId;
}

export interface FeedTransaction extends Transaction {
  readonly display: Money;
}

export interface TransactionFilter {
  /** Null = all time. */
  readonly period: Period | null;
  /** Empty array = all sources. */
  readonly sources: readonly SourceId[];
  /** Wallet ids; empty array = every wallet (and rows without one). */
  readonly wallets: readonly string[];
  readonly category: CategoryId | 'all';
  readonly query: string;
  /** Not which rows but how they are shown: amounts and sums in this currency. */
  readonly displayCurrency: DisplayCurrency;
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
  /** Positive minor units of the summary's currency. */
  readonly spentMinor: number;
  readonly count: number;
}

export interface MonthSpent {
  readonly month: MonthKey;
  /** Positive minor units of the summary's currency; 0 for a month with no spending. */
  readonly spentMinor: number;
}

/** A month of the summary with the budget in force for it. */
export interface MonthSummary extends MonthSpent {
  /**
   * The month's budget (see `budgetFor`) in the summary's currency, converted at the NBU rate of
   * the month's last day (or today's for the current month) when set in the other one; null when
   * no budget holds for the month.
   */
  readonly budgetMinor: number | null;
}

/** Real spending (money out, own transfers excluded) for a filter: GET /transactions/summary. */
export interface SpendingSummary {
  /** Null = all time. */
  readonly period: Period | null;
  /** The currency every amount of the summary is in. */
  readonly currency: DisplayCurrency;
  readonly totalSpentMinor: number;
  /** Biggest first. */
  readonly byCategory: readonly CategorySpent[];
  /** Every month of the period, oldest first; for all time, the months that have spending. */
  readonly byMonth: readonly MonthSummary[];
}
