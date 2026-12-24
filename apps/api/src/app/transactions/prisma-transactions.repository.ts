import { Injectable } from '@nestjs/common';
import type {
  CategoryId,
  DisplayCurrency,
  FeedTransaction,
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
import { DEFAULT_TIME_ZONE } from '@ledger-ai/shared/models';
import { codesPricedAs } from '../exchange-rates/priced-as';
import { PrismaService } from '../prisma/prisma.service';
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

/** `%`, `_` and backslash in a search term are letters, not LIKE wildcards. */
const likeLiteral = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The feed's and the summary's filter as a Prisma `where`. */
function whereOf(q: TransactionQuery): Prisma.TransactionWhereInput {
  return {
    userId: q.userId,
    ...(q.period && { bookedAt: periodRange(q.period, q.timeZone) }),
    ...(q.sources.length > 0 && { source: { in: [...q.sources] } }),
    ...(q.wallets?.length && { walletId: { in: [...q.wallets] } }),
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
    const { gte, lt } = periodRange(q.period, q.timeZone);
    conditions.push(Prisma.sql`booked_at >= ${gte} AND booked_at < ${lt}`);
  }
  if (q.sources.length > 0)
    conditions.push(
      Prisma.sql`source::text IN (${Prisma.join([...q.sources])})`,
    );
  if (q.wallets?.length)
    conditions.push(
      Prisma.sql`wallet_id IN (${Prisma.join(q.wallets.map((id) => Prisma.sql`${id}::uuid`))})`,
    );
  if (q.category !== 'all')
    conditions.push(Prisma.sql`category::text = ${q.category}`);
  if (q.query.trim())
    conditions.push(
      Prisma.sql`description ILIKE ${`%${likeLiteral(q.query.trim())}%`}`,
    );
  return Prisma.join(conditions, ' AND ');
}

/** The day whose NBU rate applies to a row: its date in Kyiv, as `bookingDay` in uah.ts. */
const KYIV_DAY_OF_ROW = Prisma.sql`(t.booked_at AT TIME ZONE 'Europe/Kyiv')::date`;

/**
 * A row's amount in `currency` as SQL over `transactions t`, and the join it needs. UAH is the
 * stored column. Another currency: a row already in it (or priced as it, USDT as USD) keeps its
 * exact original amount; the rest is the UAH amount ÷ the rate of the booking day, or of the
 * latest earlier day the cache has (today before NBU publishes it). The caller fills the cache
 * first, so a row with no rate at all would need an empty cache and an unpublished day.
 * `round(numeric)` rounds halves away from zero, like `fromUahMinor`.
 */
function displayAmountOf(currency: DisplayCurrency): {
  amount: Prisma.Sql;
  join: Prisma.Sql;
} {
  if (currency === 'UAH')
    return {
      amount: Prisma.sql`t.amount_uah_minor::bigint`,
      join: Prisma.empty,
    };
  return {
    amount: Prisma.sql`CASE
      WHEN t.currency IN (${Prisma.join(codesPricedAs(currency))}) THEN t.amount_minor
      ELSE round(t.amount_uah_minor / r.rate)::bigint
    END`,
    join: Prisma.sql`LEFT JOIN LATERAL (
      SELECT rate FROM exchange_rates
      WHERE currency = ${currency} AND date <= ${KYIV_DAY_OF_ROW}
      ORDER BY date DESC
      LIMIT 1
    ) r ON true`,
  };
}

/**
 * A row's month as text, in the user's zone: the same boundaries as `periodRange`. `booked_at`
 * is timestamptz, so AT TIME ZONE gives the wall-clock time there. The zone is a bound
 * parameter, checked against the IANA list before it gets here.
 */
const monthOfRow = (timeZone: string = DEFAULT_TIME_ZONE) =>
  Prisma.sql`to_char(booked_at AT TIME ZONE ${timeZone}, 'YYYY-MM')`;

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

/**
 * A stored row's amount in its wallet's currency. A UAH card's is the UAH amount; another card
 * kept it only when it paid in its own currency (a USD card paying in IDR kept the IDR).
 */
function amountInWallet(
  row: { amountMinor: bigint; currency: string; amountUahMinor: number },
  currency: string,
): number | null {
  if (currency === 'UAH') return row.amountUahMinor;
  return row.currency === currency ? toSafeNumber(row.amountMinor) : null;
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
    walletId: data.walletId ?? null,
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
    walletId: row.walletId,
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
  ): Promise<{ items: FeedTransaction[]; total: number }> {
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
    const currency = s.displayCurrency ?? 'UAH';
    const display = await this.displayAmounts(
      rows.map((r) => r.id),
      currency,
    );
    const items = rows.map((row) => {
      const transaction = toTransaction(row);
      return {
        ...transaction,
        display: {
          amountMinor: display.get(row.id) ?? transaction.amountUahMinor,
          currency,
        },
      };
    });
    return { items, total };
  }

  /** One page's amounts in another currency; UAH needs no query. */
  private async displayAmounts(
    ids: readonly string[],
    currency: DisplayCurrency,
  ): Promise<Map<string, number>> {
    if (currency === 'UAH' || ids.length === 0) return new Map();
    const { amount, join } = displayAmountOf(currency);
    const rows = await this.prisma.$queryRaw<
      { id: string; amount: bigint | null }[]
    >`
      SELECT t.id, ${amount} AS amount
      FROM transactions t ${join}
      WHERE t.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`;
    return new Map(
      rows.map((r) => {
        if (r.amount === null)
          throw new Error(
            `No ${currency} rate on or before a row's booking day`,
          );
        return [r.id, toSafeNumber(r.amount)];
      }),
    );
  }

  async bookingDays(q: TransactionQuery): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ day: string }[]>`
      SELECT DISTINCT to_char(${KYIV_DAY_OF_ROW}, 'YYYY-MM-DD') AS day
      FROM transactions t
      WHERE ${sqlWhereOf(q)}
      ORDER BY 1`;
    return rows.map((r) => r.day);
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

  async markTransfers(userId: string, ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    // One UPDATE ... WHERE id IN (...) instead of a round trip per row.
    const { count } = await this.prisma.transaction.updateMany({
      where: { userId, id: { in: [...ids] } },
      data: { isTransfer: true, category: 'transfers' },
    });
    return count;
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

  async uncategorizedDescriptions(
    userId: string,
    limit: number,
  ): Promise<string[]> {
    // SELECT description ... GROUP BY description ORDER BY count(*) DESC, description LIMIT $n
    const groups = await this.prisma.transaction.groupBy({
      by: ['description'],
      where: {
        userId,
        category: 'other',
        isTransfer: false,
        amountMinor: { lt: 0 },
      },
      orderBy: [{ _count: { description: 'desc' } }, { description: 'asc' }],
      take: limit,
    });
    return groups.map((g) => g.description);
  }

  async spendingByCategory(q: TransactionQuery): Promise<CategoryTotal[]> {
    // Raw SQL: Prisma's groupBy cannot sum an amount computed with a join to the rate table.
    // SUM over BIGINT is NUMERIC in Postgres; back to BIGINT, then a safe JS number.
    const { amount, join } = displayAmountOf(q.displayCurrency ?? 'UAH');
    const rows = await this.prisma.$queryRaw<
      { category: CategoryId; total: bigint; count: number }[]
    >`
      SELECT t.category::text AS category, SUM(${amount})::bigint AS total, COUNT(*)::int AS count
      FROM transactions t ${join}
      WHERE ${sqlWhereOf(q)} AND t.is_transfer = false AND t.amount_uah_minor < 0
      GROUP BY 1
      ORDER BY 2, 1`; // most negative = biggest spending first
    return rows.map((r) => ({
      category: r.category,
      spentMinor: -toSafeNumber(r.total),
      count: r.count,
    }));
  }

  async spendingByMonth(q: TransactionQuery): Promise<MonthSpent[]> {
    const { amount, join } = displayAmountOf(q.displayCurrency ?? 'UAH');
    const rows = await this.prisma.$queryRaw<
      { month: string; total: bigint }[]
    >`
      SELECT ${monthOfRow(q.timeZone)} AS month, SUM(${amount})::bigint AS total
      FROM transactions t ${join}
      WHERE ${sqlWhereOf(q)} AND t.is_transfer = false AND t.amount_uah_minor < 0
      GROUP BY 1
      ORDER BY 1`;
    return rows.map((r) => ({
      month: r.month as MonthKey,
      spentMinor: -toSafeNumber(r.total),
    }));
  }

  async months(userId: string, timeZone?: string): Promise<MonthKey[]> {
    const rows = await this.prisma.$queryRaw<{ month: string }[]>`
      SELECT DISTINCT ${monthOfRow(timeZone)} AS month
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
        balanceMinor: r.balanceMinor ?? null,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  async walletsOfImported(
    userId: string,
    hashes: readonly string[],
  ): Promise<Set<string | null>> {
    if (hashes.length === 0) return new Set();
    const rows = await this.prisma.transaction.findMany({
      where: { userId, importHash: { in: [...hashes] } },
      select: { walletId: true },
      distinct: ['walletId'],
    });
    return new Set(rows.map((r) => r.walletId));
  }

  async assignWallet(
    userId: string,
    rows: readonly ReimportedRow[],
    walletId: string,
  ): Promise<number> {
    if (rows.length === 0) return 0;
    const hashes = rows.map((r) => r.importHash);
    const balances = rows.map((r) =>
      r.balanceMinor === null ? null : BigInt(r.balanceMinor),
    );
    // One statement: the CTE reads the rows before the update changes them, so the count is of
    // rows that were in another wallet (or none).
    const [{ moved }] = await this.prisma.$queryRaw<{ moved: bigint }[]>`
      WITH file AS (
        SELECT * FROM unnest(${hashes}::text[], ${balances}::bigint[]) AS f(hash, balance)
      ),
      old AS (
        SELECT t.id, t.wallet_id FROM transactions t
        JOIN file ON file.hash = t.import_hash
        WHERE t.user_id = ${userId}::uuid
      ),
      updated AS (
        UPDATE transactions t
        SET wallet_id = ${walletId}::uuid,
            balance_minor = COALESCE(t.balance_minor, file.balance)
        FROM file
        WHERE t.user_id = ${userId}::uuid AND t.import_hash = file.hash
        RETURNING t.id
      )
      SELECT count(*) FILTER (WHERE old.wallet_id IS DISTINCT FROM ${walletId}::uuid) AS moved
      FROM updated JOIN old USING (id)`;
    return Number(moved);
  }

  async balancesAround(
    userId: string,
    walletIds: readonly string[],
    currency: string,
    window: { readonly from: string; readonly to: string },
  ): Promise<WalletBalances[]> {
    // Two indexed lookups per wallet ((user_id, wallet_id, booked_at)); a user has a handful.
    return Promise.all(
      walletIds.map(async (walletId) => {
        const where = { userId, walletId, balanceMinor: { not: null } };
        const select = {
          balanceMinor: true,
          amountMinor: true,
          currency: true,
          amountUahMinor: true,
        } as const;
        const [before, after] = await Promise.all([
          this.prisma.transaction.findFirst({
            where: { ...where, bookedAt: { lt: new Date(window.from) } },
            orderBy: [{ bookedAt: 'desc' }, { id: 'desc' }],
            select,
          }),
          this.prisma.transaction.findFirst({
            where: { ...where, bookedAt: { gt: new Date(window.to) } },
            orderBy: [{ bookedAt: 'asc' }, { id: 'asc' }],
            select,
          }),
        ]);
        return {
          walletId,
          before: before && {
            balanceMinor: toSafeNumber(before.balanceMinor as bigint),
          },
          after: after && {
            balanceMinor: toSafeNumber(after.balanceMinor as bigint),
            amountMinor: amountInWallet(after, currency),
          },
        };
      }),
    );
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
