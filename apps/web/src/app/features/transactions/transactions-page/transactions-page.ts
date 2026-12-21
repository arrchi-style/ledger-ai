import { Component, inject } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { FilterBar } from '../filter-bar/filter-bar';
import { SpendingSummary } from '../spending-summary/spending-summary';
import { TransactionList } from '../transaction-list/transaction-list';
import { TransactionsStore } from '../transactions.store';

@Component({
  selector: 'la-transactions-page',
  templateUrl: './transactions-page.html',
  styleUrl: './transactions-page.scss',
  imports: [FilterBar, SpendingSummary, TransactionList],
  // Component-level provider: one store per page instance, destroyed with the page.
  providers: [TransactionsStore],
})
export class TransactionsPage {
  protected readonly store = inject(TransactionsStore);
  protected readonly auth = inject(AuthService);
}
