import { computed, inject } from '@angular/core';
import { Transaction, TransactionFilter } from '@ledger-ai/shared/models';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { catchError, EMPTY, pipe, switchMap, tap } from 'rxjs';
import { TransactionsRepository } from '../../core/data/transactions.repository';
import {
  availableMonths,
  filterTransactions,
  groupByDay,
  spendingByCategory,
  totalSpent,
} from './transactions.utils';

type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

interface TransactionsState {
  readonly transactions: readonly Transaction[];
  readonly status: LoadStatus;
  readonly error: string | null;
  readonly filter: TransactionFilter;
}

const initialState: TransactionsState = {
  transactions: [],
  status: 'idle',
  error: null,
  filter: { month: null, sources: [], category: 'all', query: '' },
};

/**
 * State of the transactions page. Not providedIn: 'root' — the page provides it,
 * so the state lives and dies with the page component.
 */
export const TransactionsStore = signalStore(
  withState(initialState),
  withComputed(({ transactions, filter, status }) => {
    const filtered = computed(() => filterTransactions(transactions(), filter()));
    return {
      months: computed(() => availableMonths(transactions())),
      filtered,
      days: computed(() => groupByDay(filtered())),
      totalSpentUahMinor: computed(() => totalSpent(filtered())),
      byCategory: computed(() => spendingByCategory(filtered())),
      isLoading: computed(() => status() === 'loading'),
    };
  }),
  withMethods((store, repository = inject(TransactionsRepository)) => ({
    updateFilter(patch: Partial<TransactionFilter>): void {
      patchState(store, (state) => ({ filter: { ...state.filter, ...patch } }));
    },
    resetFilter(): void {
      patchState(store, (state) => ({
        filter: { ...initialState.filter, month: state.filter.month },
      }));
    },
    load: rxMethod<void>(
      pipe(
        tap(() => patchState(store, { status: 'loading', error: null })),
        // switchMap: a new load cancels the previous request instead of racing it.
        switchMap(() =>
          repository.list().pipe(
            tap((transactions) =>
              patchState(store, (state) => ({
                transactions,
                status: 'loaded' as const,
                // Default to the newest month that has data.
                filter: { ...state.filter, month: state.filter.month ?? availableMonths(transactions)[0] ?? null },
              })),
            ),
            catchError(() => {
              patchState(store, { status: 'error', error: 'Could not load transactions.' });
              return EMPTY;
            }),
          ),
        ),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      store.load();
    },
  }),
);
