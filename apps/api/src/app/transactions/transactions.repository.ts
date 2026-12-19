import type {
  CategoryId,
  MonthKey,
  RuleEffect,
  SaveRuleResult,
  SourceId,
  Transaction,
  TransactionRule,
} from '@ledger-ai/shared/models';

export interface TransactionSearch {
  /** Owner: always required, so no query can forget it. */
  userId: string;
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

/** Rows of one exact amount in a time window: the payment side of a P2P trade. */
export interface AmountSearch {
  currency: string;
  /** Signed: +40 600 finds money in of exactly 406.00, −40 600 money out. */
  amountMinor: number;
  /** Inclusive UTC ISO bounds. */
  from: string;
  to: string;
}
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
 *
 * Every method takes the owner's id and only ever touches that user's rows. Another user's id
 * behaves exactly like an id that does not exist (null / no-op), so the API cannot even reveal
 * that a row exists. This is the tenant boundary; it lives here, not in each controller.
 */
export abstract class TransactionsRepository {
  abstract create(userId: string, data: NewTransaction): Promise<Transaction>;
  /** Newest first. */
  abstract search(
    search: TransactionSearch,
  ): Promise<{ items: Transaction[]; total: number }>;
  abstract findById(userId: string, id: string): Promise<Transaction | null>;
  /** Null when there is no such transaction for this user. */
  abstract update(
    userId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null>;
  abstract delete(userId: string, id: string): Promise<void>;
  /** Distinct descriptions containing the term (case-insensitive), alphabetical. */
  abstract suggestMerchants(
    userId: string,
    term: string,
    limit: number,
  ): Promise<string[]>;
  /** Real spending (money out, transfers excluded), biggest category first. */
  abstract spendingByCategory(
    userId: string,
    month?: MonthKey,
  ): Promise<CategoryTotal[]>;
  /** This user's rows of exactly this amount and currency in the window, oldest first. */
  abstract findByAmount(
    userId: string,
    search: AmountSearch,
  ): Promise<Transaction[]>;
  /** Which of these row hashes this user already has. */
  abstract existingImportHashes(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string>>;
  /**
   * Inserts statement rows, silently skipping any whose hash this user already has (or that
   * repeat earlier in the same call). Returns how many were inserted. Safe to call twice.
   */
  abstract createImported(
    userId: string,
    rows: readonly ImportedTransaction[],
  ): Promise<number>;

  // Rules live here, not in a repository of their own: saving one also rewrites the matching
  // transactions, and both writes must commit together (one DB transaction).

  /** This user's rules, by description A→Z. */
  abstract listRules(userId: string): Promise<TransactionRule[]>;
  /**
   * Creates the rule for this description, or merges `effect` into the existing one (fields not
   * given keep their value), then applies the whole rule to every matching transaction. Atomic.
   */
  abstract saveRule(
    userId: string,
    description: string,
    effect: RuleEffect,
  ): Promise<SaveRuleResult>;
  /** False when this user has no such rule. Rows it already changed stay as they are. */
  abstract deleteRule(userId: string, id: string): Promise<boolean>;
}

/** [first moment of the month, first moment of the next month) in UTC. */
export function monthRange(month: MonthKey): { gte: Date; lt: Date } {
  const [year, m] = month.split('-').map(Number);
  return {
    gte: new Date(Date.UTC(year, m - 1, 1)),
    lt: new Date(Date.UTC(year, m, 1)),
  };
}
