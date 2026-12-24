import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type { MonthKey, MonthlyBudget } from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** Monthly budgets, "from this month on": the summary shows each month's in its byMonth. */
@Service()
export class BudgetsApi {
  private readonly http = inject(HttpClient);

  /** Oldest start first. */
  list(): Observable<MonthlyBudget[]> {
    return this.http.get<MonthlyBudget[]>('/api/budgets');
  }

  /** Upsert by starting month. */
  save({
    fromMonth,
    amountMinor,
    currency,
  }: MonthlyBudget): Observable<MonthlyBudget> {
    return this.http.put<MonthlyBudget>(`/api/budgets/${fromMonth}`, {
      amountMinor,
      currency,
    });
  }

  /** The budget before it (if any) holds again from that month. */
  remove(fromMonth: MonthKey): Observable<void> {
    return this.http.delete<void>(`/api/budgets/${fromMonth}`);
  }
}
