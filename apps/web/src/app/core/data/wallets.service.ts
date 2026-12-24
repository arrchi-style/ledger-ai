import { computed, inject, Service, signal } from '@angular/core';
import type { SourceId, Wallet } from '@ledger-ai/shared/models';
import { catchError, map, Observable, of, tap } from 'rxjs';
import { WalletsApi } from './wallets-api';

/** By name, as the server lists them: the same order whoever added one. */
const byName = (a: Wallet, b: Wallet) => a.name.localeCompare(b.name);

/**
 * The user's wallets, shared by the pages that show or pick one (the feed's labels and filter,
 * the editor, the import, the account page). Each of those pages calls `load()` when it opens:
 * one small request, and a list never outlives a sign-out into another account for long.
 */
@Service()
export class WalletsService {
  private readonly api = inject(WalletsApi);
  private readonly items = signal<readonly Wallet[]>([]);

  readonly all = this.items.asReadonly();
  readonly byId = computed(
    () => new Map(this.items().map((w) => [w.id, w] as const)),
  );

  /** A failed load keeps what was there: labels are a nicety, never a reason for an error. */
  load(): void {
    this.api
      .list()
      .pipe(catchError(() => of(null)))
      .subscribe((wallets) => {
        if (wallets) this.items.set(wallets);
      });
  }

  /** The wallets a row or a statement of this bank (and currency, if given) may go to. */
  ofKind(source: SourceId, currency?: string | null): readonly Wallet[] {
    return this.items().filter(
      (w) =>
        w.source === source &&
        (currency === undefined || w.currency === currency),
    );
  }

  create(wallet: Omit<Wallet, 'id'>): Observable<Wallet> {
    return this.api
      .create(wallet)
      .pipe(
        tap((made) => this.items.update((all) => [...all, made].sort(byName))),
      );
  }

  rename(id: string, name: string): Observable<Wallet> {
    return this.api
      .rename(id, name)
      .pipe(
        tap((renamed) =>
          this.items.update((all) =>
            all.map((w) => (w.id === id ? renamed : w)).sort(byName),
          ),
        ),
      );
  }

  remove(id: string): Observable<void> {
    return this.api.remove(id).pipe(
      tap(() => this.items.update((all) => all.filter((w) => w.id !== id))),
      map(() => undefined),
    );
  }
}
