import { Transaction } from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/**
 * Data-access contract for transactions.
 *
 * An abstract class (not an interface) so it can be used as a DI token:
 * the implementation is chosen in app.config.ts with `useClass` —
 * in-memory demo data now, the NestJS API later. Components never change.
 */
export abstract class TransactionsRepository {
  abstract list(): Observable<readonly Transaction[]>;

  /** Merchant names containing the term, for search-box suggestions. */
  abstract suggestMerchants(term: string): Observable<readonly string[]>;
}
