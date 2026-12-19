import { Injectable } from '@nestjs/common';
import type {
  MonthKey,
  RuleEffect,
  SaveRuleResult,
  Transaction,
  TransactionRule,
} from '@ledger-ai/shared/models';
import {
  Prisma,
  type Transaction as TransactionRow,
  type TransactionRule as RuleRow,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  AmountSearch,
  CategoryTotal,
  ImportedTransaction,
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

/** Shared model → insert data. */
function toRow(userId: string, data: NewTransaction) {
  return {
    userId,
    source: data.source,
    bookedAt: new Date(data.bookedAt),
    description: data.description,
    amountMinor: data.amount.amountMinor,
    currency: data.amount.currency,
    amountUahMinor: data.amountUahMinor,
    category: data.category,
    isTransfer: data.isTransfer,
    mcc: data.mcc,
  };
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

function toRule(row: RuleRow): TransactionRule {
  return {
    id: row.id,
    description: row.description,
    category: row.category,
    isTransfer: row.isTransfer,
    createdAt: row.createdAt.toISOString(),
  };
}

const isNotFound = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';

@Injectable()
export class PrismaTransactionsRepository extends TransactionsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(userId: string, data: NewTransaction): Promise<Transaction> {
    const row = await this.prisma.transaction.create({
      data: toRow(userId, data),
    });
    return toTransaction(row);
  }

  async search(
    s: TransactionSearch,
  ): Promise<{ items: Transaction[]; total: number }> {
    // Filtering, sorting and paging happen in SQL: only one page leaves the database.
    const where: Prisma.TransactionWhereInput = {
      userId: s.userId,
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

  async findById(userId: string, id: string): Promise<Transaction | null> {
    // findFirst, not findUnique: the id alone is unique, but the owner must match too.
    const row = await this.prisma.transaction.findFirst({
      where: { id, userId },
    });
    return row && toTransaction(row);
  }

  async update(
    userId: string,
    id: string,
    patch: TransactionPatch,
  ): Promise<Transaction | null> {
    try {
      // A unique where may carry extra filters: someone else's id is simply "not found".
      return toTransaction(
        await this.prisma.transaction.update({
          where: { id, userId },
          data: patch,
        }),
      );
    } catch (e) {
      // P2025: "record to update not found". Anything else is a real error.
      if (isNotFound(e)) return null;
      throw e;
    }
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.prisma.transaction.deleteMany({ where: { id, userId } });
  }

  async suggestMerchants(
    userId: string,
    term: string,
    limit: number,
  ): Promise<string[]> {
    // SELECT DISTINCT description ... WHERE user_id = $1 AND description ILIKE '%term%' ...
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        description: { contains: term.trim(), mode: 'insensitive' },
      },
      distinct: ['description'],
      select: { description: true },
      orderBy: { description: 'asc' },
      take: limit,
    });
    return rows.map((r) => r.description);
  }

  async spendingByCategory(
    userId: string,
    month?: MonthKey,
  ): Promise<CategoryTotal[]> {
    // SELECT category, SUM(amount_uah_minor), COUNT(*) ... GROUP BY category
    const groups = await this.prisma.transaction.groupBy({
      by: ['category'],
      where: {
        userId,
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

  async findByAmount(userId: string, s: AmountSearch): Promise<Transaction[]> {
    // user_id leads the (user_id, booked_at) index: a narrow time range of one user's rows.
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        currency: s.currency,
        amountMinor: s.amountMinor,
        bookedAt: { gte: new Date(s.from), lte: new Date(s.to) },
      },
      orderBy: [{ bookedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toTransaction);
  }

  async existingImportHashes(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    // Served by the unique index on (user_id, import_hash).
    const rows = await this.prisma.transaction.findMany({
      where: { userId, importHash: { in: [...hashes] } },
      select: { importHash: true },
    });
    return new Set(rows.map((r) => r.importHash).filter((h) => h !== null));
  }

  async createImported(
    userId: string,
    rows: readonly ImportedTransaction[],
  ): Promise<number> {
    if (rows.length === 0) return 0;
    // One INSERT ... ON CONFLICT DO NOTHING: the unique index decides what is a duplicate,
    // so two imports of the same file racing each other still insert every row once.
    const { count } = await this.prisma.transaction.createMany({
      data: rows.map((r) => ({
        ...toRow(userId, r),
        importHash: r.importHash,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  async listRules(userId: string): Promise<TransactionRule[]> {
    const rows = await this.prisma.transactionRule.findMany({
      where: { userId },
      orderBy: { description: 'asc' },
    });
    return rows.map(toRule);
  }

  async saveRule(
    userId: string,
    description: string,
    effect: RuleEffect,
  ): Promise<SaveRuleResult> {
    // Interactive transaction: the UPDATE needs the merged rule the UPSERT returns.
    return this.prisma.$transaction(async (tx) => {
      // INSERT ... ON CONFLICT (user_id, description) DO UPDATE: no read-then-write race.
      const rule = await tx.transactionRule.upsert({
        where: { userId_description: { userId, description } },
        create: {
          userId,
          description,
          category: effect.category ?? null,
          isTransfer: effect.isTransfer ?? null,
        },
        update: effect, // undefined fields are left alone
      });
      const { count } = await tx.transaction.updateMany({
        where: { userId, description },
        data: {
          ...(rule.category !== null && { category: rule.category }),
          ...(rule.isTransfer !== null && { isTransfer: rule.isTransfer }),
        },
      });
      return { rule: toRule(rule), updated: count };
    });
  }

  async deleteRule(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.transactionRule.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}
