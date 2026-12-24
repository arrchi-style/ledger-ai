import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  addMonths,
  apiErrorBody,
  budgetFor,
  DEFAULT_TIME_ZONE,
  type DisplayCurrency,
  type MonthSpent,
  type MonthSummary,
  monthsOf,
  singleMonth,
  type MonthKey,
  type Paginated,
  type Period,
  type SpendingSummary,
  type FeedTransaction,
  type Transaction,
} from '@ledger-ai/shared/models';
import { BudgetsRepository } from '../budgets/budgets.repository';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { CreateCashTransactionDto } from './dto/create-cash-transaction.dto';
import {
  FilterQuery,
  ListTransactionsQuery,
  PeriodQuery,
} from './dto/list-transactions.query';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { WalletsService } from '../wallets/wallets.service';
import {
  TransactionQuery,
  TransactionsRepository,
} from './transactions.repository';

/** `month`, or `from` with `to`, or nothing (all time). Anything else is a 400 with the reason. */
export function periodOf({ month, from, to }: PeriodQuery): Period | undefined {
  if (month && (from || to))
    throw new BadRequestException('Give either month or from/to, not both');
  if (month) return singleMonth(month);
  if (!from && !to) return undefined;
  if (!from || !to) throw new BadRequestException('from and to go together');
  if (from > to) throw new BadRequestException('from must not be after to');
  return { from, to };
}

