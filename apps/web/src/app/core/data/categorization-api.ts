import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type {
  CategorizationStatus,
  CategorySuggestionList,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/**
 * AI category suggestions. The server keeps the AI's answers, so listing them is free and only
 * asking costs a request. Confirming one saves a rule (RulesApi).
 */
@Service()
export class CategorizationApi {
  private readonly http = inject(HttpClient);

  status(): Observable<CategorizationStatus> {
    return this.http.get<CategorizationStatus>('/api/categorization/status');
  }

  /** The stored suggestions; no AI call. */
  list(): Observable<CategorySuggestionList> {
    return this.http.get<CategorySuggestionList>(
      '/api/categorization/suggestions',
    );
  }

  /**
   * Asks the AI about up to 50 of the user's names in "other" it has not seen, then returns
   * the whole list. Fails with 429 (a daily limit) or 503 (the provider cannot answer now).
   * Never retried automatically: a retry would spend quota.
   */
  suggest(): Observable<CategorySuggestionList> {
    return this.http.post<CategorySuggestionList>(
      '/api/categorization/suggestions',
      {},
    );
  }

  /** Not shown again; no rule is saved. */
  dismiss(description: string): Observable<void> {
    return this.http.post<void>('/api/categorization/suggestions/dismiss', {
      description,
    });
  }
}
