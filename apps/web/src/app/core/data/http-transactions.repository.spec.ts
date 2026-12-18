import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  buildDemoTransactions,
  type Transaction,
} from '@ledger-ai/shared/models';
import {
  HttpTransactionsRepository,
  PAGE_SIZE,
} from './http-transactions.repository';

describe('HttpTransactionsRepository', () => {
  let repository: HttpTransactionsRepository;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        HttpTransactionsRepository,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    repository = TestBed.inject(HttpTransactionsRepository);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  /** Answers the next page request with a slice of `all`. */
  function respond(all: Transaction[], page: number): void {
    const req = backend.expectOne(
      (r) =>
        r.url === '/api/transactions' && r.params.get('page') === String(page),
    );
    expect(req.request.params.get('limit')).toBe(String(PAGE_SIZE));
    const start = (page - 1) * PAGE_SIZE;
    req.flush({
      items: all.slice(start, start + PAGE_SIZE),
      total: all.length,
      page,
      limit: PAGE_SIZE,
    });
  }

  it('follows the pages one by one and emits everything once', () => {
    const demo = buildDemoTransactions()[0];
    const all = Array.from({ length: 450 }, (_, i) => ({
      ...demo,
      id: `t${i}`,
    }));
    const emitted: (readonly Transaction[])[] = [];
    repository.list().subscribe((items) => emitted.push(items));

    respond(all, 1);
    respond(all, 2);
    expect(emitted).toEqual([]); // not done yet: 400 of 450
    respond(all, 3);

    expect(emitted).toHaveLength(1);
    expect(emitted[0].map((t) => t.id)).toEqual(all.map((t) => t.id));
  });

  it('stops after one request when everything fits on the first page', () => {
    let count = -1;
    repository.list().subscribe((items) => (count = items.length));
    respond([], 1);
    expect(count).toBe(0);
  });

  it('asks the API for merchant suggestions', () => {
    let names: readonly string[] = [];
    repository.suggestMerchants('sil').subscribe((n) => (names = n));
    backend.expectOne('/api/transactions/merchants?query=sil').flush(['Silpo']);
    expect(names).toEqual(['Silpo']);
  });
});
