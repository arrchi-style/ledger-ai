import { Component, computed, inject } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { BusyIndicator } from '../../../shared/busy-indicator/busy-indicator';
import { CategorySuggestions } from '../category-suggestions/category-suggestions';
import { FilterBar } from '../filter-bar/filter-bar';
import { SpendingSummary } from '../spending-summary/spending-summary';
import { TransactionList } from '../transaction-list/transaction-list';
import { TransactionsStore } from '../transactions.store';

@Component({
  selector: 'la-transactions-page',
  templateUrl: './transactions-page.html',
  styleUrl: './transactions-page.scss',
  imports: [
    BusyIndicator,
    CategorySuggestions,
    FilterBar,
    SpendingSummary,
    TransactionList,
  ],
  // Component-level provider: one store per page instance, destroyed with the page.
  providers: [TransactionsStore],
})
export class TransactionsPage {
  protected readonly store = inject(TransactionsStore);
  protected readonly auth = inject(AuthService);

  /** What the page is waiting for, while the old rows and sums are still on screen. */
  protected readonly busyLabel = computed(() => {
    if (this.store.saving()) return $localize`Saving…`;
    if (this.store.converting()) return $localize`Converting amounts…`;
    return this.store.refreshing() ? $localize`Updating…` : null;
  });
}
