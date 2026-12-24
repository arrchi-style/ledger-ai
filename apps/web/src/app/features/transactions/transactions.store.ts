import { computed, inject } from '@angular/core';
import {
  applyRules,
  budgetFor,
  FeedTransaction,
  monthKeyIn,
  MonthKey,
  MonthlyBudget,
  NewCashTransaction,
  singleMonth,
  SpendingSummary,
  TransactionFilter,
  type TransactionRule,
} from '@ledger-ai/shared/models';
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
  concatMap,
  debounce,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  exhaustMap,
  forkJoin,
  map,
  type Observable,
  of,
  pipe,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import { BudgetsApi } from '../../core/data/budgets-api';
import { RulesApi } from '../../core/data/rules-api';
import {
  rememberDisplayCurrency,
  savedDisplayCurrency,
} from './display-currency-storage';
import {
  TransactionsRepository,
  type TransactionChange,
} from '../../core/data/transactions.repository';
import { groupByDay, withShares } from './transaction-groups';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { ApiError } from '../../core/http/api-error.interceptor';
import { intlLocale } from '../../shared/intl-locale';

type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** A change from the row editor. */
export interface TransactionEdit {
  readonly transaction: FeedTransaction;
  /** `walletId` goes to this row only, even with `applyToAll`: a rule has no wallet. */
  readonly change: TransactionChange;
  /** Save as a rule: every row with this description, now and in future imports. */
  readonly applyToAll: boolean;
}

interface TransactionsState {
  /** The pages loaded so far for the current filter, newest first. */
  readonly transactions: readonly FeedTransaction[];
  /** How many rows match the filter in all. */
  readonly total: number;
  /** The last page loaded (pages count from 1). */
  readonly page: number;
  readonly summary: SpendingSummary | null;
  /** Months that have data, newest first. */
  readonly months: readonly MonthKey[];
  readonly status: LoadStatus;
  readonly error: string | null;
  /** A new filter's first page is on its way; the old rows stay on screen meanwhile. */
  readonly refreshing: boolean;
  readonly loadingMore: boolean;
  /** An edit is on its way; a rule may change many rows. */
  readonly saving: boolean;
  readonly filter: TransactionFilter;
  /** Merchant names for the search box, loaded as the user types. */
  readonly suggestions: readonly string[];
  /** Rows sharing the description of the row being edited: "apply to all N". */
  readonly sameCount: number | null;
  /** Outcome of the last edit, announced to screen readers. */
  readonly editMessage: {
    readonly text: string;
    readonly error: boolean;
  } | null;
  /** The "add cash" form is open. */
  readonly cashFormOpen: boolean;
  /** Why the last cash entry was not saved; the form stays open with it. */
  readonly cashError: string | null;
  /** Every budget of the account, oldest start first. */
  readonly budgets: readonly MonthlyBudget[];
  /** A budget save or removal is on its way. */
  readonly budgetSaving: boolean;
  /** Why the last budget change failed. */
  readonly budgetError: string | null;
}

const initialState: TransactionsState = {
  transactions: [],
  total: 0,
  page: 0,
  summary: null,
  months: [],
  status: 'idle',
  error: null,
  refreshing: false,
  loadingMore: false,
  saving: false,
  filter: {
    period: null,
    sources: [],
    wallets: [],
    category: 'all',
    query: '',
    displayCurrency: 'UAH',
  },
  suggestions: [],
  sameCount: null,
  editMessage: null,
  cashFormOpen: false,
  cashError: null,
  budgets: [],
  budgetSaving: false,
  budgetError: null,
};

export const SUGGEST_DEBOUNCE_MS = 300;
/** Typing in the search box reloads the feed after a pause, not on every key. */
export const SEARCH_DEBOUNCE_MS = 300;
const MIN_SUGGEST_LENGTH = 2;

/**
 * State of the transactions page. Not providedIn: 'root' — the page provides it,
 * so the state lives and dies with the page component.
 *
 * The server filters, pages and sums: the store holds one filter's pages and its summary,
 * and asks again whenever the filter changes.
 */
