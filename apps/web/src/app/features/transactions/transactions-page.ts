import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { FilterBar } from './filter-bar';
import { SpendingSummary } from './spending-summary';
import { TransactionList } from './transaction-list';
import { TransactionsStore } from './transactions.store';

@Component({
  selector: 'la-transactions-page',
  imports: [FilterBar, SpendingSummary, TransactionList],
  // Component-level provider: one store per page instance, destroyed with the page.
  providers: [TransactionsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Transactions</h1>

    @switch (store.status()) {
      @case ('error') {
        <div class="card error" role="alert">
          {{ store.error() }}
          <button type="button" (click)="store.load()">Try again</button>
        </div>
      }
      @case ('loaded') {
        <la-filter-bar
          class="card"
          [filter]="store.filter()"
          [months]="store.months()"
          [suggestions]="store.suggestions()"
          (filterChange)="store.updateFilter($event)"
          (resetFilters)="store.resetFilter()"
        />

        <div class="layout">
          <!-- the breakdown is secondary on a phone: load its code when the browser is idle -->
          @defer (on idle) {
            <la-spending-summary
              class="card"
              [totalUahMinor]="store.totalSpentUahMinor()"
              [byCategory]="store.byCategory()"
            />
          } @placeholder {
            <div class="card skeleton"></div>
          }
          <div class="list">
            <p
              class="status"
              [class.error-text]="store.editMessage()?.error"
              role="status"
            >
              {{ store.editMessage()?.text }}
            </p>
            <la-transaction-list
              [days]="store.days()"
              [editable]="!auth.isDemo()"
              [descriptionCounts]="store.descriptionCounts()"
              (edited)="store.edit($event)"
            />
          </div>
        </div>
      }
      @default {
        <div
          class="card skeleton"
          aria-busy="true"
          aria-label="Loading transactions"
        ></div>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h1 {
      margin: 0;
      font-size: 1.5rem;
    }
    /* no display here: child components set their own (grid) on :host */
    .card {
      padding: 1rem;
      border: 1px solid var(--line);
      border-radius: 0.75rem;
      background: var(--surface);
    }
    .layout {
      display: grid;
      gap: 1rem;
      align-items: start;
    }
    @media (min-width: 900px) {
      .layout {
        grid-template-columns: 20rem 1fr;
      }
      la-spending-summary,
      .layout > .skeleton {
        position: sticky;
        top: 1rem;
      }
    }
    .skeleton {
      min-height: 8rem;
      background: linear-gradient(
        90deg,
        var(--surface),
        var(--line),
        var(--surface)
      );
      background-size: 200% 100%;
      animation: shimmer 1.2s infinite;
    }
    @keyframes shimmer {
      to {
        background-position: -200% 0;
      }
    }
    .list {
      display: grid;
      gap: 0.5rem;
    }
    .status {
      margin: 0;
      min-height: 1.2em;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .error-text {
      color: var(--negative);
    }
    .error {
      display: flex;
      gap: 1rem;
      align-items: center;
      justify-content: space-between;
      border-color: var(--negative);
    }
  `,
})
export class TransactionsPage {
  protected readonly store = inject(TransactionsStore);
  protected readonly auth = inject(AuthService);
}
