import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type {
  CategorizationStatus,
  CategorySuggestion,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** AI category suggestions. Suggesting saves nothing; confirming one saves a rule (RulesApi). */
@Service()
export class CategorizationApi {
  private readonly http = inject(HttpClient);

  status(): Observable<CategorizationStatus> {
    return this.http.get<CategorizationStatus>('/api/categorization/status');
  }

  /**
   * The server picks the user's most frequent descriptions still in "other" and asks the model.
   * Fails with 429 (a daily limit) or 503 (the provider cannot answer right now).
   */
  suggest(): Observable<CategorySuggestion[]> {
    return this.http.post<CategorySuggestion[]>(
      '/api/categorization/suggestions',
      {},
    );
  }
}
