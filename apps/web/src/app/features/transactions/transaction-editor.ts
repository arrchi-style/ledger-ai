import {
  ChangeDetectionStrategy,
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
  type Transaction,
} from '@ledger-ai/shared/models';
import type { TransactionEdit } from './transactions.store';
import { CATEGORY_LABELS } from '../../shared/labels';

/**
 * Inline editor for one row: category, "own transfer", and whether to remember it as a rule.
 * Plain signals instead of a FormGroup: three controls, no validation, no async state.
 */
@Component({
  selector: 'la-transaction-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form
      (submit)="$event.preventDefault(); submit()"
      (keydown.escape)="cancelled.emit()"
    >
      <label>
        <span i18n>Category</span>
        <select
          #categorySelect
          (change)="category.set($any($event.target).value)"
        >
          @for (id of categoryIds; track id) {
            <option [value]="id" [selected]="id === category()">
              {{ categories[id].icon }} {{ categoryLabels[id] }}
            </option>
          }
        </select>
      </label>

      <label class="check">
        <input
          type="checkbox"
          [checked]="isTransfer()"
          (change)="isTransfer.set($any($event.target).checked)"
        />
        <span i18n>Own transfer — between my accounts, not spending</span>
      </label>

      <label class="check">
        <input
          type="checkbox"
          [checked]="applyToAll()"
          (change)="applyToAll.set($any($event.target).checked)"
        />
        @if (sameCount() > 1) {
          <span i18n
            >Apply to all {{ sameCount() }} with this description and to future
            imports</span
          >
        } @else {
          <span i18n>Apply to future imports with this description too</span>
        }
      </label>

      <div class="actions">
        <button type="submit" [disabled]="!changed()" i18n>Save</button>
        <button type="button" (click)="cancelled.emit()" i18n>Cancel</button>
      </div>
    </form>
  `,
  styles: `
    form {
      display: grid;
      gap: 0.6rem;
      padding: 0.75rem 0.9rem;
      border-top: 1px dashed var(--line);
      font-size: 0.9rem;
    }
    label {
      display: grid;
      gap: 0.25rem;
    }
    .check {
      display: flex;
      gap: 0.5rem;
      align-items: flex-start;
    }
    select {
      font: inherit;
      padding: 0.35rem;
      max-width: 20rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class TransactionEditor {
  readonly transaction = input.required<Transaction>();
  /** How many transactions share this description, this one included (asked from the server). */
  readonly sameCount = input(1);
  readonly saved = output<TransactionEdit>();
  readonly cancelled = output<void>();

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
  protected readonly applyToAll = signal(false);

  /** A rule is worth saving even when this row already has the values: it catches the others. */
  protected readonly changed = computed(
    () =>
      this.applyToAll() ||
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
    this.saved.emit({
      transaction: t,
      // A rule records both fields as chosen; a single edit sends only what changed.
      change: this.applyToAll()
        ? { category: this.category(), isTransfer: this.isTransfer() }
        : {
            ...(this.category() !== t.category && {
              category: this.category(),
            }),
            ...(this.isTransfer() !== t.isTransfer && {
              isTransfer: this.isTransfer(),
            }),
          },
      applyToAll: this.applyToAll(),
    });
  }
}
