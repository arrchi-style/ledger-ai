import type {
  CategoryId,
  MonthKey,
  SourceId,
  Transaction,
} from '@ledger-ai/shared/models';

export interface TransactionSearch {
  month?: MonthKey;
  /** Empty array = all sources. */
  sources: readonly SourceId[];
  category: CategoryId | 'all';
  /** Case-insensitive substring of the description; empty = no filter. */
  query: string;
  skip: number;
  take: number;
}

export type NewTransaction = Omit<Transaction, 'id'>;
/** A statement row: carries the row hash that makes re-imports a no-op. */
export type ImportedTransaction = NewTransaction & { importHash: string };
export type TransactionPatch = Partial<
  Pick<Transaction, 'category' | 'isTransfer'>
>;

export interface CategoryTotal {
  category: CategoryId;
  /** Positive kopecks. */
  spentUahMinor: number;
  count: number;
}

/**
 * Storage contract for transactions. The service holds business rules, the repository only
 * reads and writes. An abstract class (not an interface) because Nest needs a runtime token
 * for DI: interfaces disappear after compilation.
 */
export abstract class TransactionsRepository {
  abstract create(data: NewTransaction): Promise<Transaction>;
  /** Newest first. */
  abstract search(
    search: TransactionSearch,
  ): Promise<{ items: Transaction[]; total: number }>;
  abstract findById(id: string): Promise<Transaction | null>;
  /** Null when there is no such transaction. */
  abstract update(
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null>;
  abstract delete(id: string): Promise<void>;
  /** Distinct descriptions containing the term (case-insensitive), alphabetical. */
  abstract suggestMerchants(term: string, limit: number): Promise<string[]>;
  /** Real spending (money out, transfers excluded), biggest category first. */
  abstract spendingByCategory(month?: MonthKey): Promise<CategoryTotal[]>;
  /** Which of these row hashes are already stored. */
  abstract existingImportHashes(
    hashes: readonly string[],
  ): Promise<Set<string>>;
  /**
   * Inserts statement rows, silently skipping any whose hash is already stored (or repeats
   * earlier in the same call). Returns how many were inserted. Safe to call twice.
   */
  abstract createImported(
    rows: readonly ImportedTransaction[],
  ): Promise<number>;
}

/** [first moment of the month, first moment of the next month) in UTC. */
export function monthRange(month: MonthKey): { gte: Date; lt: Date } {
  const [year, m] = month.split('-').map(Number);
  return {
    gte: new Date(Date.UTC(year, m - 1, 1)),
    lt: new Date(Date.UTC(year, m, 1)),
  };
}
