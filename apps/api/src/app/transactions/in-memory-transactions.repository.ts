import {
  isExpense,
  toMonthKey,
  type CategoryId,
  type MonthKey,
  type Transaction,
} from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import {
  CategoryTotal,
  ImportedTransaction,
  NewTransaction,
  TransactionPatch,
  TransactionsRepository,
  TransactionSearch,
} from './transactions.repository';

/**
 * Array-backed repository with the same behaviour as the Prisma one.
 * Used by unit tests, so the service's rules are tested without a database.
 */
export class InMemoryTransactionsRepository extends TransactionsRepository {
  /** Row hash → transaction id: what the unique index on import_hash is in Postgres. */
  private readonly importHashes = new Map<string, string>();

  constructor(private rows: Transaction[] = []) {
    super();
  }

  async existingImportHashes(hashes: readonly string[]): Promise<Set<string>> {
    return new Set(hashes.filter((h) => this.importHashes.has(h)));
  }

  async createImported(rows: readonly ImportedTransaction[]): Promise<number> {
    let inserted = 0;
    for (const { importHash, ...data } of rows) {
      if (this.importHashes.has(importHash)) continue;
      const { id } = await this.create(data);
      this.importHashes.set(importHash, id);
      inserted++;
    }
    return inserted;
  }

  async create(data: NewTransaction): Promise<Transaction> {
    const transaction: Transaction = { id: randomUUID(), ...data };
    this.rows.push(transaction);
    return transaction;
  }

  async search(
    s: TransactionSearch,
  ): Promise<{ items: Transaction[]; total: number }> {
    const term = s.query.trim().toLowerCase();
    const filtered = this.rows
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

  async findById(id: string): Promise<Transaction | null> {
    return this.rows.find((t) => t.id === id) ?? null;
  }

  async update(
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null> {
    const current = await this.findById(id);
    if (!current) return null;
    const updated = { ...current, ...patch };
    this.rows = this.rows.map((t) => (t.id === id ? updated : t));
    return updated;
  }

  async delete(id: string): Promise<void> {
    this.rows = this.rows.filter((t) => t.id !== id);
    // Like Postgres: a deleted row's hash no longer blocks re-importing it.
    for (const [hash, rowId] of this.importHashes)
      if (rowId === id) this.importHashes.delete(hash);
  }

  async suggestMerchants(term: string, limit: number): Promise<string[]> {
    const needle = term.trim().toLowerCase();
    return [...new Set(this.rows.map((t) => t.description))]
      .filter((name) => name.toLowerCase().includes(needle))
      .sort()
      .slice(0, limit);
  }

  async spendingByCategory(month?: MonthKey): Promise<CategoryTotal[]> {
    const totals = new Map<CategoryId, CategoryTotal>();
    for (const t of this.rows) {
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
}
