import {
  applyRules,
  isExpense,
  DEFAULT_TIME_ZONE,
  monthKeyIn,
  type CategoryId,
  type DisplayCurrency,
  type FeedTransaction,
  type MonthKey,
  type MonthSpent,
  type RuleEffect,
  type SaveRuleResult,
  type Transaction,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import { codesPricedAs } from '../exchange-rates/priced-as';
import { bookingDay, fromUahMinor } from '../exchange-rates/uah';
import {
  AmountSearch,
  StoredTransaction,
  WindowSearch,
  CategoryTotal,
  ImportedTransaction,
  NewTransaction,
  ReimportedRow,
  WalletBalances,
  periodRange,
  TransactionPatch,
  TransactionQuery,
  TransactionsRepository,
  TransactionSearch,
} from './transactions.repository';

/** The same filter as the Prisma `where`, on one row. */
function matches(t: Transaction, q: TransactionQuery): boolean {
  const term = q.query.trim().toLowerCase();
  if (q.period) {
    const { gte, lt } = periodRange(q.period, q.timeZone);
    const at = Date.parse(t.bookedAt);
    if (at < gte.getTime() || at >= lt.getTime()) return false;
  }
  return (
    (q.sources.length === 0 || q.sources.includes(t.source)) &&
    (!q.wallets?.length || q.wallets.includes(t.walletId ?? '')) &&
    (q.category === 'all' || t.category === q.category) &&
    (!term || t.description.toLowerCase().includes(term))
  );
}

/** The row's amount in the wallet's currency: as `amountInWallet` in the Prisma repository. */
function amountInWallet(t: Transaction, currency: string): number | null {
  if (currency === 'UAH') return t.amountUahMinor;
  return t.amount.currency === currency ? t.amount.amountMinor : null;
}

interface StoredRow {
  readonly userId: string;
  readonly transaction: Transaction;
  readonly importHash: string | null;
  readonly balanceMinor?: number | null;
}

/**
 * Array-backed repository with the same behaviour as the Prisma one (the contract tests prove
 * it). Used by unit tests, so the service's rules are tested without a database.
 */
export class InMemoryTransactionsRepository extends TransactionsRepository {
  private rows: StoredRow[];
  private rules: { userId: string; rule: TransactionRule }[] = [];
  /** currency → Kyiv day → UAH per unit: the rate cache the Prisma version joins. */
  private readonly rates = new Map<string, Map<string, string>>();

  /** `seed` rows belong to `ownerId`. */
  constructor(seed: readonly Transaction[] = [], ownerId = 'test-user') {
    super();
    this.rows = seed.map((transaction) => ({
      userId: ownerId,
      transaction,
      importHash: null,
    }));
  }

  /** What a test puts in the rate cache, as the exchange-rates service would. */
  addRates(currency: string, byDay: Readonly<Record<string, string>>): void {
    const days = this.rates.get(currency) ?? new Map<string, string>();
    for (const [day, rate] of Object.entries(byDay)) days.set(day, rate);
    this.rates.set(currency, days);
  }

  /** As `displayAmountOf` in SQL: the original if priced as the currency, else ÷ the latest rate. */
  private displayAmount(t: Transaction, currency: DisplayCurrency): number {
    if (currency === 'UAH') return t.amountUahMinor;
    if (codesPricedAs(currency).includes(t.amount.currency))
      return t.amount.amountMinor;
    const day = bookingDay(t.bookedAt);
    const latest = [...(this.rates.get(currency) ?? [])]
      .filter(([d]) => d <= day)
      .sort(([a], [b]) => (a < b ? 1 : -1))[0];
    if (!latest)
      throw new Error(`No ${currency} rate on or before a row's booking day`);
    return fromUahMinor(t.amountUahMinor, latest[1]);
  }

  private own(userId: string): Transaction[] {
    return this.rows
      .filter((r) => r.userId === userId)
      .map((r) => r.transaction);
  }

  async create(userId: string, data: NewTransaction): Promise<Transaction> {
    return this.insert(userId, data, null);
  }

  async search(
    s: TransactionSearch,
  ): Promise<{ items: FeedTransaction[]; total: number }> {
    const currency = s.displayCurrency ?? 'UAH';
    const filtered = this.own(s.userId)
      .filter((t) => matches(t, s))
      // Same order as Postgres: bookedAt desc, then id asc (byte order, not locale order).
      .sort(
        (a, b) =>
          b.bookedAt.localeCompare(a.bookedAt) || (a.id < b.id ? -1 : 1),
      );
    return {
      items: filtered.slice(s.skip, s.skip + s.take).map((t) => ({
        ...t,
        display: { amountMinor: this.displayAmount(t, currency), currency },
      })),
      total: filtered.length,
    };
  }

  async bookingDays(q: TransactionQuery): Promise<string[]> {
    const days = this.own(q.userId)
      .filter((t) => matches(t, q))
      .map((t) => bookingDay(t.bookedAt));
    return [...new Set(days)].sort();
  }

  async findById(userId: string, id: string): Promise<Transaction | null> {
    return this.own(userId).find((t) => t.id === id) ?? null;
  }

  async update(
    userId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null> {
    const current = await this.findById(userId, id);
    if (!current) return null;
    const updated = { ...current, ...patch };
    this.rows = this.rows.map((r) =>
      r.transaction.id === id ? { ...r, transaction: updated } : r,
    );
    return updated;
  }

  async markTransfers(userId: string, ids: readonly string[]): Promise<number> {
    const wanted = new Set(ids);
    let count = 0;
    this.rows = this.rows.map((r) => {
      if (r.userId !== userId || !wanted.has(r.transaction.id)) return r;
      count++;
      return {
        ...r,
        transaction: {
          ...r.transaction,
          isTransfer: true,
          category: 'transfers' as const,
        },
      };
    });
    return count;
  }

  async delete(userId: string, id: string): Promise<void> {
    // Like Postgres: a deleted row's hash no longer blocks re-importing it.
    this.rows = this.rows.filter(
      (r) => !(r.userId === userId && r.transaction.id === id),
    );
  }

  async suggestMerchants(
    userId: string,
    term: string,
    limit: number,
  ): Promise<string[]> {
    const needle = term.trim().toLowerCase();
    return [...new Set(this.own(userId).map((t) => t.description))]
      .filter((name) => name.toLowerCase().includes(needle))
      .sort()
      .slice(0, limit);
  }

  async uncategorizedDescriptions(
    userId: string,
    limit: number,
  ): Promise<string[]> {
    const counts = new Map<string, number>();
    for (const t of this.own(userId)) {
      if (t.category === 'other' && !t.isTransfer && t.amount.amountMinor < 0) {
        counts.set(t.description, (counts.get(t.description) ?? 0) + 1);
      }
    }
    return [...counts]
      .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, limit)
      .map(([description]) => description);
  }

  async spendingByCategory(q: TransactionQuery): Promise<CategoryTotal[]> {
    const currency = q.displayCurrency ?? 'UAH';
    const totals = new Map<CategoryId, CategoryTotal>();
    for (const t of this.expenses(q)) {
      const row = totals.get(t.category) ?? {
        category: t.category,
        spentMinor: 0,
        count: 0,
      };
      totals.set(t.category, {
        ...row,
        spentMinor: row.spentMinor - this.displayAmount(t, currency),
        count: row.count + 1,
      });
    }
    // Ties by category, as the SQL's ORDER BY: a stable order for equal sums.
    return [...totals.values()].sort(
      (a, b) =>
        b.spentMinor - a.spentMinor || (a.category < b.category ? -1 : 1),
    );
  }

  async spendingByMonth(q: TransactionQuery): Promise<MonthSpent[]> {
    const currency = q.displayCurrency ?? 'UAH';
    const totals = new Map<MonthKey, number>();
    for (const t of this.expenses(q)) {
      const month = monthKeyIn(t.bookedAt, q.timeZone ?? DEFAULT_TIME_ZONE);
      totals.set(
        month,
        (totals.get(month) ?? 0) - this.displayAmount(t, currency),
      );
    }
    return [...totals]
      .map(([month, spentMinor]) => ({ month, spentMinor }))
      .sort((a, b) => (a.month < b.month ? -1 : 1));
  }

  async months(
    userId: string,
    timeZone: string = DEFAULT_TIME_ZONE,
  ): Promise<MonthKey[]> {
    return [
      ...new Set(this.own(userId).map((t) => monthKeyIn(t.bookedAt, timeZone))),
    ]
      .sort()
      .reverse();
  }

  async countByDescription(
    userId: string,
    description: string,
  ): Promise<number> {
    return this.own(userId).filter((t) => t.description === description).length;
  }

  private expenses(q: TransactionQuery): Transaction[] {
    return this.own(q.userId).filter((t) => isExpense(t) && matches(t, q));
  }

  async findByAmount(userId: string, s: AmountSearch): Promise<Transaction[]> {
    const [from, to] = [Date.parse(s.from), Date.parse(s.to)];
    return this.own(userId)
      .filter((t) => {
        const at = Date.parse(t.bookedAt);
        return (
          t.amount.currency === s.currency &&
          t.amount.amountMinor === s.amountMinor &&
          at >= from &&
          at <= to
        );
      })
      .sort(
        (a, b) =>
          a.bookedAt.localeCompare(b.bookedAt) || (a.id < b.id ? -1 : 1),
      );
  }

  async findUnmarked(
    userId: string,
    s: WindowSearch,
  ): Promise<StoredTransaction[]> {
    const [from, to] = [Date.parse(s.from), Date.parse(s.to)];
    return this.rows
      .filter(({ userId: owner, transaction: t }) => {
        const at = Date.parse(t.bookedAt);
        return (
          owner === userId &&
          t.source === s.source &&
          !t.isTransfer &&
          at >= from &&
          at <= to
        );
      })
      .map(({ transaction, importHash }) => ({ ...transaction, importHash }))
      .sort(
        (a, b) =>
          a.bookedAt.localeCompare(b.bookedAt) || (a.id < b.id ? -1 : 1),
      );
  }

  async existingImportHashes(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string>> {
    const stored = new Set(
      this.rows.filter((r) => r.userId === userId).map((r) => r.importHash),
    );
    return new Set(hashes.filter((h) => stored.has(h)));
  }

  async createImported(
    userId: string,
    rows: readonly ImportedTransaction[],
  ): Promise<number> {
    let inserted = 0;
    for (const { importHash, balanceMinor, ...data } of rows) {
      // The unique index on (user_id, import_hash).
      if ((await this.existingImportHashes(userId, [importHash])).size > 0)
        continue;
      this.insert(userId, data, importHash, balanceMinor ?? null);
      inserted++;
    }
    return inserted;
  }

  async walletsOfImported(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string | null>> {
    const wanted = new Set(hashes);
    return new Set(
      this.rows
        .filter((r) => r.userId === userId && r.importHash !== null)
        .filter((r) => wanted.has(r.importHash as string))
        .map((r) => r.transaction.walletId ?? null),
    );
  }

  async assignWallet(
    userId: string,
    rows: readonly ReimportedRow[],
    walletId: string,
  ): Promise<number> {
    const balances = new Map(rows.map((r) => [r.importHash, r.balanceMinor]));
    let moved = 0;
    this.rows = this.rows.map((r) => {
      if (r.userId !== userId || r.importHash === null) return r;
      if (!balances.has(r.importHash)) return r;
      if ((r.transaction.walletId ?? null) !== walletId) moved++;
      return {
        ...r,
        transaction: { ...r.transaction, walletId },
        balanceMinor: r.balanceMinor ?? balances.get(r.importHash) ?? null,
      };
    });
    return moved;
  }

  async balancesAround(
    userId: string,
    walletIds: readonly string[],
    currency: string,
    window: { readonly from: string; readonly to: string },
  ): Promise<WalletBalances[]> {
    const from = Date.parse(window.from);
    const to = Date.parse(window.to);
    return walletIds.map((walletId) => {
      // Oldest first, ties by id: the same order the Prisma version reads them in.
      const rows = this.rows
        .filter(
          (r) =>
            r.userId === userId &&
            r.transaction.walletId === walletId &&
            r.balanceMinor != null,
        )
        .sort(
          (a, b) =>
            Date.parse(a.transaction.bookedAt) -
              Date.parse(b.transaction.bookedAt) ||
            (a.transaction.id < b.transaction.id ? -1 : 1),
        );
      const before = rows
        .filter((r) => Date.parse(r.transaction.bookedAt) < from)
        .at(-1);
      const after = rows.find((r) => Date.parse(r.transaction.bookedAt) > to);
      return {
        walletId,
        before: before ? { balanceMinor: before.balanceMinor as number } : null,
        after: after
          ? {
              balanceMinor: after.balanceMinor as number,
              amountMinor: amountInWallet(after.transaction, currency),
            }
          : null,
      };
    });
  }

  async listRules(userId: string): Promise<TransactionRule[]> {
    return (
      this.rules
        .filter((r) => r.userId === userId)
        .map((r) => r.rule)
        // Byte order; Postgres sorts by collation, so tests use names both agree on.
        .sort((a, b) => (a.description < b.description ? -1 : 1))
    );
  }

  async saveRule(
    userId: string,
    description: string,
    effect: RuleEffect,
  ): Promise<SaveRuleResult> {
    const existing = this.rules.find(
      (r) => r.userId === userId && r.rule.description === description,
    );
    const rule: TransactionRule = {
      id: existing?.rule.id ?? randomUUID(),
      description,
      category: effect.category ?? existing?.rule.category ?? null,
      isTransfer: effect.isTransfer ?? existing?.rule.isTransfer ?? null,
      createdAt: existing?.rule.createdAt ?? new Date().toISOString(),
    };
    this.rules = [
      ...this.rules.filter((r) => r !== existing),
      { userId, rule },
    ];
    let updated = 0;
    this.rows = this.rows.map((r) => {
      if (r.userId !== userId || r.transaction.description !== description)
        return r;
      updated++;
      return {
        ...r,
        transaction: applyRules(r.transaction, new Map([[description, rule]])),
      };
    });
    return { rule, updated };
  }

  async deleteRule(userId: string, id: string): Promise<boolean> {
    const before = this.rules.length;
    this.rules = this.rules.filter(
      (r) => !(r.userId === userId && r.rule.id === id),
    );
    return this.rules.length < before;
  }

  private insert(
    userId: string,
    data: NewTransaction,
    importHash: string | null,
    balanceMinor: number | null = null,
  ): Transaction {
    // Like the column default.
    const transaction: Transaction = {
      id: randomUUID(),
      ...data,
      returned: data.returned ?? false,
      walletId: data.walletId ?? null,
    };
    this.rows.push({ userId, transaction, importHash, balanceMinor });
    return transaction;
  }
}
