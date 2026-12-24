import { TestBed } from '@angular/core/testing';
import {
  MonthKey,
  MonthlyBudget,
  NewCashTransaction,
  Paginated,
  SaveRuleRequest,
  FeedTransaction,
  SpendingSummary,
  Transaction,
  TransactionFilter,
} from '@ledger-ai/shared/models';
import { Observable, of, Subject, throwError } from 'rxjs';
import { BudgetsApi } from '../../core/data/budgets-api';
import { RulesApi } from '../../core/data/rules-api';
import { ApiError } from '../../core/http/api-error.interceptor';
import {
  TransactionsRepository,
  type TransactionChange,
} from '../../core/data/transactions.repository';
import {
  SEARCH_DEBOUNCE_MS,
  SUGGEST_DEBOUNCE_MS,
  TransactionsStore,
} from './transactions.store';

const PAGE = 2;

/**
 * A server in memory: pages of `rows` (PAGE per page), a summary per filter, logs of what was
 * asked. Each suggestMerchants call gets its own Subject, so a test decides when and in what
 * order responses arrive; with `holdPages` the feed works the same way.
 */
class FakeRepository extends TransactionsRepository {
  readonly requests: { term: string; response: Subject<readonly string[]> }[] =
    [];
  readonly pagesAsked: { filter: TransactionFilter; page: number }[] = [];
  readonly summariesAsked: TransactionFilter[] = [];
  readonly heldPages: Subject<Paginated<FeedTransaction>>[] = [];

  rows: readonly FeedTransaction[] = [];
  months_: readonly MonthKey[] = ['2026-11', '2026-10'];
  failUpdate = false;
  holdPages = false;
  /** What createCash and remove answer with, when set: an error instead of success. */
  cashFailure: Error | null = null;
  readonly created: NewCashTransaction[] = [];
  readonly removed: string[] = [];

  list(
    filter: TransactionFilter,
    page: number,
  ): Observable<Paginated<FeedTransaction>> {
    this.pagesAsked.push({ filter, page });
    if (this.holdPages) {
      const held = new Subject<Paginated<FeedTransaction>>();
      this.heldPages.push(held);
      return held;
    }
    const start = (page - 1) * PAGE;
    return of({
      items: this.rows.slice(start, start + PAGE),
      total: this.rows.length,
      page,
      limit: PAGE,
    });
  }

  summary(filter: TransactionFilter): Observable<SpendingSummary> {
    this.summariesAsked.push(filter);
    return of({
      period: filter.period,
      currency: filter.displayCurrency,
      totalSpentMinor: 100,
      byCategory: [{ category: 'groceries', spentMinor: 100, count: 1 }],
      byMonth: [],
    });
  }

  months(): Observable<readonly MonthKey[]> {
    return of(this.months_);
  }

  countByDescription(description: string): Observable<number> {
    return of(this.rows.filter((t) => t.description === description).length);
  }

  update(id: string, change: TransactionChange): Observable<Transaction> {
    if (this.failUpdate) return throwError(() => new Error('500'));
    const row = this.rows.find((t) => t.id === id);
    if (!row) return throwError(() => new Error('404'));
    // As the server: PATCH answers with the plain transaction, no converted amount.
    const { display: _display, ...saved } = row;
    return of({ ...saved, ...change });
  }

  suggestMerchants(term: string): Observable<readonly string[]> {
    const response = new Subject<readonly string[]>();
    this.requests.push({ term, response });
    return response;
  }

  createCash(entry: NewCashTransaction): Observable<Transaction> {
    const failure = this.cashFailure;
    if (failure) return throwError(() => failure);
    this.created.push(entry);
    return of({
      id: `cash-${this.created.length}`,
      source: 'cash',
      bookedAt: entry.bookedAt,
      description: entry.description,
      amount: entry.amount,
      amountUahMinor: entry.amount.amountMinor,
      category: entry.category,
      isTransfer: false,
      mcc: null,
    });
  }

  remove(id: string): Observable<void> {
    const failure = this.cashFailure;
    if (failure) return throwError(() => failure);
    this.removed.push(id);
    this.rows = this.rows.filter((t) => t.id !== id);
    return of(undefined);
  }
}

