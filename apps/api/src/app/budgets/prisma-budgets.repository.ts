import { Injectable } from '@nestjs/common';
import type {
  DisplayCurrency,
  MonthKey,
  MonthlyBudget,
} from '@ledger-ai/shared/models';
import { PrismaService } from '../prisma/prisma.service';
import { BudgetsRepository } from './budgets.repository';

const toBudget = (row: {
  fromMonth: string;
  amountMinor: bigint;
  currency: string;
}): MonthlyBudget => ({
  fromMonth: row.fromMonth as MonthKey,
  // BIGINT in the table; the API caps budgets far below Number.MAX_SAFE_INTEGER.
  amountMinor: Number(row.amountMinor),
  currency: row.currency as DisplayCurrency,
});

@Injectable()
export class PrismaBudgetsRepository extends BudgetsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(userId: string): Promise<MonthlyBudget[]> {
    const rows = await this.prisma.budget.findMany({
      where: { userId },
      orderBy: { fromMonth: 'asc' },
    });
    return rows.map(toBudget);
  }

  async save(userId: string, budget: MonthlyBudget): Promise<MonthlyBudget> {
    const data = {
      amountMinor: BigInt(budget.amountMinor),
      currency: budget.currency,
    };
    const row = await this.prisma.budget.upsert({
      where: { userId_fromMonth: { userId, fromMonth: budget.fromMonth } },
      create: { userId, fromMonth: budget.fromMonth, ...data },
      update: data,
    });
    return toBudget(row);
  }

  async delete(userId: string, fromMonth: MonthKey): Promise<boolean> {
    const { count } = await this.prisma.budget.deleteMany({
      where: { userId, fromMonth },
    });
    return count > 0;
  }
}
