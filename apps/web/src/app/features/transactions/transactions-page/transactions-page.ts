import { Component, computed, inject } from '@angular/core';
import { dayKeyIn } from '@ledger-ai/shared/models';
import { AuthService } from '../../../core/auth/auth.service';
import { TimeZoneService } from '../../../core/time-zone/time-zone.service';
import { WalletsService } from '../../../core/data/wallets.service';
import { CashForm } from '../cash-form/cash-form';
import { BusyIndicator } from '../../../shared/busy-indicator/busy-indicator';
import { AiSuggestButton } from '../category-suggestions/ai-suggest-button';
import { CategorySuggestions } from '../category-suggestions/category-suggestions';
import { CategorySuggestionsStore } from '../category-suggestions/category-suggestions.store';
import { FilterBar } from '../filter-bar/filter-bar';
import { BudgetCard } from '../budget-card/budget-card';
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
    CashForm,
    CategorySuggestions,
    FilterBar,
    BudgetCard,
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
  protected readonly timeZone = inject(TimeZoneService);
  protected readonly wallets = inject(WalletsService);

  constructor() {
    this.wallets.load();
    // The demo is read-only: it could not save a rule, and must not spend the shared AI quota.
    if (!this.auth.isDemo()) this.suggestions.init();
  }

  /** Today in the user's zone, when the form opens: its default day. */
  protected today(): string {
    return dayKeyIn(new Date(), this.timeZone.current());
  }

  /** What the page is waiting for, while the old rows and sums are still on screen. */
  protected readonly busyLabel = computed(() => {
    if (this.store.saving()) return $localize`Saving…`;
    if (this.store.converting()) return $localize`Converting amounts…`;
    return this.store.refreshing() ? $localize`Updating…` : null;
  });
}
