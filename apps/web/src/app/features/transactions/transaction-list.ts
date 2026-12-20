import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
} from '@angular/core';
import { CATEGORIES, Transaction } from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../shared/money.pipe';
import { TransactionEditor } from './transaction-editor';
import type { TransactionEdit } from './transactions.store';
import { DayGroup } from './transactions.utils';
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../shared/labels';
import { intlLocale } from '../../shared/intl-locale';

@Component({
  selector: 'la-transaction-list',
  imports: [MoneyPipe, TransactionEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (group of days(); track group.day) {
      <section>
        <h3>{{ dayLabel(group.day) }}</h3>
        <ul>
          <!-- track by a stable id: re-fetched data keeps DOM nodes, sorting never mixes rows -->
          @for (t of group.transactions; track t.id) {
            <li
              [class.transfer]="t.isTransfer"
              [class.is-returned]="t.returned"
              [class.income]="t.amountUahMinor > 0 && !t.isTransfer"
            >
              <span class="icon" aria-hidden="true">{{
                categories[t.category].icon
              }}</span>
              <span class="main">
                <span class="description">{{ t.description }}</span>
                <span class="meta"
                  >{{ sourceLabels[t.source] }} ·
                  {{ categoryLabels[t.category] }}
                  @if (t.returned) {
                    ·
                    <span
                      class="returned"
                      i18n-title
                      title="The payment came back: counted neither as spending nor as income"
                      i18n
                      >↩ returned</span
                    >
                  } @else if (t.isTransfer) {
                    · <ng-container i18n>own transfer</ng-container>
                  }
                </span>
              </span>
              <span class="amounts">
                @if (t.amount.currency !== 'UAH') {
                  <!-- One currency for every row; the original charge is a tooltip on hover and on
                       keyboard focus, tied to the amount by aria-describedby for screen readers. -->
                  <span
                    class="uah has-original"
                    tabindex="0"
                    [attr.aria-describedby]="'original-' + t.id"
                  >
                    {{ t.amountUahMinor | money }}
                  </span>
                  <span
                    class="original"
                    role="tooltip"
                    [id]="'original-' + t.id"
                  >
                    {{ t.amount.amountMinor | money: t.amount.currency }}
                  </span>
                } @else {
                  <span class="uah">{{ t.amountUahMinor | money }}</span>
                }
              </span>
              @if (editable()) {
                <button
                  type="button"
                  class="edit"
                  [attr.aria-expanded]="editingId() === t.id"
                  [attr.aria-label]="editLabel(t)"
                  (click)="toggle(t)"
                >
                  ✎
                </button>
              }
              @if (editingId() === t.id) {
                <la-transaction-editor
                  class="editor"
                  [transaction]="t"
                  [sameCount]="sameCount() ?? 1"
                  (saved)="close(); edited.emit($event)"
                  (cancelled)="close()"
                />
              }
            </li>
          }
        </ul>
      </section>
    } @empty {
      <p class="empty" i18n>No transactions match the filter.</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1.25rem;
    }
    h3 {
      margin: 0 0 0.4rem;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--line);
      border-radius: 0.75rem;
      background: var(--surface);
    }
    li {
      display: grid;
      grid-template-columns: auto 1fr auto auto;
      align-items: center;
      gap: 0.75rem;
      padding: 0.7rem 0.9rem;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    .icon {
      font-size: 1.25rem;
    }
    .edit {
      border: 0;
      background: none;
      color: var(--muted);
      cursor: pointer;
      padding: 0.25rem 0.4rem;
      border-radius: 0.3rem;
    }
    .edit:hover,
    .edit[aria-expanded='true'] {
      color: var(--ink);
      background: var(--line);
    }
    .editor {
      grid-column: 1 / -1;
      margin: 0 -0.9rem -0.7rem;
    }
    .main {
      display: grid;
      min-width: 0;
    }
    .description {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta {
      font-size: 0.78rem;
      color: var(--muted);
    }
    .amounts {
      position: relative;
      display: grid;
      justify-items: end;
      font-variant-numeric: tabular-nums;
    }
    .has-original {
      cursor: help;
      border-bottom: 1px dotted var(--muted);
    }
    .has-original:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
      border-radius: 0.2rem;
    }
    .original {
      position: absolute;
      bottom: calc(100% + 0.35rem);
      right: 0;
      z-index: 1;
      padding: 0.25rem 0.5rem;
      border-radius: 0.4rem;
      background: var(--ink);
      color: var(--surface);
      font-size: 0.8rem;
      white-space: nowrap;
      opacity: 0;
      pointer-events: none;
      transition: opacity 120ms;
    }
    .has-original:hover + .original,
    .has-original:focus-visible + .original {
      opacity: 1;
    }
    /* Touch screens have no hover: show the original as a small line under the amount. */
    @media (hover: none) {
      .has-original {
        border-bottom: 0;
      }
      .original {
        position: static;
        opacity: 1;
        padding: 0;
        background: none;
        color: var(--muted);
        font-size: 0.75rem;
      }
    }
    .income .uah {
      color: var(--positive);
    }
    .transfer {
      opacity: 0.55;
    }
    /* The money came back: the amount is crossed out, it counts nowhere. */
    .is-returned .amounts {
      text-decoration: line-through;
    }
    .empty {
      color: var(--muted);
      text-align: center;
      padding: 2rem 0;
    }
  `,
})
export class TransactionList {
  readonly days = input.required<readonly DayGroup[]>();
  /** False for the read-only demo: no edit buttons. */
  readonly editable = input(false);
  /** Rows with the open editor's description, for "apply to all N"; null while counting. */
  readonly sameCount = input<number | null>(null);
  /** The description of the row whose editor opened, or null when it closed. */
  readonly editing = output<string | null>();
  readonly edited = output<TransactionEdit>();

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

  protected editLabel(t: Transaction): string {
    return $localize`Edit ${t.description}:description:`;
  }

  protected toggle(t: Transaction): void {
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
