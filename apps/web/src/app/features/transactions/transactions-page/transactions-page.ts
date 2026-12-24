import { Component, computed, inject } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { BusyIndicator } from '../../../shared/busy-indicator/busy-indicator';
import { AiSuggestButton } from '../category-suggestions/ai-suggest-button';
import { CategorySuggestions } from '../category-suggestions/category-suggestions';
import { CategorySuggestionsStore } from '../category-suggestions/category-suggestions.store';
import { FilterBar } from '../filter-bar/filter-bar';
import { SpendingSummary } from '../spending-summary/spending-summary';
import { TransactionList } from '../transaction-list/transaction-list';
import { TransactionsStore } from '../transactions.store';

@Component({
  selector: 'la-transactions-page',
  templateUrl: './transactions-page.html',
  styleUrl: './transactions-page.scss',
  imports: [
    AiSuggestButton,
    BusyIndicator,
    CategorySuggestions,
    FilterBar,
    SpendingSummary,
    TransactionList,
  ],
  // Component-level providers: one store per page instance, destroyed with the page.
  providers: [TransactionsStore, CategorySuggestionsStore],
})
export class TransactionsPage {
  protected readonly store = inject(TransactionsStore);
  protected readonly auth = inject(AuthService);
  protected readonly suggestions = inject(CategorySuggestionsStore);

  constructor() {
    // The demo is read-only: it could not save a rule, and must not spend the shared AI quota.
    if (!this.auth.isDemo()) this.suggestions.init();
  }

  /** What the page is waiting for, while the old rows and sums are still on screen. */
  protected readonly busyLabel = computed(() => {
    if (this.store.saving()) return $localize`Saving…`;
    if (this.store.converting()) return $localize`Converting amounts…`;
    return this.store.refreshing() ? $localize`Updating…` : null;
  });
}
