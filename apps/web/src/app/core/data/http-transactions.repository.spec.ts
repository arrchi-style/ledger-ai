import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { TransactionFilter } from '@ledger-ai/shared/models';
import {
  filterParams,
  HttpTransactionsRepository,
  PAGE_SIZE,
} from './http-transactions.repository';

const noFilter: TransactionFilter = {
  period: null,
  sources: [],
  wallets: [],
  category: 'all',
  query: '',
  displayCurrency: 'UAH',
};

describe('filterParams', () => {
  it('sends only the time zone for no filter', () => {
    expect(filterParams(noFilter, 'Europe/Kyiv')).toEqual({
      tz: 'Europe/Kyiv',
    });
  });

  it('sends the period, sources, wallets, category and trimmed text', () => {
    expect(
      filterParams(
        {
          period: { from: '2025-01', to: '2025-12' },
          sources: ['monobank', 'wise'],
          wallets: ['w1', 'w2'],
          category: 'restaurants',
          query: '  warung ',
          displayCurrency: 'USD',
        },
        'Asia/Makassar',
      ),
    ).toEqual({
      from: '2025-01',
      to: '2025-12',
      tz: 'Asia/Makassar',
      sources: 'monobank,wise',
      wallets: 'w1,w2',
      category: 'restaurants',
      query: 'warung',
      displayCurrency: 'USD',
    });
  });
});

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

  it('asks for one page of the filtered feed', () => {
    const filter = {
      ...noFilter,
      period: { from: '2026-11', to: '2026-11' },
    } as const;
    repository.list(filter, 3).subscribe();
    const req = backend.expectOne((r) => r.url === '/api/transactions');
    expect(req.request.params.get('from')).toBe('2026-11');
    expect(req.request.params.get('page')).toBe('3');
    expect(req.request.params.get('limit')).toBe(String(PAGE_SIZE));
    req.flush({ items: [], total: 0, page: 3, limit: PAGE_SIZE });
  });

  it('asks the summary for the same filter, and unwraps the description count', () => {
    repository.summary({ ...noFilter, query: 'silpo' }).subscribe();
    const summary = backend.expectOne(
      (r) => r.url === '/api/transactions/summary',
    );
    expect(summary.request.params.get('query')).toBe('silpo');
    summary.flush({});

    let count = 0;
    repository.countByDescription('Silpo').subscribe((n) => (count = n));
    backend
      .expectOne(
        (r) =>
          r.url === '/api/transactions/description-count' &&
          r.params.get('description') === 'Silpo',
      )
      .flush({ count: 4 });
    expect(count).toBe(4);
  });
});
