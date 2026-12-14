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
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  map,
  of,
  pipe,
  switchMap,
  tap,
} from 'rxjs';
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
  /** Merchant names for the search box, loaded as the user types. */
  readonly suggestions: readonly string[];
}

const initialState: TransactionsState = {
  transactions: [],
  status: 'idle',
  error: null,
  filter: { month: null, sources: [], category: 'all', query: '' },
  suggestions: [],
};

export const SUGGEST_DEBOUNCE_MS = 300;
const MIN_SUGGEST_LENGTH = 2;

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
    /**
     * Typeahead. Order matters:
     * - debounce and distinct BEFORE switchMap: they act on keystrokes, not on requests;
     * - switchMap: a new term cancels the request for the old one, so a slow stale
     *   response can never overwrite fresh suggestions;
     * - catchError INSIDE switchMap: only that request fails, the stream stays alive.
     *   On the outer pipe it would complete the stream and suggestions would stop for good.
     * Retries of GETs live in apiErrorInterceptor, so they are not repeated here.
     */
    searchSuggestions: rxMethod<string>(
      pipe(
        map((query) => query.trim()),
        debounceTime(SUGGEST_DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap((term) =>
          term.length < MIN_SUGGEST_LENGTH
            ? of([])
            : repository.suggestMerchants(term).pipe(catchError(() => of([]))),
        ),
        tap((suggestions) => patchState(store, { suggestions })),
      ),
    ),
  })),
  withHooks({
    onInit(store) {
      store.load();
      // rxMethod accepts a signal: it re-runs on every change of the query and
      // unsubscribes when the store (i.e. the page) is destroyed.
      store.searchSuggestions(store.filter.query);
    },
  }),
);
