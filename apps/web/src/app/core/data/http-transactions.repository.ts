import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  Paginated,
  RuleEffect,
  Transaction,
} from '@ledger-ai/shared/models';
import { EMPTY, expand, Observable, reduce } from 'rxjs';
import { TransactionsRepository } from './transactions.repository';

/** The API's maximum page size. */
export const PAGE_SIZE = 200;

/**
 * Transactions from the NestJS API.
 *
 * `list()` follows the pages until it has everything: the page filters and sums on the client,
 * which is fine for one person's history (a few thousand rows). When that grows, the filters
 * move to the query string and the summary to GET /api/transactions/summary.
 */
@Injectable()
export class HttpTransactionsRepository extends TransactionsRepository {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Transaction[]> {
    return this.page(1).pipe(
      // expand: each response decides whether to fetch the next page (sequential, not parallel).
      expand((res) =>
        res.page * res.limit < res.total ? this.page(res.page + 1) : EMPTY,
      ),
      reduce<Paginated<Transaction>, Transaction[]>(
        (all, res) => all.concat(res.items),
        [],
      ),
    );
  }

  suggestMerchants(term: string): Observable<readonly string[]> {
    return this.http.get<string[]>('/api/transactions/merchants', {
      params: { query: term },
    });
  }

  update(id: string, change: RuleEffect): Observable<Transaction> {
    return this.http.patch<Transaction>(`/api/transactions/${id}`, change);
  }

  private page(page: number): Observable<Paginated<Transaction>> {
    return this.http.get<Paginated<Transaction>>('/api/transactions', {
      params: { page, limit: PAGE_SIZE },
    });
  }
}
