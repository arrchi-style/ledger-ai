import { TestBed } from '@angular/core/testing';
import {
  RuleEffect,
  SaveRuleRequest,
  Transaction,
} from '@ledger-ai/shared/models';
import { Observable, of, Subject, throwError } from 'rxjs';
import { RulesApi } from '../../core/data/rules-api';
import { TransactionsRepository } from '../../core/data/transactions.repository';
import { SUGGEST_DEBOUNCE_MS, TransactionsStore } from './transactions.store';

/** Each suggestMerchants call gets its own Subject, so the test decides when and in what order responses arrive. */
class FakeRepository extends TransactionsRepository {
  readonly requests: { term: string; response: Subject<readonly string[]> }[] =
    [];

  rows: readonly Transaction[] = [];
  failUpdate = false;

  list(): Observable<readonly Transaction[]> {
    return of(this.rows);
  }

  update(id: string, change: RuleEffect): Observable<Transaction> {
    if (this.failUpdate) return throwError(() => new Error('500'));
    const row = this.rows.find((t) => t.id === id);
    if (!row) return throwError(() => new Error('404'));
    return of({ ...row, ...change });
  }

  suggestMerchants(term: string): Observable<readonly string[]> {
    const response = new Subject<readonly string[]>();
    this.requests.push({ term, response });
    return response;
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

const row = (id: string, description: string): Transaction => ({
  id,
  source: 'monobank',
  bookedAt: '2026-11-15T12:00:00.000Z',
  description,
  amount: { amountMinor: -10_000, currency: 'UAH' },
  amountUahMinor: -10_000,
  category: 'transfers',
  isTransfer: false,
  mcc: 4829,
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
  });

  const byId = (id: string): Transaction => {
    const found = store.transactions().find((t) => t.id === id);
    if (!found) throw new Error(`no row ${id}`);
    return found;
  };

  it('counts transactions per description for "apply to all N"', () => {
    expect(store.descriptionCounts().get('To my jar')).toBe(2);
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
      'Rule saved: 2 transactions updated.',
    );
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
