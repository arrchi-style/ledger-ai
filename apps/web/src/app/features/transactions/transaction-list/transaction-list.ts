import { Component, computed, input, output, signal } from '@angular/core';
import {
  CATEGORIES,
  FeedTransaction,
  type Wallet,
} from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../../shared/money.pipe';
import { TransactionEditor } from '../transaction-editor/transaction-editor';
import type { TransactionEdit } from '../transactions.store';
import { DayGroup } from '../transaction-groups';
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../../shared/labels';
import { intlLocale } from '../../../shared/intl-locale';

@Component({
  selector: 'la-transaction-list',
  templateUrl: './transaction-list.html',
  styleUrl: './transaction-list.scss',
  imports: [MoneyPipe, TransactionEditor],
})
export class TransactionList {
  readonly days = input.required<readonly DayGroup[]>();
  /** False for the read-only demo: no edit buttons. */
  readonly editable = input(false);
  /** Rows with the open editor's description, for "apply to all N"; null while counting. */
  readonly sameCount = input<number | null>(null);
  /** The user's wallets: a row's label, and where the editor can move it. */
  readonly wallets = input<readonly Wallet[]>([]);
  /** The description of the row whose editor opened, or null when it closed. */
  readonly editing = output<string | null>();
  readonly edited = output<TransactionEdit>();
  /** A cash row the user chose to delete. */
  readonly deleted = output<FeedTransaction>();

  /** One editor open at a time. */
  protected readonly editingId = signal<string | null>(null);

  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly sourceLabels = SOURCE_LABELS;

  private readonly dayFormat = new Intl.DateTimeFormat(intlLocale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  protected readonly walletNames = computed(
    () => new Map(this.wallets().map((w) => [w.id, w.name])),
  );

  /** The wallets of the row's bank: the editor's choices. */
  protected walletsFor(t: FeedTransaction): readonly Wallet[] {
    return this.wallets().filter((w) => w.source === t.source);
  }

  protected editLabel(t: FeedTransaction): string {
    return $localize`Edit ${t.description}:description:`;
  }

  protected toggle(t: FeedTransaction): void {
    const opening = this.editingId() !== t.id;
    this.editingId.set(opening ? t.id : null);
    this.editing.emit(opening ? t.description : null);
  }

  protected close(): void {
    this.editingId.set(null);
    this.editing.emit(null);
  }

  protected dayLabel(day: string): string {
    return this.dayFormat.format(new Date(`${day}T00:00:00Z`));
  }
}
