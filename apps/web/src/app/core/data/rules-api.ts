import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type {
  SaveRuleRequest,
  SaveRuleResult,
  SaveRulesRequest,
  SaveRulesResult,
  TransactionRule,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** Description rules: "rows with this exact description are own transfers / this category". */
@Service()
export class RulesApi {
  private readonly http = inject(HttpClient);

  list(): Observable<TransactionRule[]> {
    return this.http.get<TransactionRule[]>('/api/rules');
  }

  /** Creates or merges the rule and applies it to every matching transaction on the server. */
  save(request: SaveRuleRequest): Observable<SaveRuleResult> {
    return this.http.post<SaveRuleResult>('/api/rules', request);
  }

  /** Several rules in one request; each is applied like `save`. */
  saveMany(request: SaveRulesRequest): Observable<SaveRulesResult> {
    return this.http.post<SaveRulesResult>('/api/rules/batch', request);
  }

  /** Transactions the rule already changed keep their values. */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/rules/${id}`);
  }
}