describe('TransactionsStore suggestions', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;

  /** Type into the search box: update the query, run the effect that feeds rxMethod. */
  function type(query: string): void {
    store.updateFilter({ query });
    TestBed.tick();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    repository = new FakeRepository();
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: {} },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  it('debounces typing and skips a term that did not change', () => {
    type('s');
    type('si');
    type('sil');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS - 1);
    expect(repository.requests).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(repository.requests.map((r) => r.term)).toEqual(['sil']);

    type('sil '); // trimmed to the same term
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    expect(repository.requests).toHaveLength(1);
  });

  it('cancels the stale request, so a late response cannot overwrite fresh suggestions', () => {
    type('bo');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    type('boo');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);

    const [stale, fresh] = repository.requests;
    expect(stale.response.observed).toBe(false); // switchMap unsubscribed from it

    fresh.response.next(['Booking.com']);
    stale.response.next(['Bolt']); // arrives late, nobody listens
    expect(store.suggestions()).toEqual(['Booking.com']);
  });

  it('survives a failed request and keeps suggesting afterwards', () => {
    type('sil');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    repository.requests[0].response.error(new Error('offline'));
    expect(store.suggestions()).toEqual([]);

    type('silp');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    repository.requests[1].response.next(['Silpo']);
    expect(store.suggestions()).toEqual(['Silpo']);
  });

  it('does not call the API for a term shorter than 2 characters and clears old suggestions', () => {
    type('sil');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    repository.requests[0].response.next(['Silpo']);

    type('s');
    vi.advanceTimersByTime(SUGGEST_DEBOUNCE_MS);
    expect(repository.requests).toHaveLength(1);
    expect(store.suggestions()).toEqual([]);
  });
});

const row = (id: string, description: string): FeedTransaction => ({
  id,
  source: 'monobank',
  bookedAt: '2026-11-15T12:00:00.000Z',
  description,
  amount: { amountMinor: -10_000, currency: 'UAH' },
  amountUahMinor: -10_000,
  category: 'transfers',
  isTransfer: false,
  mcc: 4829,
  display: { amountMinor: -10_000, currency: 'UAH' },
});

describe('TransactionsStore edits', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;
  let saveRule: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    repository = new FakeRepository();
    repository.rows = [
      row('a', 'To my jar'),
      row('b', 'To my jar'),
      row('c', 'Ketut'),
    ];
    repository.months_ = []; // no default period: all three rows on two pages
    saveRule = vi.fn((req: SaveRuleRequest) =>
      of({
        rule: {
          id: 'r1',
          description: req.description,
          category: req.category ?? null,
          isTransfer: req.isTransfer ?? null,
          createdAt: '2026-12-18T00:00:00.000Z',
        },
        updated: 2,
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: { save: saveRule } },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
    store.loadMore(); // the third row is on page 2
  });

  const byId = (id: string): FeedTransaction => {
    const found = store.transactions().find((t) => t.id === id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  };

  it('asks the server how many rows share the description when an editor opens', () => {
    store.loadSameCount('To my jar');
    expect(store.sameCount()).toBe(2);
    store.loadSameCount(null);
    expect(store.sameCount()).toBeNull();
  });

  it('reloads the summary after a saved edit', () => {
    const before = repository.summariesAsked.length;
    store.edit({
      transaction: byId('c'),
      change: { category: 'transport' },
      applyToAll: false,
    });
    expect(repository.summariesAsked).toHaveLength(before + 1);
  });

  it('saves one row and replaces it with the server answer', () => {
    store.edit({
      transaction: byId('c'),
      change: { category: 'transport' },
      applyToAll: false,
    });
    expect(byId('c').category).toBe('transport');
    expect(byId('a').category).toBe('transfers');
    expect(saveRule).not.toHaveBeenCalled();
    expect(store.editMessage()).toEqual({ text: 'Saved.', error: false });
  });

  it('saves a rule and applies it to every loaded row with that description', () => {
    store.edit({
      transaction: byId('a'),
      change: { category: 'transfers', isTransfer: true },
      applyToAll: true,
    });
    expect(saveRule).toHaveBeenCalledWith({
      description: 'To my jar',
      category: 'transfers',
      isTransfer: true,
    });
    expect([
      byId('a').isTransfer,
      byId('b').isTransfer,
      byId('c').isTransfer,
    ]).toEqual([true, true, false]);
    expect(store.editMessage()?.text).toBe(
      'Rule saved. Transactions updated: 2.',
    );
  });

  it('moves only the edited row to the wallet, also when saving a rule', () => {
    store.edit({
      transaction: byId('a'),
      change: { category: 'transfers', isTransfer: true, walletId: 'white' },
      applyToAll: true,
    });
    // The rule gets no wallet: it is not one of its fields.
    expect(saveRule).toHaveBeenCalledWith({
      description: 'To my jar',
      category: 'transfers',
      isTransfer: true,
    });
    expect(byId('a').walletId).toBe('white');
    expect(byId('b').walletId ?? null).toBeNull();
  });

  it('applies a rule saved elsewhere (an AI suggestion) to the loaded rows and refreshes the sums', () => {
    const before = repository.summariesAsked.length;
    store.rulesSaved([
      {
        id: 'r2',
        description: 'Ketut',
        category: 'transport',
        isTransfer: null,
        createdAt: '2026-12-23T00:00:00.000Z',
      },
    ]);
    expect([byId('a').category, byId('c').category]).toEqual([
      'transfers',
      'transport',
    ]);
    expect(repository.summariesAsked).toHaveLength(before + 1);
    expect(saveRule).not.toHaveBeenCalled();
  });

  it('is saving until the server answers', () => {
    const answer = new Subject<{ rule: unknown; updated: number }>();
    saveRule.mockReturnValueOnce(answer);
    store.edit({
      transaction: byId('a'),
      change: { isTransfer: true },
      applyToAll: true,
    });
    expect(store.saving()).toBe(true);
    answer.error(new Error('500'));
    expect(store.saving()).toBe(false);
  });

  it('keeps the rows and reports a failed save', () => {
    repository.failUpdate = true;
    store.edit({
      transaction: byId('c'),
      change: { isTransfer: true },
      applyToAll: false,
    });
    expect(byId('c').isTransfer).toBe(false);
    expect(store.editMessage()).toEqual({
      text: 'Could not save the change.',
      error: true,
    });

    // The stream survives the error: the next edit still goes through.
    repository.failUpdate = false;
    store.edit({
      transaction: byId('c'),
      change: { isTransfer: true },
      applyToAll: false,
    });
    expect(byId('c').isTransfer).toBe(true);
  });
});

