import { RuleEffect, Transaction } from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/**
 * Data-access contract for transactions.
 *
 * An abstract class (not an interface) so it can be used as a DI token:
 * the implementation is chosen in app.config.ts with `useClass` (the NestJS API),
 * and tests pass a fake. Components never change.
 */
export abstract class TransactionsRepository {
  abstract list(): Observable<readonly Transaction[]>;

  /** Merchant names containing the term, for search-box suggestions. */
  abstract suggestMerchants(term: string): Observable<readonly string[]>;

  /** Re-categorize one transaction or mark it as an own transfer. */
  abstract update(id: string, change: RuleEffect): Observable<Transaction>;
}
