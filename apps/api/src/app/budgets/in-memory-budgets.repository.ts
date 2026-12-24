import type { MonthKey, MonthlyBudget } from '@ledger-ai/shared/models';
import { BudgetsRepository } from './budgets.repository';

export class InMemoryBudgetsRepository extends BudgetsRepository {
  /** Key: `${userId}:${fromMonth}`, the same as the table's primary key. */
  private readonly rows = new Map<string, MonthlyBudget & { userId: string }>();

  async list(userId: string): Promise<MonthlyBudget[]> {
    return [...this.rows.values()]
      .filter((r) => r.userId === userId)
      .map(({ fromMonth, amountMinor, currency }) => ({
        fromMonth,
        amountMinor,
        currency,
      }))
      .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));
  }

  async save(userId: string, budget: MonthlyBudget): Promise<MonthlyBudget> {
    this.rows.set(`${userId}:${budget.fromMonth}`, { ...budget, userId });
    return { ...budget };
  }

  async delete(userId: string, fromMonth: MonthKey): Promise<boolean> {
    return this.rows.delete(`${userId}:${fromMonth}`);
  }
}
