import { Injectable } from '@nestjs/common';
import type { MonthKey, Transaction } from '@ledger-ai/shared/models';
import {
  Prisma,
  type Transaction as TransactionRow,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CategoryTotal,
  monthRange,
  NewTransaction,
  TransactionPatch,
  TransactionsRepository,
  TransactionSearch,
} from './transactions.repository';

/**
 * BIGINT column → JS number. The domain keeps `number`: JSON has no bigint, and every real
 * amount is far below 2^53. Past that, fail loudly instead of silently losing precision.
 */
function toSafeNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n))
    throw new RangeError(`Amount ${value} is past 2^53`);
  return n;
}

/** Row → shared model. Prisma types never leave this file. */
function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    source: row.source,
    bookedAt: row.bookedAt.toISOString(),
    description: row.description,
    amount: {
      amountMinor: toSafeNumber(row.amountMinor),
      currency: row.currency,
    },
    amountUahMinor: row.amountUahMinor,
    category: row.category,
    isTransfer: row.isTransfer,
    mcc: row.mcc,
  };
}

@Injectable()
export class PrismaTransactionsRepository extends TransactionsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(data: NewTransaction): Promise<Transaction> {
    const row = await this.prisma.transaction.create({
      data: {
        source: data.source,
        bookedAt: new Date(data.bookedAt),
        description: data.description,
        amountMinor: data.amount.amountMinor,
        currency: data.amount.currency,
        amountUahMinor: data.amountUahMinor,
        category: data.category,
        isTransfer: data.isTransfer,
        mcc: data.mcc,
      },
    });
    return toTransaction(row);
  }

  async search(
    s: TransactionSearch,
  ): Promise<{ items: Transaction[]; total: number }> {
    // Filtering, sorting and paging happen in SQL: only one page leaves the database.
    const where: Prisma.TransactionWhereInput = {
      ...(s.month && { bookedAt: monthRange(s.month) }),
      ...(s.sources.length > 0 && { source: { in: [...s.sources] } }),
      ...(s.category !== 'all' && { category: s.category }),
      // ILIKE '%term%': fine for one user's data; at scale a pg_trgm index would back it.
      ...(s.query.trim() && {
        description: { contains: s.query.trim(), mode: 'insensitive' },
      }),
    };
    // Two queries in one DB transaction, so `total` matches the page it was counted for.
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        // `id` as a tie-breaker: rows with the same bookedAt keep a stable order across pages.
        orderBy: [{ bookedAt: 'desc' }, { id: 'asc' }],
        skip: s.skip,
        take: s.take,
      }),
      this.prisma.transaction.count({ where }),
    ]);
    return { items: rows.map(toTransaction), total };
  }

  async findById(id: string): Promise<Transaction | null> {
    const row = await this.prisma.transaction.findUnique({ where: { id } });
    return row && toTransaction(row);
  }

  async update(
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null> {
    try {
      return toTransaction(
        await this.prisma.transaction.update({ where: { id }, data: patch }),
      );
    } catch (e) {
      // P2025: "record to update not found". Anything else is a real error.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      )
        return null;
      throw e;
    }
  }

  async delete(id: string): Promise<void> {
    await this.prisma.transaction.delete({ where: { id } });
  }

  async suggestMerchants(term: string, limit: number): Promise<string[]> {
    // SELECT DISTINCT description ... WHERE description ILIKE '%term%' ORDER BY description LIMIT n
    const rows = await this.prisma.transaction.findMany({
      where: { description: { contains: term.trim(), mode: 'insensitive' } },
      distinct: ['description'],
      select: { description: true },
      orderBy: { description: 'asc' },
      take: limit,
    });
    return rows.map((r) => r.description);
  }

  async spendingByCategory(month?: MonthKey): Promise<CategoryTotal[]> {
    // SELECT category, SUM(amount_uah_minor), COUNT(*) ... GROUP BY category
    const groups = await this.prisma.transaction.groupBy({
      by: ['category'],
      where: {
        isTransfer: false,
        amountUahMinor: { lt: 0 },
        ...(month && { bookedAt: monthRange(month) }),
      },
      _sum: { amountUahMinor: true },
      _count: { _all: true },
      orderBy: { _sum: { amountUahMinor: 'asc' } }, // most negative = biggest spending first
    });
    return groups.map((g) => ({
      category: g.category,
      spentUahMinor: -(g._sum.amountUahMinor ?? 0),
      count: g._count._all,
    }));
  }
}
