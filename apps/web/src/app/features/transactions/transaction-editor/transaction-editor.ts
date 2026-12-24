import {
  Component,
  computed,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';
import {
  CATEGORIES,
  CATEGORY_IDS,
  type CategoryId,
  type FeedTransaction,
  type Wallet,
} from '@ledger-ai/shared/models';
import type { TransactionEdit } from '../transactions.store';
import { CATEGORY_LABELS } from '../../../shared/labels';

/**
 * Inline editor for one row: category, "own transfer", its wallet, and whether to remember the
 * first two as a rule. Plain signals instead of a FormGroup: a few controls, no validation, no
 * async state.
 */
@Component({
  selector: 'la-transaction-editor',
  templateUrl: './transaction-editor.html',
  styleUrl: './transaction-editor.scss',
})
export class TransactionEditor {
  readonly transaction = input.required<FeedTransaction>();
  /** How many transactions share this description, this one included (asked from the server). */
  readonly sameCount = input(1);
  /** The wallets of the row's bank it may move to. None: no wallet field. */
  readonly wallets = input<readonly Wallet[]>([]);
  readonly saved = output<TransactionEdit>();
  readonly cancelled = output<void>();
  /** Delete was confirmed; only cash rows offer it. */
  readonly deleted = output<void>();

  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly categoryIds = CATEGORY_IDS;

  // linkedSignal: starts from the row's values, then the user changes it locally.
  protected readonly category = linkedSignal<CategoryId>(
    () => this.transaction().category,
  );
  protected readonly isTransfer = linkedSignal(
    () => this.transaction().isTransfer,
  );
  /** '' in the select: no wallet. */
  protected readonly walletId = linkedSignal(
    () => this.transaction().walletId ?? '',
  );
  protected readonly walletChanged = computed(
    () => this.walletId() !== (this.transaction().walletId ?? ''),
  );
  protected readonly applyToAll = signal(false);
  /** "Delete" asks once more in place: no browser dialog. */
  protected readonly confirmingDelete = signal(false);
  /** A bank row would come back with the next import: only cash can be deleted. */
  protected readonly deletable = computed(
    () => this.transaction().source === 'cash',
  );

  /** A rule is worth saving even when this row already has the values: it catches the others. */
  protected readonly changed = computed(
    () =>
      this.applyToAll() ||
      this.walletChanged() ||
      this.category() !== this.transaction().category ||
      this.isTransfer() !== this.transaction().isTransfer,
  );

  private readonly select =
    viewChild.required<ElementRef<HTMLSelectElement>>('categorySelect');

  constructor() {
    // Keyboard users land in the editor they just opened.
    afterNextRender(() => this.select().nativeElement.focus());
  }

  protected submit(): void {
    if (!this.changed()) return;
    const t = this.transaction();
    const wallet = this.walletChanged() && {
      walletId: this.walletId() || null,
    };
    this.saved.emit({
      transaction: t,
      // A rule records both fields as chosen; a single edit sends only what changed.
      change: this.applyToAll()
        ? {
            category: this.category(),
            isTransfer: this.isTransfer(),
            ...wallet,
          }
        : {
            ...(this.category() !== t.category && {
              category: this.category(),
            }),
            ...(this.isTransfer() !== t.isTransfer && {
              isTransfer: this.isTransfer(),
            }),
            ...wallet,
          },
      applyToAll: this.applyToAll(),
    });
  }
}