/**
 * Business rules for transactions. Storage is behind TransactionsRepository
 * (Postgres in the app, an array in unit tests); the controller didn't change when it moved.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly repository: TransactionsRepository,
    private readonly rates: ExchangeRatesService,
    private readonly budgets: BudgetsRepository,
    private readonly wallets: WalletsService,
  ) {}

  /**
   * A cash entry in UAH at the NBU rate of its day, like an imported row; when that day has no
   * rate yet (today, before NBU sets it), at the latest one before it.
   */
  async createCash(
    userId: string,
    dto: CreateCashTransactionDto,
  ): Promise<Transaction> {
    const { amountMinor, currency } = dto.amount;
    const amount = { amountMinor, currency };
    const conversion = await this.rates.toUahAtLatest({
      bookedAt: dto.bookedAt,
      amount,
    });
    if (!conversion.ok)
      throw new UnprocessableEntityException(
        apiErrorBody(
          422,
          'no-exchange-rate',
          `No NBU rate for ${currency} on or before ${dto.bookedAt}`,
        ),
      );
    return this.repository.create(userId, {
      source: 'cash',
      bookedAt: dto.bookedAt,
      description: dto.description.trim(),
      amount,
      amountUahMinor: conversion.amountUahMinor,
      category: dto.category,
      isTransfer: false,
      mcc: null,
    });
  }

  async findAll(
    userId: string,
    q: ListTransactionsQuery,
  ): Promise<Paginated<FeedTransaction>> {
    const query = this.queryOf(userId, q);
    await this.ensureRates(query);
    const { items, total } = await this.repository.search({
      ...query,
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return { items, total, page: q.page, limit: q.limit };
  }

  /** Search-box suggestions: up to 8 merchant names containing the query. */
  merchants(userId: string, query: string): Promise<string[]> {
    return this.repository.suggestMerchants(userId, query, 8);
  }

  /**
   * Real spending for the filter, per category and per month: the page's summary, and the data
   * the AI chat tool `getSpendingSummary` will use. Every month of the period is listed, a month
   * with no spending as 0, so a chart of a year has twelve bars.
   */
  async summary(userId: string, q: FilterQuery): Promise<SpendingSummary> {
    const query = this.queryOf(userId, q);
    await this.ensureRates(query);
    const [byCategory, spentByMonth] = await Promise.all([
      this.repository.spendingByCategory(query),
      this.repository.spendingByMonth(query),
    ]);
    const spent = new Map(spentByMonth.map((m) => [m.month, m.spentMinor]));
    const months: MonthSpent[] = query.period
      ? monthsOf(query.period).map((month) => ({
          month,
          spentMinor: spent.get(month) ?? 0,
        }))
      : spentByMonth;
    const byMonth = await this.withBudgets(userId, months, q.displayCurrency);
    return {
      period: query.period ?? null,
      currency: q.displayCurrency,
      totalSpentMinor: byCategory.reduce((sum, r) => sum + r.spentMinor, 0),
      byCategory,
      byMonth,
    };
  }

  /** Each month with the budget in force for it, in the display currency. */
  private async withBudgets(
    userId: string,
    months: readonly MonthSpent[],
    display: DisplayCurrency,
  ): Promise<MonthSummary[]> {
    const budgets = await this.budgets.list(userId);
    return Promise.all(
      months.map(async (m) => {
        const budget = budgetFor(budgets, m.month);
        const budgetMinor = !budget
          ? null
          : budget.currency === display
            ? budget.amountMinor
            : await this.convertBudget(budget.amountMinor, display, m.month);
        return { ...m, budgetMinor };
      }),
    );
  }

  /**
   * A budget into the other display currency at the NBU rate of the month's last day, or today's
   * for the current (or a future) month: a fixed rate per month, so a past month's budget line
   * never moves. No rate (NBU never quoted that far back) → null: the month shows no budget
   * rather than a wrong one.
   */
  private async convertBudget(
    amountMinor: number,
    to: DisplayCurrency,
    month: MonthKey,
  ): Promise<number | null> {
    const lastDay =
      new Date(`${addMonths(month, 1)}-01T00:00:00Z`).getTime() - 1;
    const bookedAt = new Date(Math.min(lastDay, Date.now())).toISOString();
    // UAH per dollar, from a large amount so the rounding of minor units does not show.
    const probeUsdMinor = 1_000_000_00;
    const uah = await this.rates.toUahAtLatest({
      bookedAt,
      amount: { amountMinor: probeUsdMinor, currency: 'USD' },
    });
    if (!uah.ok) return null;
    const uahPerUsd = uah.amountUahMinor / probeUsdMinor;
    return Math.round(
      to === 'UAH' ? amountMinor * uahPerUsd : amountMinor / uahPerUsd,
    );
  }

  /** Months that have data, newest first: the choices of the period picker. */
  months(userId: string, timeZone?: string): Promise<MonthKey[]> {
    return this.repository.months(userId, timeZone ?? DEFAULT_TIME_ZONE);
  }

  async countByDescription(
    userId: string,
    description: string,
  ): Promise<{ count: number }> {
    return {
      count: await this.repository.countByDescription(userId, description),
    };
  }

  private queryOf(userId: string, q: FilterQuery): TransactionQuery {
    return {
      userId,
      period: periodOf(q),
      timeZone: q.tz ?? DEFAULT_TIME_ZONE,
      sources: q.sources,
      wallets: q.wallets,
      category: q.category,
      query: q.query,
      displayCurrency: q.displayCurrency,
    };
  }

  /**
   * The rates a query in another currency reads: every booking day of its rows, fetched from NBU
   * once and cached for good. A month that has been shown in dollars once costs one cheap query
   * after that; years never seen in dollars cost a range request per year the first time.
   */
  private async ensureRates(query: TransactionQuery): Promise<void> {
    if (query.displayCurrency === 'UAH') return;
    await this.rates.ensureDays(await this.repository.bookingDays(query));
  }

  async findOne(userId: string, id: string): Promise<Transaction> {
    const transaction = await this.repository.findById(userId, id);
    if (!transaction)
      throw new NotFoundException(`Transaction ${id} not found`);
    return transaction;
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<Transaction> {
    if (dto.walletId) {
      const { source } = await this.findOne(userId, id);
      await this.wallets.requireFor(userId, dto.walletId, source);
    }
    // Counting a returned payment again is the user's call; it then stops being "returned".
    const patch = dto.isTransfer === false ? { ...dto, returned: false } : dto;
    const updated = await this.repository.update(userId, id, patch);
    if (!updated) throw new NotFoundException(`Transaction ${id} not found`);
    return updated;
  }

  async remove(userId: string, id: string): Promise<void> {
    const transaction = await this.findOne(userId, id);
    // Bank rows come from statements: deleting one would silently break totals
    // and come back on the next import. Only manual cash entries can be deleted.
    if (transaction.source !== 'cash') {
      throw new BadRequestException(
        apiErrorBody(
          400,
          'only-cash-deletable',
          'Only cash transactions can be deleted',
        ),
      );
    }
    await this.repository.delete(userId, id);
  }
}
