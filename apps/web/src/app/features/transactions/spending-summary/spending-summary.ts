import {
  Component,
  computed,
  input,
  output,
  type TemplateRef,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  CATEGORIES,
  CategoryId,
  DisplayCurrency,
  MonthKey,
  MonthSummary,
} from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../../shared/money.pipe';
import { CategorySpending } from '../transaction-groups';
import { CATEGORY_LABELS } from '../../../shared/labels';
import { intlLocale } from '../../../shared/intl-locale';

@Component({
  selector: 'la-spending-summary',
  templateUrl: './spending-summary.html',
  styleUrl: './spending-summary.scss',
  imports: [MoneyPipe, NgTemplateOutlet],
})
export class SpendingSummary {
  readonly totalMinor = input.required<number>();
  /** The currency of every amount here, as the server summed them. */
  readonly currency = input<DisplayCurrency>('UAH');
  readonly byCategory = input.required<readonly CategorySpending[]>();
  /** Every month of the period, oldest first; a single month shows no breakdown. */
  readonly byMonth = input<readonly MonthSummary[]>([]);
  /** The category filter in force, so its row shows as pressed. */
  readonly activeCategory = input<CategoryId | 'all'>('all');
  /** The category to filter by, or 'all' when the active one is clicked again. */
  readonly categoryToggle = output<CategoryId | 'all'>();
  /**
   * Shown beside the "Other" row (the page puts the AI suggestions button there). A template,
   * so this component stays presentational and knows nothing about AI.
   */
  readonly otherAction = input<TemplateRef<unknown> | null>(null);

  /** Whether "Other" has spending in this period: if not, the action gets a row of its own. */
  protected readonly hasOtherRow = computed(() =>
    this.byCategory().some((item) => item.category === 'other'),
  );

  protected toggle(category: CategoryId): void {
    this.categoryToggle.emit(
      category === this.activeCategory() ? 'all' : category,
    );
  }

  /** Over the months of the period, empty ones included. */
  protected readonly averagePerMonth = computed(() => {
    const months = this.byMonth();
    const sum = months.reduce((s, m) => s + m.spentMinor, 0);
    return months.length ? Math.round(sum / months.length) : 0;
  });
  /** The longest bar or budget line is full width; never 0, so empty months divide safely. */
  protected readonly maxPerMonth = computed(() =>
    Math.max(
      1,
      ...this.byMonth().map((m) => Math.max(m.spentMinor, m.budgetMinor ?? 0)),
    ),
  );
  protected readonly hasBudgets = computed(() =>
    this.byMonth().some((m) => m.budgetMinor !== null),
  );

  protected isOver(m: MonthSummary): boolean {
    return m.budgetMinor !== null && m.spentMinor > m.budgetMinor;
  }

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
