import { Injectable } from '@angular/core';
import { Transaction } from '@ledger-ai/shared/models';
import { delay, Observable, of } from 'rxjs';
import { buildDemoTransactions } from './demo-transactions';
import { TransactionsRepository } from './transactions.repository';

/** Demo data source used until the NestJS API exists. Simulates network latency. */
@Injectable()
export class InMemoryTransactionsRepository extends TransactionsRepository {
  private readonly transactions = buildDemoTransactions();

  list(): Observable<readonly Transaction[]> {
    return of(this.transactions).pipe(delay(300));
  }

  suggestMerchants(term: string): Observable<readonly string[]> {
    const needle = term.trim().toLowerCase();
    const names = [...new Set(this.transactions.map((t) => t.description))]
      .filter((name) => name.toLowerCase().includes(needle))
      .sort()
      .slice(0, 8);
    return of(names).pipe(delay(150));
  }
}
