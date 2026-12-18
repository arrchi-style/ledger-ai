import { CategoryId } from './category';
import { Money } from './money';
import { SourceId } from './source';

/** Calendar month in the form 'YYYY-MM', e.g. '2026-12'. */
export type MonthKey = `${number}-${string}`;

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
  /** Merchant Category Code from the bank (5411 = grocery store); null for cash and unknown. */
  readonly mcc: number | null;
}

export interface TransactionFilter {
  readonly month: MonthKey | null;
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
