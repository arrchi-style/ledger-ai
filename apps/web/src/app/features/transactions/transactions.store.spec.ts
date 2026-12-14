import { TestBed } from '@angular/core/testing';
import { Transaction } from '@ledger-ai/shared/models';
import { Observable, of, Subject } from 'rxjs';
import { TransactionsRepository } from '../../core/data/transactions.repository';
import { SUGGEST_DEBOUNCE_MS, TransactionsStore } from './transactions.store';

/** Each suggestMerchants call gets its own Subject, so the test decides when and in what order responses arrive. */
class FakeRepository extends TransactionsRepository {
  readonly requests: { term: string; response: Subject<readonly string[]> }[] = [];

  list(): Observable<readonly Transaction[]> {
    return of([]);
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
      providers: [TransactionsStore, { provide: TransactionsRepository, useValue: repository }],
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
