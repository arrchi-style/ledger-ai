import type {
  FeedTransaction,
  MonthKey,
  NewCashTransaction,
  Paginated,
  RuleEffect,
  SpendingSummary,
  Transaction,
  TransactionFilter,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** A change to one row: a rule's fields, or the wallet (null: none). */
export type TransactionChange = RuleEffect & {
  readonly walletId?: string | null;
};

/**
 * Data-access contract for transactions.
 *
 * An abstract class (not an interface) so it can be used as a DI token:
 * the implementation is chosen in app.config.ts with `useClass` (the NestJS API),
 * and tests pass a fake. Components never change.
 *
 * Filtering, paging and sums happen on the server: years of history never travel to the browser.
 */
export abstract class TransactionsRepository {
  /** One page of the feed for the filter, newest first (pages count from 1). */
  abstract list(
    filter: TransactionFilter,
    page: number,
  ): Observable<Paginated<FeedTransaction>>;

  /** Real spending for the same filter: total, per category, per month. */
  abstract summary(filter: TransactionFilter): Observable<SpendingSummary>;

  /** Months that have data, newest first: the period picker's choices. */
  abstract months(): Observable<readonly MonthKey[]>;

  /** Transactions with exactly this description: "apply to all N" in the editor. */
  abstract countByDescription(description: string): Observable<number>;

  /** Merchant names containing the term, for search-box suggestions. */
  abstract suggestMerchants(term: string): Observable<readonly string[]>;

  /** Re-categorize one transaction, mark it as an own transfer, or move it to another wallet. */
  abstract update(
    id: string,
    change: TransactionChange,
  ): Observable<Transaction>;

  /** Adds a cash entry; the server prices it in UAH at the NBU rate of its day. */
  abstract createCash(entry: NewCashTransaction): Observable<Transaction>;

  /** Deletes a cash entry (bank rows come back with the next import, so only cash). */
  abstract remove(id: string): Observable<void>;
}
