import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type {
  FeedTransaction,
  MonthKey,
  NewCashTransaction,
  Paginated,
  SpendingSummary,
  Transaction,
  TransactionFilter,
} from '@ledger-ai/shared/models';
import { map, Observable } from 'rxjs';
import { TimeZoneService } from '../time-zone/time-zone.service';
import {
  TransactionsRepository,
  type TransactionChange,
} from './transactions.repository';

/** Rows per "Show more". */
export const PAGE_SIZE = 100;

/** The filter as query parameters; empty parts are left out. */
export function filterParams(
  filter: TransactionFilter,
  timeZone: string,
): Record<string, string> {
  const query = filter.query.trim();
  return {
    ...(filter.period && { from: filter.period.from, to: filter.period.to }),
    tz: timeZone,
    ...(filter.sources.length > 0 && { sources: filter.sources.join(',') }),
    ...(filter.wallets.length > 0 && { wallets: filter.wallets.join(',') }),
    ...(filter.category !== 'all' && { category: filter.category }),
    ...(query && { query }),
    ...(filter.displayCurrency !== 'UAH' && {
      displayCurrency: filter.displayCurrency,
    }),
  };
}

/** Transactions from the NestJS API. */
@Service({ autoProvided: false })
export class HttpTransactionsRepository extends TransactionsRepository {
  private readonly http = inject(HttpClient);
  private readonly timeZone = inject(TimeZoneService);

  list(
    filter: TransactionFilter,
    page: number,
  ): Observable<Paginated<FeedTransaction>> {
    return this.http.get<Paginated<FeedTransaction>>('/api/transactions', {
      params: {
        ...filterParams(filter, this.timeZone.current()),
        page,
        limit: PAGE_SIZE,
      },
    });
  }

  summary(filter: TransactionFilter): Observable<SpendingSummary> {
    return this.http.get<SpendingSummary>('/api/transactions/summary', {
      params: filterParams(filter, this.timeZone.current()),
    });
  }

  months(): Observable<readonly MonthKey[]> {
    return this.http.get<MonthKey[]>('/api/transactions/months', {
      params: { tz: this.timeZone.current() },
    });
  }

  countByDescription(description: string): Observable<number> {
    return this.http
      .get<{ count: number }>('/api/transactions/description-count', {
        params: { description },
      })
      .pipe(map((r) => r.count));
  }

  suggestMerchants(term: string): Observable<readonly string[]> {
    return this.http.get<string[]>('/api/transactions/merchants', {
      params: { query: term },
    });
  }

  update(id: string, change: TransactionChange): Observable<Transaction> {
    return this.http.patch<Transaction>(`/api/transactions/${id}`, change);
  }

  createCash(entry: NewCashTransaction): Observable<Transaction> {
    return this.http.post<Transaction>('/api/transactions', entry);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/transactions/${id}`);
  }
}