export const TransactionsStore = signalStore(
  withState(initialState),
  withComputed(
    (
      { transactions, total, summary, status, ...state },
      timeZone = inject(TimeZoneService),
    ) => ({
      days: computed(() => groupByDay(transactions(), timeZone.current())),
      hasMore: computed(() => transactions().length < total()),
      totalSpentMinor: computed(() => summary()?.totalSpentMinor ?? 0),
      /** The summary's own currency: its numbers and their symbol always come together. */
      summaryCurrency: computed(() => summary()?.currency ?? 'UAH'),
      /** Refreshing in another currency: slow the first time, while the server fetches the rates. */
      converting: computed(
        () =>
          state.refreshing() &&
          summary() !== null &&
          summary()?.currency !== state.filter().displayCurrency,
      ),
      byCategory: computed(() => withShares(summary()?.byCategory ?? [])),
      byMonth: computed(() => summary()?.byMonth ?? []),
      /** The month shown when the period is one month: the one the budget card is about. */
      budgetMonth: computed((): MonthKey | null => {
        const period = state.filter().period;
        return period && period.from === period.to ? period.from : null;
      }),
      /**
       * A budget is for all spending: with a category, a source or a search in force, the sums
       * are only part of it, so the card says so instead of comparing them.
       */
      filterNarrowed: computed(() => {
        const f = state.filter();
        return (
          f.category !== 'all' ||
          f.sources.length > 0 ||
          f.wallets.length > 0 ||
          f.query !== ''
        );
      }),
      isLoading: computed(() => status() === 'loading'),
    }),
  ),
  withComputed(({ budgets, budgetMonth }) => ({
    /** The budget in force for the month shown, as the user set it (its own currency). */
    monthBudget: computed(() => {
      const month = budgetMonth();
      return month ? budgetFor(budgets(), month) : null;
    }),
  })),
  withMethods(
    (
      store,
      repository = inject(TransactionsRepository),
      rules = inject(RulesApi),
      budgetsApi = inject(BudgetsApi),
      timeZone = inject(TimeZoneService),
      locale = intlLocale(),
    ) => {
      /**
       * The first page and the summary of a filter, together. switchMap: a newer filter cancels
       * the older one's requests, so a slow answer can never replace a fresh one. Text changes
       * wait for a pause in typing; a click on a period or a chip goes at once.
       */
      let lastQuery = store.filter().query;
      const fetch = rxMethod<TransactionFilter>(
        pipe(
          debounce((filter) => {
            const typing = filter.query !== lastQuery;
            lastQuery = filter.query;
            return typing ? timer(SEARCH_DEBOUNCE_MS) : of(0);
          }),
          tap(() => patchState(store, { refreshing: true })),
          switchMap((filter) =>
            forkJoin({
              page: repository.list(filter, 1),
              summary: repository.summary(filter),
            }).pipe(
              tap(({ page, summary }) =>
                patchState(store, {
                  transactions: page.items,
                  total: page.total,
                  page: 1,
                  summary,
                  status: 'loaded',
                  refreshing: false,
                }),
              ),
              catchError(() => {
                patchState(store, {
                  status: 'error',
                  refreshing: false,
                  error: $localize`Could not load transactions.`,
                });
                return EMPTY;
              }),
            ),
          ),
        ),
      );

      const refreshSummary = rxMethod<void>(
        pipe(
          switchMap(() =>
            repository.summary(store.filter()).pipe(
              tap((summary) => patchState(store, { summary })),
              catchError(() => EMPTY),
            ),
          ),
        ),
      );

      /**
       * After a row was added or deleted: the months (a first entry in a month adds it to the
       * picker) and the current filter's page and sums, with the old rows on screen meanwhile.
       */
      const reloadAfterChange = () =>
        repository.months().pipe(
          catchError(() => of(store.months())),
          tap((months) => {
            // The very first entry of an account: its month becomes the period, as on load.
            patchState(store, (state) => ({
              months,
              filter: {
                ...state.filter,
                period:
                  state.filter.period ??
                  (months[0] ? singleMonth(months[0]) : null),
              },
            }));
            fetch(store.filter());
          }),
        );

      /** Why a save failed: the API's reason in the app's language, or a general one. */
      const reasonOf = (error: unknown, otherwise: string) =>
        error instanceof ApiError && error.code ? error.message : otherwise;

      const monthFormat = new Intl.DateTimeFormat(locale, {
        month: 'long',
        year: 'numeric',
      });

      /** After a budget change: the list (its source of truth is the server) and the sums. */
      const afterBudgetChange = () =>
        budgetsApi.list().pipe(
          tap((budgets) => {
            patchState(store, { budgets, budgetSaving: false });
            refreshSummary();
          }),
        );
      const budgetFailed = (error: unknown) => {
        patchState(store, {
          budgetSaving: false,
          budgetError: reasonOf(error, $localize`Could not save the budget.`),
        });
        return EMPTY;
      };

      return {
        /** Budgets are an extra: the page works without them if they fail to load. */
        loadBudgets: rxMethod<void>(
          pipe(
            switchMap(() =>
              budgetsApi.list().pipe(
                tap((budgets) => patchState(store, { budgets })),
                catchError(() => EMPTY),
              ),
            ),
          ),
        ),
        /** exhaustMap: a double click saves once. */
        saveBudget: rxMethod<MonthlyBudget>(
          pipe(
            exhaustMap((budget) => {
              patchState(store, { budgetSaving: true, budgetError: null });
              return budgetsApi.save(budget).pipe(
                concatMap(() => afterBudgetChange()),
                catchError(budgetFailed),
              );
            }),
          ),
        ),
        removeBudget: rxMethod<MonthKey>(
          pipe(
            exhaustMap((fromMonth) => {
              patchState(store, { budgetSaving: true, budgetError: null });
              return budgetsApi.remove(fromMonth).pipe(
                concatMap(() => afterBudgetChange()),
                catchError(budgetFailed),
              );
            }),
          ),
        ),
        openCashForm(): void {
          patchState(store, { cashFormOpen: true, cashError: null });
        },
        closeCashForm(): void {
          patchState(store, { cashFormOpen: false, cashError: null });
        },
        /** exhaustMap: a double click on "Add" adds the entry once. */
        addCash: rxMethod<NewCashTransaction>(
          pipe(
            exhaustMap((entry) => {
              patchState(store, { saving: true, cashError: null });
              return repository.createCash(entry).pipe(
                tap((saved) => {
                  const month = monthKeyIn(saved.bookedAt, timeZone.current());
                  const period = store.filter().period;
                  const shown =
                    !period || (month >= period.from && month <= period.to);
                  const monthName = monthFormat.format(
                    new Date(`${month}-15T12:00:00Z`),
                  );
                  patchState(store, {
                    saving: false,
                    cashFormOpen: false,
                    editMessage: {
                      text: shown
                        ? $localize`Cash entry added.`
                        : $localize`Cash entry added to ${monthName}:month:, outside the period shown.`,
                      error: false,
                    },
                  });
                }),
                concatMap(() => reloadAfterChange()),
                catchError((error: unknown) => {
                  patchState(store, {
                    saving: false,
                    cashError: reasonOf(
                      error,
                      $localize`Could not add the entry.`,
                    ),
                  });
                  return EMPTY;
                }),
              );
            }),
          ),
        ),
        /** Deletes a cash row; concatMap: two quick deletes go one after the other. */
        removeCash: rxMethod<FeedTransaction>(
          pipe(
            concatMap((transaction) => {
              patchState(store, { saving: true });
              return repository.remove(transaction.id).pipe(
                tap(() =>
                  patchState(store, (state) => ({
                    saving: false,
                    transactions: state.transactions.filter(
                      (t) => t.id !== transaction.id,
                    ),
                    total: state.total - 1,
                    editMessage: {
                      text: $localize`Entry deleted.`,
                      error: false,
                    },
                  })),
                ),
                concatMap(() => reloadAfterChange()),
                catchError((error: unknown) => {
                  patchState(store, {
                    saving: false,
                    editMessage: {
                      text: reasonOf(
                        error,
                        $localize`Could not delete the entry.`,
                      ),
                      error: true,
                    },
                  });
                  return EMPTY;
                }),
              );
            }),
          ),
        ),
        updateFilter(patch: Partial<TransactionFilter>): void {
          if (patch.displayCurrency)
            rememberDisplayCurrency(patch.displayCurrency);
          patchState(store, (state) => ({
            filter: { ...state.filter, ...patch },
          }));
          fetch(store.filter());
        },
        resetFilter(): void {
          patchState(store, (state) => ({
            // Reset clears what narrows the rows; the period and the currency stay.
            filter: {
              ...initialState.filter,
              period: state.filter.period,
              displayCurrency: state.filter.displayCurrency,
            },
          }));
          fetch(store.filter());
        },
        /** The months with data first; the newest one is the default period. */
        load: rxMethod<void>(
          pipe(
            tap(() => patchState(store, { status: 'loading', error: null })),
            switchMap(() =>
              repository.months().pipe(
                tap((months) => {
                  patchState(store, (state) => ({
                    months,
                    filter: {
                      ...state.filter,
                      period:
                        state.filter.period ??
                        (months[0] ? singleMonth(months[0]) : null),
                    },
                  }));
                  fetch(store.filter());
                }),
                catchError(() => {
                  patchState(store, {
                    status: 'error',
                    error: $localize`Could not load transactions.`,
                  });
                  return EMPTY;
                }),
              ),
            ),
          ),
        ),
        /** The next page, appended. exhaustMap: a double click loads it once. */
        loadMore: rxMethod<void>(
          pipe(
            exhaustMap(() => {
              if (!store.hasMore()) return EMPTY;
              patchState(store, { loadingMore: true });
              const filter = store.filter();
              return repository.list(filter, store.page() + 1).pipe(
                tap((page) =>
                  patchState(store, (state) =>
                    // The filter changed meanwhile: these rows belong to the old one.
                    state.filter !== filter
                      ? { loadingMore: false }
                      : {
                          transactions: [...state.transactions, ...page.items],
                          total: page.total,
                          page: page.page,
                          loadingMore: false,
                        },
                  ),
                ),
                catchError(() => {
                  patchState(store, { loadingMore: false });
                  return EMPTY;
                }),
              );
            }),
          ),
        ),
        /** How many rows "apply to all" would change, asked when the editor opens. */
        loadSameCount: rxMethod<string | null>(
          pipe(
            tap(() => patchState(store, { sameCount: null })),
            switchMap((description) =>
              description === null
                ? EMPTY
                : repository.countByDescription(description).pipe(
                    tap((sameCount) => patchState(store, { sameCount })),
                    catchError(() => EMPTY),
                  ),
            ),
          ),
        ),
        /**
         * Rules saved elsewhere on the page (AI suggestions the user confirmed): the server
         * already changed the rows, so do the same to the loaded ones and refresh the sums once.
         */
        rulesSaved(saved: readonly TransactionRule[]): void {
          const rules = new Map(saved.map((rule) => [rule.description, rule]));
          patchState(store, (state) => ({
            transactions: state.transactions.map((t) =>
              rules.has(t.description) ? applyRules(t, rules) : t,
            ),
          }));
          refreshSummary();
        },
        /**
         * Saves an edit. concatMap: two quick edits are sent in order, never in parallel, so the
         * later one is the one that sticks. The server's answer replaces the local rows: no
         * optimistic update to roll back, and a rule's effect is exactly what the server did.
         */
        edit: rxMethod<TransactionEdit>(
          pipe(
            concatMap(({ transaction, change, applyToAll }) => {
              patchState(store, { saving: true });
              const { walletId, ...effect } = change;
              // With a rule, the wallet is a second request for this row alone.
              const moveRow: Observable<unknown> =
                walletId === undefined
                  ? of(null)
                  : repository.update(transaction.id, { walletId });
              return (
                applyToAll
                  ? moveRow
                      .pipe(
                        switchMap(() =>
                          rules.save({
                            description: transaction.description,
                            ...effect,
                          }),
                        ),
                        map(({ rule, updated }) => ({
                          rule,
                          updated,
                          walletOf: (t: FeedTransaction) =>
                            t.id === transaction.id && walletId !== undefined
                              ? { ...t, walletId }
                              : t,
                        })),
                      )
                      .pipe(
                        map(({ rule, updated, walletOf }) => ({
                          matches: (t: FeedTransaction) =>
                            t.description === rule.description,
                          // The server's own logic: a returned payment keeps its flag.
                          apply: (t: FeedTransaction): FeedTransaction =>
                            applyRules(
                              walletOf(t),
                              new Map([[rule.description, rule]]),
                            ),
                          text: $localize`Rule saved. Transactions updated: ${updated}:count:.`,
                        })),
                      )
                  : repository.update(transaction.id, change).pipe(
                      map((saved) => ({
                        matches: (t: FeedTransaction) => t.id === saved.id,
                        // An edit never changes the amount: the row keeps its converted one.
                        apply: (t: FeedTransaction): FeedTransaction => ({
                          ...saved,
                          display: t.display,
                        }),
                        text: $localize`Saved.`,
                      })),
                    )
              ).pipe(
                tap(({ matches, apply, text }) =>
                  patchState(store, (state) => ({
                    transactions: state.transactions.map((t) =>
                      matches(t) ? apply(t) : t,
                    ),
                    editMessage: { text, error: false },
                    saving: false,
                  })),
                ),
                // A new category or transfer flag changes the sums.
                tap(() => refreshSummary()),
                catchError(() => {
                  patchState(store, {
                    saving: false,
                    editMessage: {
                      text: $localize`Could not save the change.`,
                      error: true,
                    },
                  });
                  return EMPTY;
                }),
              );
            }),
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
                : repository
                    .suggestMerchants(term)
                    .pipe(catchError(() => of([]))),
            ),
            tap((suggestions) => patchState(store, { suggestions })),
          ),
        ),
      };
    },
  ),
  withHooks({
    onInit(store) {
      const displayCurrency = savedDisplayCurrency();
      if (displayCurrency)
        patchState(store, (state) => ({
          filter: { ...state.filter, displayCurrency },
        }));
      store.load();
      store.loadBudgets();
      // rxMethod accepts a signal: it re-runs on every change of the query and
      // unsubscribes when the store (i.e. the page) is destroyed.
      store.searchSuggestions(store.filter.query);
    },
  }),
);