describe('TransactionsStore loading', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;

  const rows = Array.from({ length: 5 }, (_, i) => row(`r${i}`, `Shop ${i}`));

  function create(setup: (r: FakeRepository) => void = () => undefined) {
    repository = new FakeRepository();
    repository.rows = rows;
    setup(repository);
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: {} },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
  }

  afterEach(() => vi.useRealTimers());

  it('opens on the newest month with data: one page and one summary', () => {
    create();
    expect(store.filter().period).toEqual({ from: '2026-11', to: '2026-11' });
    expect(repository.pagesAsked).toEqual([
      { filter: store.filter(), page: 1 },
    ]);
    expect(repository.summariesAsked).toHaveLength(1);
    expect(store.status()).toBe('loaded');
    expect(store.transactions().map((t) => t.id)).toEqual(['r0', 'r1']);
    expect(store.totalSpentMinor()).toBe(100);
  });

  it('opens on all time when there is no data yet', () => {
    create((r) => (r.months_ = []));
    expect(store.filter().period).toBeNull();
    expect(store.status()).toBe('loaded');
  });

  it('appends the next pages until all are loaded', () => {
    create();
    expect(store.hasMore()).toBe(true);
    store.loadMore();
    store.loadMore();
    expect(store.transactions().map((t) => t.id)).toEqual([
      'r0',
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(store.hasMore()).toBe(false);
    store.loadMore();
    expect(repository.pagesAsked.map((p) => p.page)).toEqual([1, 2, 3]);
  });

  it('starts from page 1 with a new summary when the period changes', () => {
    create();
    store.loadMore();
    store.updateFilter({ period: { from: '2026-01', to: '2026-12' } });
    expect(repository.pagesAsked.at(-1)).toEqual({
      filter: expect.objectContaining({
        period: { from: '2026-01', to: '2026-12' },
      }),
      page: 1,
    });
    expect(repository.summariesAsked).toHaveLength(2);
    expect(store.transactions()).toHaveLength(2);
  });

  it('cancels the older filter, so its late answer never shows', () => {
    create((r) => (r.holdPages = true));
    const [first] = repository.heldPages;
    store.updateFilter({ category: 'groceries' });
    const second = repository.heldPages[1];
    expect(first.observed).toBe(false);

    second.next({ items: [rows[4]], total: 1, page: 1, limit: PAGE });
    second.complete();
    expect(store.transactions().map((t) => t.id)).toEqual(['r4']);
  });

  it('waits for a pause in typing before searching', () => {
    vi.useFakeTimers();
    create();
    store.updateFilter({ query: 's' });
    store.updateFilter({ query: 'sh' });
    store.updateFilter({ query: 'sho' });
    expect(repository.pagesAsked).toHaveLength(1);
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    expect(repository.pagesAsked).toHaveLength(2);
    expect(repository.pagesAsked[1].filter.query).toBe('sho');
  });

  it('keeps the period on reset and clears the rest', () => {
    create();
    store.updateFilter({
      category: 'groceries',
      sources: ['wise'],
      wallets: ['w1'],
    });
    store.resetFilter();
    expect(store.filter()).toEqual({
      period: { from: '2026-11', to: '2026-11' },
      sources: [],
      wallets: [],
      category: 'all',
      query: '',
      displayCurrency: 'UAH',
    });
  });
});

