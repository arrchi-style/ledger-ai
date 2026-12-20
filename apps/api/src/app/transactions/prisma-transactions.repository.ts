import { Injectable } from '@nestjs/common';
import type {
  MonthKey,
  MonthSpent,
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
  StoredTransaction,
  WindowSearch,
  CategoryTotal,
  ImportedTransaction,
  NewTransaction,
  periodRange,
  TransactionPatch,
  TransactionQuery,
  TransactionsRepository,
  TransactionSearch,
} from './transactions.repository';

/** `%`, `_` and backslash in a search term are letters, not LIKE wildcards. */
const likeLiteral = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The feed's and the summary's filter as a Prisma `where`. */
function whereOf(q: TransactionQuery): Prisma.TransactionWhereInput {
  return {
    userId: q.userId,
    ...(q.period && { bookedAt: periodRange(q.period) }),
    ...(q.sources.length > 0 && { source: { in: [...q.sources] } }),
    ...(q.category !== 'all' && { category: q.category }),
    // ILIKE '%term%': fine for one user's data; at scale a pg_trgm index would back it.
    // Prisma passes `contains` into LIKE as is, so % and _ are escaped here (checked by the
    // contract tests: '%' used to match every row).
    ...(q.query.trim() && {
      description: {
        contains: likeLiteral(q.query.trim()),
        mode: 'insensitive',
      },
    }),
  };
}

/**
 * The same filter as `whereOf`, as SQL, for the one query Prisma cannot express (grouping by a
 * computed month). Every value is a bound parameter.
 */
function sqlWhereOf(q: TransactionQuery): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`user_id = ${q.userId}::uuid`];
  if (q.period) {
    const { gte, lt } = periodRange(q.period);
    conditions.push(Prisma.sql`booked_at >= ${gte} AND booked_at < ${lt}`);
  }
  if (q.sources.length > 0)
    conditions.push(
      Prisma.sql`source::text IN (${Prisma.join([...q.sources])})`,
    );
  if (q.category !== 'all')
    conditions.push(Prisma.sql`category::text = ${q.category}`);
  if (q.query.trim())
    conditions.push(
      Prisma.sql`description ILIKE ${`%${likeLiteral(q.query.trim())}%`}`,
    );
  return Prisma.join(conditions, ' AND ');
}

/** A month as text, in UTC like every other month boundary in the app. */
const MONTH_OF_ROW = Prisma.sql`to_char(booked_at AT TIME ZONE 'UTC', 'YYYY-MM')`;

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
    returned: data.returned ?? false,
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
    returned: row.returned,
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
    const where = whereOf(s);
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

  async spendingByCategory(q: TransactionQuery): Promise<CategoryTotal[]> {
    // SELECT category, SUM(amount_uah_minor), COUNT(*) ... GROUP BY category
    const groups = await this.prisma.transaction.groupBy({
      by: ['category'],
      where: { ...whereOf(q), isTransfer: false, amountUahMinor: { lt: 0 } },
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

  async spendingByMonth(q: TransactionQuery): Promise<MonthSpent[]> {
    // SUM over INT is BIGINT in Postgres: years of kopecks can pass 2^31.
    const rows = await this.prisma.$queryRaw<
      { month: string; total: bigint }[]
    >`
      SELECT ${MONTH_OF_ROW} AS month, SUM(amount_uah_minor)::bigint AS total
      FROM transactions
      WHERE ${sqlWhereOf(q)} AND is_transfer = false AND amount_uah_minor < 0
      GROUP BY 1
      ORDER BY 1`;
    return rows.map((r) => ({
      month: r.month as MonthKey,
      spentUahMinor: -toSafeNumber(r.total),
    }));
  }

  async months(userId: string): Promise<MonthKey[]> {
    const rows = await this.prisma.$queryRaw<{ month: string }[]>`
      SELECT DISTINCT ${MONTH_OF_ROW} AS month
      FROM transactions
      WHERE user_id = ${userId}::uuid
      ORDER BY 1 DESC`;
    return rows.map((r) => r.month as MonthKey);
  }

  countByDescription(userId: string, description: string): Promise<number> {
    return this.prisma.transaction.count({ where: { userId, description } });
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

  async findUnmarked(
    userId: string,
    s: WindowSearch,
  ): Promise<StoredTransaction[]> {
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        source: s.source,
        isTransfer: false,
        bookedAt: { gte: new Date(s.from), lte: new Date(s.to) },
      },
      orderBy: [{ bookedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => ({ ...toTransaction(r), importHash: r.importHash }));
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
      // Like applyRules: the category goes to every row, the own-transfer flag skips returned
      // payments (they net to zero whatever the shop is).
      const where = { userId, description };
      // One after the other: an interactive transaction runs on one connection.
      const byCategory =
        rule.category === null
          ? { count: 0 }
          : await tx.transaction.updateMany({
              where,
              data: { category: rule.category },
            });
      const byTransfer =
        rule.isTransfer === null
          ? { count: 0 }
          : await tx.transaction.updateMany({
              where: { ...where, returned: false },
              data: { isTransfer: rule.isTransfer },
            });
      return {
        rule: toRule(rule),
        updated: Math.max(byCategory.count, byTransfer.count),
      };
    });
  }

  async deleteRule(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.transactionRule.deleteMany({
      where: { id, userId },
    });
    return count > 0;
  }
}
