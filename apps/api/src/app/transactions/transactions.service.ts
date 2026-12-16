import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  buildDemoTransactions,
  DEMO_RATE_TO_UAH,
  isExpense,
  toMonthKey,
  type CategoryId,
  type MonthKey,
  type Transaction,
} from '@ledger-ai/shared/models';
import { randomUUID } from 'node:crypto';
import { CreateCashTransactionDto } from './dto/create-cash-transaction.dto';
import { ListTransactionsQuery } from './dto/list-transactions.query';
import { UpdateTransactionDto } from './dto/update-transaction.dto';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface SpendingSummary {
  month: MonthKey | null;
  /** Money out, excluding transfers between own accounts. Positive kopecks. */
  totalSpentUahMinor: number;
  byCategory: { category: CategoryId; spentUahMinor: number; count: number }[];
}

/**
 * Business logic over an in-memory store seeded with the same demo data as the web app.
 * Next step: replace the array with Postgres via Prisma; the controller won't change.
 * Singleton scope: one instance (and one array) per process.
 */
@Injectable()
export class TransactionsService {
  private transactions: Transaction[] = buildDemoTransactions();

  createCash(dto: CreateCashTransactionDto): Transaction {
    const { amountMinor, currency } = dto.amount;
    const transaction: Transaction = {
      id: randomUUID(),
      source: 'cash',
      bookedAt: dto.bookedAt,
      description: dto.description.trim(),
      amount: { amountMinor, currency },
      // TODO: NBU rate for the booking date instead of fixed demo rates
      amountUahMinor: Math.round(amountMinor * DEMO_RATE_TO_UAH[currency]),
      category: dto.category,
      isTransfer: false,
    };
    this.transactions.push(transaction);
    return transaction;
  }

  findAll(q: ListTransactionsQuery): Paginated<Transaction> {
    const term = q.query.trim().toLowerCase();
    const filtered = this.transactions
      .filter((t) => !q.month || toMonthKey(t.bookedAt) === q.month)
      .filter((t) => q.sources.length === 0 || q.sources.includes(t.source))
      .filter((t) => q.category === 'all' || t.category === q.category)
      .filter((t) => !term || t.description.toLowerCase().includes(term))
      .sort((a, b) => b.bookedAt.localeCompare(a.bookedAt)); // newest first
    const start = (q.page - 1) * q.limit;
    return { items: filtered.slice(start, start + q.limit), total: filtered.length, page: q.page, limit: q.limit };
  }

  /** Spending per category: the data the AI chat tool `getSpendingSummary` will use. */
  summary(month?: MonthKey): SpendingSummary {
    const byCategory = new Map<CategoryId, { spentUahMinor: number; count: number }>();
    for (const t of this.transactions) {
      if (!isExpense(t) || (month && toMonthKey(t.bookedAt) !== month)) continue;
      const row = byCategory.get(t.category) ?? { spentUahMinor: 0, count: 0 };
      row.spentUahMinor += -t.amountUahMinor;
      row.count += 1;
      byCategory.set(t.category, row);
    }
    const rows = [...byCategory].map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.spentUahMinor - a.spentUahMinor);
    return {
      month: month ?? null,
      totalSpentUahMinor: rows.reduce((sum, r) => sum + r.spentUahMinor, 0),
      byCategory: rows,
    };
  }

  findOne(id: string): Transaction {
    const transaction = this.transactions.find((t) => t.id === id);
    if (!transaction) throw new NotFoundException(`Transaction ${id} not found`);
    return transaction;
  }

  update(id: string, dto: UpdateTransactionDto): Transaction {
    const updated: Transaction = { ...this.findOne(id), ...dto };
    this.transactions = this.transactions.map((t) => (t.id === id ? updated : t));
    return updated;
  }

  remove(id: string): void {
    const transaction = this.findOne(id);
    // Bank rows come from statements: deleting one would silently break totals
    // and come back on the next import. Only manual cash entries can be deleted.
    if (transaction.source !== 'cash') {
      throw new BadRequestException('Only cash transactions can be deleted');
    }
    this.transactions = this.transactions.filter((t) => t.id !== id);
  }
}
