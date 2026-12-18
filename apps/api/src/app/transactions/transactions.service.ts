import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DEMO_RATE_TO_UAH,
  type CategoryId,
  type MonthKey,
  type Paginated,
  type Transaction,
} from '@ledger-ai/shared/models';
import { CreateCashTransactionDto } from './dto/create-cash-transaction.dto';
import { ListTransactionsQuery } from './dto/list-transactions.query';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionsRepository } from './transactions.repository';

export interface SpendingSummary {
  month: MonthKey | null;
  /** Money out, excluding transfers between own accounts. Positive kopecks. */
  totalSpentUahMinor: number;
  byCategory: { category: CategoryId; spentUahMinor: number; count: number }[];
}

/**
 * Business rules for transactions. Storage is behind TransactionsRepository
 * (Postgres in the app, an array in unit tests); the controller didn't change when it moved.
 */
@Injectable()
export class TransactionsService {
  constructor(private readonly repository: TransactionsRepository) {}

  createCash(
    userId: string,
    dto: CreateCashTransactionDto,
  ): Promise<Transaction> {
    const { amountMinor, currency } = dto.amount;
    return this.repository.create(userId, {
      source: 'cash',
      bookedAt: dto.bookedAt,
      description: dto.description.trim(),
      amount: { amountMinor, currency },
      // TODO: NBU rate for the booking date instead of fixed demo rates
      amountUahMinor: Math.round(amountMinor * DEMO_RATE_TO_UAH[currency]),
      category: dto.category,
      isTransfer: false,
      mcc: null,
    });
  }

  async findAll(
    userId: string,
    q: ListTransactionsQuery,
  ): Promise<Paginated<Transaction>> {
    const { items, total } = await this.repository.search({
      userId,
      month: q.month,
      sources: q.sources,
      category: q.category,
      query: q.query,
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return { items, total, page: q.page, limit: q.limit };
  }

  /** Search-box suggestions: up to 8 merchant names containing the query. */
  merchants(userId: string, query: string): Promise<string[]> {
    return this.repository.suggestMerchants(userId, query, 8);
  }

  /** Spending per category: the data the AI chat tool `getSpendingSummary` will use. */
  async summary(userId: string, month?: MonthKey): Promise<SpendingSummary> {
    const byCategory = await this.repository.spendingByCategory(userId, month);
    return {
      month: month ?? null,
      totalSpentUahMinor: byCategory.reduce(
        (sum, r) => sum + r.spentUahMinor,
        0,
      ),
      byCategory,
    };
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
    const updated = await this.repository.update(userId, id, dto);
    if (!updated) throw new NotFoundException(`Transaction ${id} not found`);
    return updated;
  }

  async remove(userId: string, id: string): Promise<void> {
    const transaction = await this.findOne(userId, id);
    // Bank rows come from statements: deleting one would silently break totals
    // and come back on the next import. Only manual cash entries can be deleted.
    if (transaction.source !== 'cash') {
      throw new BadRequestException('Only cash transactions can be deleted');
    }
    await this.repository.delete(userId, id);
  }
}
