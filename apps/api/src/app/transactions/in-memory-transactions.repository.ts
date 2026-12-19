import {
  isExpense,
  toMonthKey,
  type CategoryId,
  type MonthKey,
  type RuleEffect,
  type SaveRuleResult,
  type Transaction,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import {
  AmountSearch,
  CategoryTotal,
  ImportedTransaction,
  NewTransaction,
  TransactionPatch,
  TransactionsRepository,
  TransactionSearch,
} from './transactions.repository';

interface StoredRow {
  readonly userId: string;
  readonly transaction: Transaction;
  readonly importHash: string | null;
}

/**
 * Array-backed repository with the same behaviour as the Prisma one (the contract tests prove
 * it). Used by unit tests, so the service's rules are tested without a database.
 */
export class InMemoryTransactionsRepository extends TransactionsRepository {
  private rows: StoredRow[];
  private rules: { userId: string; rule: TransactionRule }[] = [];

  /** `seed` rows belong to `ownerId`. */
  constructor(seed: readonly Transaction[] = [], ownerId = 'test-user') {
    super();
    this.rows = seed.map((transaction) => ({
      userId: ownerId,
      transaction,
      importHash: null,
    }));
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
  ): Promise<{ items: Transaction[]; total: number }> {
    const term = s.query.trim().toLowerCase();
    const filtered = this.own(s.userId)
      .filter((t) => !s.month || toMonthKey(t.bookedAt) === s.month)
      .filter((t) => s.sources.length === 0 || s.sources.includes(t.source))
      .filter((t) => s.category === 'all' || t.category === s.category)
      .filter((t) => !term || t.description.toLowerCase().includes(term))
      // Same order as Postgres: bookedAt desc, then id asc (byte order, not locale order).
      .sort(
        (a, b) =>
          b.bookedAt.localeCompare(a.bookedAt) || (a.id < b.id ? -1 : 1),
      );
    return {
      items: filtered.slice(s.skip, s.skip + s.take),
      total: filtered.length,
    };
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

  async spendingByCategory(
    userId: string,
    month?: MonthKey,
  ): Promise<CategoryTotal[]> {
    const totals = new Map<CategoryId, CategoryTotal>();
    for (const t of this.own(userId)) {
      if (!isExpense(t) || (month && toMonthKey(t.bookedAt) !== month))
        continue;
      const row = totals.get(t.category) ?? {
        category: t.category,
        spentUahMinor: 0,
        count: 0,
      };
      row.spentUahMinor += -t.amountUahMinor;
      row.count += 1;
      totals.set(t.category, row);
    }
    return [...totals.values()].sort(
      (a, b) => b.spentUahMinor - a.spentUahMinor,
    );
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
    for (const { importHash, ...data } of rows) {
      // The unique index on (user_id, import_hash).
      if ((await this.existingImportHashes(userId, [importHash])).size > 0)
        continue;
      this.insert(userId, data, importHash);
      inserted++;
    }
    return inserted;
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
        transaction: {
          ...r.transaction,
          category: rule.category ?? r.transaction.category,
          isTransfer: rule.isTransfer ?? r.transaction.isTransfer,
        },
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
  ): Transaction {
    const transaction: Transaction = { id: randomUUID(), ...data };
    this.rows.push({ userId, transaction, importHash });
    return transaction;
  }
}
