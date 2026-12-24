import type { MonthKey, MonthlyBudget } from '@ledger-ai/shared/models';

/** Storage of monthly budgets: Postgres in the app, in memory in unit tests. */
export abstract class BudgetsRepository {
  /** The user's budgets, oldest start first. */
  abstract list(userId: string): Promise<MonthlyBudget[]>;
  /** Upsert by starting month: saving the same month again replaces its amount. */
  abstract save(userId: string, budget: MonthlyBudget): Promise<MonthlyBudget>;
  /** False when the user has no budget starting that month. */
  abstract delete(userId: string, fromMonth: MonthKey): Promise<boolean>;
}
