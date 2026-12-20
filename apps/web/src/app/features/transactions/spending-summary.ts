import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import {
  CATEGORIES,
  CategoryId,
  MonthKey,
  MonthSpent,
} from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../shared/money.pipe';
import { CategorySpending } from './transactions.utils';
import { CATEGORY_LABELS } from '../../shared/labels';
import { intlLocale } from '../../shared/intl-locale';

@Component({
  selector: 'la-spending-summary',
  imports: [MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="total">
      <span class="label" i18n>Spent</span>
      <strong>{{ totalUahMinor() | money }}</strong>
      <span class="hint" i18n>own transfers and income excluded</span>
    </div>

    <ul class="bars" aria-label="Spending by category" i18n-aria-label>
      @for (item of byCategory(); track item.category) {
        <li>
          <!-- a row is a shortcut for the category filter: click again to clear it -->
          <button
            type="button"
            class="row"
            [class.active]="item.category === activeCategory()"
            [attr.aria-pressed]="item.category === activeCategory()"
            (click)="toggle(item.category)"
          >
            <span class="name"
              >{{ categories[item.category].icon }}
              {{ categoryLabels[item.category] }}</span
            >
            <span class="value">{{ item.totalUahMinor | money }}</span>
            <span class="bar" [style.width.%]="item.share * 100"></span>
          </button>
        </li>
      } @empty {
        <li class="empty" i18n>No spending for this filter.</li>
      }
    </ul>

    @if (byMonth().length > 1) {
      <section class="months" aria-label="Spending per month" i18n-aria-label>
        <div class="months-head">
          <span class="label" i18n>Per month</span>
          <span class="hint" i18n>average {{ averagePerMonth() | money }}</span>
        </div>
        <ul class="bars">
          @for (m of byMonth(); track m.month) {
            <li>
              <span class="name">{{ monthLabel(m.month) }}</span>
              <span class="value">{{ m.spentUahMinor | money }}</span>
              <span
                class="bar month-bar"
                [style.width.%]="(m.spentUahMinor / maxPerMonth()) * 100"
              ></span>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    .total {
      display: grid;
      gap: 0.15rem;
    }
    .label {
      font-size: 0.8rem;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    strong {
      font-size: 1.9rem;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--muted);
    }
    .bars {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.6rem;
    }
    li,
    .row {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 0.25rem 1rem;
      font-size: 0.9rem;
    }
    .row {
      width: 100%;
      margin: -0.3rem -0.4rem;
      padding: 0.3rem 0.4rem;
      box-sizing: content-box;
      border: 0;
      border-radius: 0.4rem;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .row:hover,
    .row.active {
      background: var(--line);
    }
    .row:focus-visible {
      outline: 2px solid var(--accent);
    }
    .value {
      font-variant-numeric: tabular-nums;
    }
    .bar {
      grid-column: 1 / -1;
      height: 0.4rem;
      border-radius: 999px;
      background: var(--accent);
      min-width: 2px;
    }
    .empty {
      color: var(--muted);
    }
    .months {
      display: grid;
      gap: 0.6rem;
      padding-top: 1rem;
      border-top: 1px solid var(--line);
    }
    .months-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .month-bar {
      background: var(--muted);
    }
  `,
})
export class SpendingSummary {
  readonly totalUahMinor = input.required<number>();
  readonly byCategory = input.required<readonly CategorySpending[]>();
  /** Every month of the period, oldest first; a single month shows no breakdown. */
  readonly byMonth = input<readonly MonthSpent[]>([]);
  /** The category filter in force, so its row shows as pressed. */
  readonly activeCategory = input<CategoryId | 'all'>('all');
  /** The category to filter by, or 'all' when the active one is clicked again. */
  readonly categoryToggle = output<CategoryId | 'all'>();

  protected toggle(category: CategoryId): void {
    this.categoryToggle.emit(
      category === this.activeCategory() ? 'all' : category,
    );
  }

  /** Over the months of the period, empty ones included. */
  protected readonly averagePerMonth = computed(() => {
    const months = this.byMonth();
    const sum = months.reduce((s, m) => s + m.spentUahMinor, 0);
    return months.length ? Math.round(sum / months.length) : 0;
  });
  /** The longest bar is full width; never 0, so empty months divide safely. */
  protected readonly maxPerMonth = computed(() =>
    Math.max(1, ...this.byMonth().map((m) => m.spentUahMinor)),
  );

  private readonly monthFormat = new Intl.DateTimeFormat(intlLocale(), {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  protected monthLabel(month: MonthKey): string {
    return this.monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  }

  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
}
