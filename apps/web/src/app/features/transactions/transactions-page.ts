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
    <h1 i18n>Transactions</h1>

    @switch (store.status()) {
      @case ('error') {
        <div class="card error" role="alert">
          {{ store.error() }}
          <button type="button" (click)="store.load()" i18n>Try again</button>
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
              [byMonth]="store.byMonth()"
              [activeCategory]="store.filter().category"
              (categoryToggle)="store.updateFilter({ category: $event })"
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
              [class.refreshing]="store.refreshing()"
              [attr.aria-busy]="store.refreshing()"
              [days]="store.days()"
              [editable]="!auth.isDemo()"
              [sameCount]="store.sameCount()"
              (editing)="store.loadSameCount($event)"
              (edited)="store.edit($event)"
            />
            @if (store.hasMore()) {
              <button
                type="button"
                class="more"
                [disabled]="store.loadingMore()"
                (click)="store.loadMore()"
              >
                @if (store.loadingMore()) {
                  <ng-container i18n>Loading…</ng-container>
                } @else {
                  <ng-container i18n
                    >Show more ({{ store.transactions().length }} of
                    {{ store.total() }})</ng-container
                  >
                }
              </button>
            }
          </div>
        </div>
      }
      @default {
        <div
          class="card skeleton"
          aria-busy="true"
          aria-label="Loading transactions"
          i18n-aria-label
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
    .refreshing {
      opacity: 0.6;
      transition: opacity 0.15s;
    }
    .more {
      font: inherit;
      justify-self: center;
      cursor: pointer;
      padding: 0.5rem 1.2rem;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--surface);
      color: var(--ink);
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