describe('TransactionsStore display currency', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;

  function create() {
    repository = new FakeRepository();
    repository.rows = [row('a', 'Shop')];
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: {} },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('reloads the feed and the summary in the chosen currency and remembers it', () => {
    create();
    store.updateFilter({ displayCurrency: 'USD' });
    expect(repository.pagesAsked.at(-1)?.filter.displayCurrency).toBe('USD');
    expect(repository.summariesAsked.at(-1)?.displayCurrency).toBe('USD');
    expect(store.summaryCurrency()).toBe('USD');
    expect(localStorage.getItem('la.display-currency')).toBe('USD');
  });

  it('says it is converting until the new currency arrives, not on other changes', () => {
    create();
    repository.holdPages = true;
    store.updateFilter({ category: 'groceries' });
    expect([store.refreshing(), store.converting()]).toEqual([true, false]);

    store.updateFilter({ displayCurrency: 'USD' });
    expect([store.refreshing(), store.converting()]).toEqual([true, true]);
    const held = repository.heldPages.at(-1);
    held?.next({ items: [], total: 0, page: 1, limit: PAGE });
    held?.complete();
    expect([store.refreshing(), store.converting()]).toEqual([false, false]);
  });

  it('opens in the currency chosen last time on this device', () => {
    localStorage.setItem('la.display-currency', 'USD');
    create();
    expect(repository.pagesAsked[0].filter.displayCurrency).toBe('USD');
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('la.display-currency', 'BTC');
    create();
    expect(store.filter().displayCurrency).toBe('UAH');
  });

  it('keeps the currency on reset', () => {
    create();
    store.updateFilter({ displayCurrency: 'USD', category: 'groceries' });
    store.resetFilter();
    expect(store.filter().displayCurrency).toBe('USD');
  });

  it('keeps the converted amount of an edited row', () => {
    create();
    const shown = { amountMinor: -250, currency: 'USD' } as const;
    repository.rows = [{ ...row('a', 'Shop'), display: shown }];
    store.updateFilter({ displayCurrency: 'USD' });
    store.edit({
      transaction: store.transactions()[0],
      change: { category: 'groceries' },
      applyToAll: false,
    });
    expect(store.transactions()[0]).toMatchObject({
      category: 'groceries',
      display: shown,
    });
  });
});

describe('TransactionsStore cash', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;

  const entry = (
    bookedAt = '2026-11-15T12:00:00.000Z',
  ): NewCashTransaction => ({
    bookedAt,
    description: 'Market',
    amount: { amountMinor: -5000, currency: 'UAH' },
    category: 'groceries',
  });

  beforeEach(() => {
    repository = new FakeRepository();
    repository.rows = [
      { ...row('c1', 'Taxi'), source: 'cash', mcc: null },
      row('m1', 'Silpo'),
    ];
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: {} },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
  });

  it('adds an entry, closes the form and reloads the feed and the sums', () => {
    store.openCashForm();
    const pagesBefore = repository.pagesAsked.length;
    store.addCash(entry());
    expect(repository.created).toEqual([entry()]);
    expect(store.cashFormOpen()).toBe(false);
    expect(store.saving()).toBe(false);
    expect(store.editMessage()).toEqual({
      text: 'Cash entry added.',
      error: false,
    });
    expect(repository.pagesAsked.length).toBe(pagesBefore + 1);
  });

  it('says when the entry falls outside the period on screen', () => {
    store.addCash(entry('2026-08-15T12:00:00.000Z'));
    expect(store.editMessage()?.text).toBe(
      'Cash entry added to August 2026, outside the period shown.',
    );
  });

  it("keeps the form open with the API's reason when the entry is refused", () => {
    store.openCashForm();
    repository.cashFailure = new ApiError(
      422,
      'There is no NBU exchange rate for this currency and date yet.',
      '/api/transactions',
      'no-exchange-rate',
    );
    store.addCash(entry());
    expect(store.cashFormOpen()).toBe(true);
    expect(store.cashError()).toBe(
      'There is no NBU exchange rate for this currency and date yet.',
    );

    // A failure without a code: a general text. The stream lives on.
    repository.cashFailure = new Error('offline');
    store.addCash(entry());
    expect(store.cashError()).toBe('Could not add the entry.');
    repository.cashFailure = null;
    store.addCash(entry());
    expect(store.cashFormOpen()).toBe(false);
  });

  it('deletes a cash row from the feed and reloads the sums', () => {
    const cash = store.transactions().find((t) => t.id === 'c1');
    if (!cash) throw new Error('cash row not loaded');
    const summariesBefore = repository.summariesAsked.length;
    store.removeCash(cash);
    expect(repository.removed).toEqual(['c1']);
    expect(store.transactions().map((t) => t.id)).toEqual(['m1']);
    expect(store.editMessage()).toEqual({
      text: 'Entry deleted.',
      error: false,
    });
    expect(repository.summariesAsked.length).toBe(summariesBefore + 1);
  });

  it('keeps the row when the delete fails', () => {
    repository.cashFailure = new Error('500');
    const [cash] = store.transactions();
    store.removeCash(cash);
    expect(store.transactions()).toHaveLength(2);
    expect(store.editMessage()).toEqual({
      text: 'Could not delete the entry.',
      error: true,
    });
  });
});

