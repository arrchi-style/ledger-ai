import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  SaveRuleRequest,
  SaveRuleResult,
  TransactionRule,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** Description rules: "rows with this exact description are own transfers / this category". */
@Injectable({ providedIn: 'root' })
export class RulesApi {
  private readonly http = inject(HttpClient);

  list(): Observable<TransactionRule[]> {
    return this.http.get<TransactionRule[]>('/api/rules');
  }

  /** Creates or merges the rule and applies it to every matching transaction on the server. */
  save(request: SaveRuleRequest): Observable<SaveRuleResult> {
    return this.http.post<SaveRuleResult>('/api/rules', request);
  }

  /** Transactions the rule already changed keep their values. */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/rules/${id}`);
  }
}
