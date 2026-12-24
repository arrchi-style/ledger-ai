import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import type { Wallet } from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/** Cards and balances the rows belong to. */
@Service()
export class WalletsApi {
  private readonly http = inject(HttpClient);

  /** By name. */
  list(): Observable<Wallet[]> {
    return this.http.get<Wallet[]>('/api/wallets');
  }

  create(wallet: Omit<Wallet, 'id'>): Observable<Wallet> {
    return this.http.post<Wallet>('/api/wallets', wallet);
  }

  rename(id: string, name: string): Observable<Wallet> {
    return this.http.patch<Wallet>(`/api/wallets/${id}`, { name });
  }

  /** Its rows stay, without a wallet. */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/wallets/${id}`);
  }
}
