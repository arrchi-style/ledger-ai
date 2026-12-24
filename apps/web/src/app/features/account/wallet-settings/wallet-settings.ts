import { Component, inject, signal } from '@angular/core';
import type { Observable } from 'rxjs';
import { MAX_WALLET_NAME_LENGTH, type Wallet } from '@ledger-ai/shared/models';
import { WalletsService } from '../../../core/data/wallets.service';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { SOURCE_LABELS } from '../../../shared/labels';

/**
 * The user's wallets: rename one or delete it (its rows stay, without a wallet). New ones are
 * made where they are needed: on import, for a card statement.
 */
@Component({
  selector: 'la-wallet-settings',
  templateUrl: './wallet-settings.html',
  styleUrl: './wallet-settings.scss',
})
export class WalletSettings {
  protected readonly wallets = inject(WalletsService);

  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly maxName = MAX_WALLET_NAME_LENGTH;
  /** One wallet is renamed or asked about at a time. */
  protected readonly renaming = signal<string | null>(null);
  protected readonly confirmingDelete = signal<string | null>(null);
  protected readonly name = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.wallets.load();
  }

  protected startRename(w: Wallet): void {
    this.confirmingDelete.set(null);
    this.error.set(null);
    this.name.set(w.name);
    this.renaming.set(w.id);
  }

  protected rename(w: Wallet): void {
    const name = this.name().trim();
    if (!name || name === w.name) {
      this.renaming.set(null);
      return;
    }
    this.run(this.wallets.rename(w.id, name), () => this.renaming.set(null));
  }

  protected askDelete(w: Wallet): void {
    this.renaming.set(null);
    this.error.set(null);
    this.confirmingDelete.set(w.id);
  }

  protected remove(w: Wallet): void {
    this.run(this.wallets.remove(w.id), () => this.confirmingDelete.set(null));
  }

  protected renameLabel(w: Wallet): string {
    return $localize`Rename ${w.name}:name:`;
  }

  protected deleteLabel(w: Wallet): string {
    return $localize`Delete ${w.name}:name:`;
  }

  private run(
    request: Observable<unknown>,
    done: () => void,
  ): void {
    this.busy.set(true);
    this.error.set(null);
    request.subscribe({
      next: () => {
        this.busy.set(false);
        done();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(
          e instanceof ApiError ? e.message : $localize`Something went wrong.`,
        );
      },
    });
  }
}