/** Budgets on a fake server: saved ones show in the next list. */
class FakeBudgetsApi {
  budgets: MonthlyBudget[] = [
    { fromMonth: '2026-09', amountMinor: 20_000_00, currency: 'UAH' },
  ];
  failNext = false;

  list(): Observable<MonthlyBudget[]> {
    return of([...this.budgets]);
  }
  save(b: MonthlyBudget): Observable<MonthlyBudget> {
    if (this.failNext) {
      this.failNext = false;
      return throwError(() => new Error('down'));
    }
    this.budgets = [
      ...this.budgets.filter((x) => x.fromMonth !== b.fromMonth),
      b,
    ];
    return of(b);
  }
  remove(fromMonth: MonthKey): Observable<void> {
    this.budgets = this.budgets.filter((b) => b.fromMonth !== fromMonth);
    return of(undefined);
  }
}

describe('TransactionsStore budgets', () => {
  let store: InstanceType<typeof TransactionsStore>;
  let repository: FakeRepository;
  let budgets: FakeBudgetsApi;

  beforeEach(() => {
    repository = new FakeRepository();
    budgets = new FakeBudgetsApi();
    TestBed.configureTestingModule({
      providers: [
        TransactionsStore,
        { provide: TransactionsRepository, useValue: repository },
        { provide: RulesApi, useValue: {} },
        { provide: BudgetsApi, useValue: budgets },
      ],
    });
    store = TestBed.inject(TransactionsStore);
    TestBed.tick();
  });

  it('loads the budgets and picks the one in force for the month shown', () => {
    expect(store.budgetMonth()).toBe('2026-11');
    expect(store.monthBudget()).toEqual(budgets.budgets[0]);
    store.updateFilter({ period: { from: '2026-01', to: '2026-12' } });
    expect(store.budgetMonth()).toBeNull();
    expect(store.monthBudget()).toBeNull();
  });

  it('says the sums are narrowed by a category, a source or a search', () => {
    expect(store.filterNarrowed()).toBe(false);
    store.updateFilter({ category: 'groceries' });
    expect(store.filterNarrowed()).toBe(true);
  });

  it('saves a budget, reloads the list and the summary', () => {
    const asked = repository.summariesAsked.length;
    const budget: MonthlyBudget = {
      fromMonth: '2026-11',
      amountMinor: 600_00,
      currency: 'USD',
    };
    store.saveBudget(budget);
    expect(store.budgets()).toHaveLength(2);
    expect(store.monthBudget()).toEqual(budget);
    expect(store.budgetSaving()).toBe(false);
    expect(repository.summariesAsked.length).toBe(asked + 1);
  });

  it('removes a budget: the earlier one holds again', () => {
    store.saveBudget({
      fromMonth: '2026-11',
      amountMinor: 1_00,
      currency: 'UAH',
    });
    store.removeBudget('2026-11');
    expect(store.monthBudget()?.fromMonth).toBe('2026-09');
  });

  it('reports a failed save and keeps the budgets', () => {
    budgets.failNext = true;
    store.saveBudget({
      fromMonth: '2026-11',
      amountMinor: 1_00,
      currency: 'UAH',
    });
    expect(store.budgetError()).toBe('Could not save the budget.');
    expect(store.budgetSaving()).toBe(false);
    expect(store.budgets()).toHaveLength(1);
  });
});
