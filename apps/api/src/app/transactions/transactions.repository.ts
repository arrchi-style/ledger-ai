import {
  DEFAULT_TIME_ZONE,
  periodRangeIn,
  type CategoryId,
  type CategorySpent,
  type DisplayCurrency,
  type FeedTransaction,
  type MonthKey,
  type MonthSpent,
  type Period,
  type RuleEffect,
  type SaveRuleResult,
  type SourceId,
  type Transaction,
  type TransactionRule,
} from '@ledger-ai/shared/models';

/** What the feed and the spending summary are narrowed to: one definition for both. */
export interface TransactionQuery {
  /** Owner: always required, so no query can forget it. */
  userId: string;
  /** Absent = all time. */
  period?: Period;
  /** The IANA zone whose calendar months `period` and the month sums use. Absent = UTC. */
  timeZone?: string;
  /** Empty array = all sources. */
  sources: readonly SourceId[];
  /** Wallet ids; absent or empty = any wallet, or none. */
  wallets?: readonly string[];
  category: CategoryId | 'all';
  /** Case-insensitive substring of the description; empty = no filter. */
  query: string;
  /**
   * The currency of the feed's `display` amounts and of the sums. Absent = UAH. Another currency
   * reads the NBU rate of each row's booking day (Kyiv date) from the rate cache, so the caller
   * fills the cache first (`bookingDays`); a day missing from it takes the latest earlier rate.
   */
  displayCurrency?: DisplayCurrency;
}

export interface TransactionSearch extends TransactionQuery {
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
/** Rows of one source in a time window, for pairing own transfers between cards. */
export interface WindowSearch {
  source: SourceId;
  /** Inclusive UTC ISO bounds. */
  from: string;
  to: string;
}

/** A stored row with its import hash (null for a cash entry). */
export type StoredTransaction = Transaction & { importHash: string | null };

/**
 * A statement row: carries the row hash that makes re-imports a no-op, and the card balance
 * after it when the bank gives one (the balance chain that finds the wallet of later imports).
 */
export type ImportedTransaction = NewTransaction & {
  importHash: string;
  balanceMinor?: number | null;
};

/** A stored statement row found again in a file, with the balance the file gives for it. */
export interface ReimportedRow {
  readonly importHash: string;
  readonly balanceMinor: number | null;
}

/**
 * The stored rows of a wallet next to a statement, by booking time: the latest one before it
 * and the earliest one after it that have a balance. `amountMinor` is that row's amount in the
 * wallet's currency, null when the row only kept another currency (a USD card paying in IDR).
 */
export interface WalletBalances {
  readonly walletId: string;
  readonly before: { readonly balanceMinor: number } | null;
  readonly after: {
    readonly balanceMinor: number;
    readonly amountMinor: number | null;
  } | null;
}
export type TransactionPatch = Partial<
  Pick<Transaction, 'category' | 'isTransfer' | 'returned' | 'walletId'>
>;

export type CategoryTotal = CategorySpent;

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
  ): Promise<{ items: FeedTransaction[]; total: number }>;
  /** Booking days (Kyiv dates, YYYY-MM-DD) of the matching rows: the rates a query will read. */
  abstract bookingDays(query: TransactionQuery): Promise<string[]>;
  abstract findById(userId: string, id: string): Promise<Transaction | null>;
  /** Null when there is no such transaction for this user. */
  abstract update(
    userId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null>;
  abstract delete(userId: string, id: string): Promise<void>;
  /**
   * Marks these rows of this user as own transfers (category "transfers") in one write.
   * Ids of other users or of no row are ignored. Returns how many rows were changed.
   */
  abstract markTransfers(
    userId: string,
    ids: readonly string[],
  ): Promise<number>;
  /** Distinct descriptions containing the term (case-insensitive), alphabetical. */
  abstract suggestMerchants(
    userId: string,
    term: string,
    limit: number,
  ): Promise<string[]>;
  /**
   * Distinct descriptions of spending still in "other" (money out, not an own transfer): what an
   * AI could categorize. Most frequent first, so a short list covers the most rows; ties A→Z.
   */
  abstract uncategorizedDescriptions(
    userId: string,
    limit: number,
  ): Promise<string[]>;
  /**
   * Real spending (money out, transfers excluded) per category, biggest first. Sums and months
   * are in `displayCurrency`, each row at its own day's rate, so the months add up to the total.
   */
  abstract spendingByCategory(
    query: TransactionQuery,
  ): Promise<CategoryTotal[]>;
  /** Real spending per calendar month in `timeZone`, oldest first: only months that have some. */
  abstract spendingByMonth(query: TransactionQuery): Promise<MonthSpent[]>;
  /** Months with at least one row, newest first: what the period picker offers. */
  abstract months(userId: string, timeZone?: string): Promise<MonthKey[]>;
  /** Rows with exactly this description: what "apply to all" would change. */
  abstract countByDescription(
    userId: string,
    description: string,
  ): Promise<number>;
  /** This user's rows of exactly this amount and currency in the window, oldest first. */
  abstract findByAmount(
    userId: string,
    search: AmountSearch,
  ): Promise<Transaction[]>;
  /** This user's rows of the source in the window not marked as own transfers, oldest first. */
  abstract findUnmarked(
    userId: string,
    search: WindowSearch,
  ): Promise<StoredTransaction[]>;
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
  /** The distinct wallets (null: none) of this user's rows with these hashes. */
  abstract walletsOfImported(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string | null>>;
  /**
   * Puts this user's rows with these hashes in the wallet and fills a balance they lack (rows
   * imported before balances were kept). Returns how many changed wallet.
   */
  abstract assignWallet(
    userId: string,
    rows: readonly ReimportedRow[],
    walletId: string,
  ): Promise<number>;
  /**
   * For each wallet, its stored rows around the window (`from` and `to` ISO instants, both
   * outside: rows at those instants are the statement's own). `currency` is the wallets' one.
   */
  abstract balancesAround(
    userId: string,
    walletIds: readonly string[],
    currency: string,
    window: { readonly from: string; readonly to: string },
  ): Promise<WalletBalances[]>;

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

/** [first moment of `from`, first moment of the month after `to`) in the zone. */
export function periodRange(
  period: Period,
  timeZone: string = DEFAULT_TIME_ZONE,
): { gte: Date; lt: Date } {
  return periodRangeIn(period, timeZone);
}
