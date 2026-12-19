import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';
import { CATEGORIES, MonthKey, MonthSpent } from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../shared/money.pipe';
import { CategorySpending } from './transactions.utils';

@Component({
  selector: 'la-spending-summary',
  imports: [MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="total">
      <span class="label">Spent</span>
      <strong>{{ totalUahMinor() | money }}</strong>
      <span class="hint">own transfers and income excluded</span>
    </div>

    <ul class="bars">
      @for (item of byCategory(); track item.category) {
        <li>
          <span class="name"
            >{{ categories[item.category].icon }}
            {{ categories[item.category].label }}</span
          >
          <span class="value">{{ item.totalUahMinor | money }}</span>
          <span class="bar" [style.width.%]="item.share * 100"></span>
        </li>
      } @empty {
        <li class="empty">No spending for this filter.</li>
      }
    </ul>

    @if (byMonth().length > 1) {
      <section class="months" aria-label="Spending per month">
        <div class="months-head">
          <span class="label">Per month</span>
          <span class="hint">average {{ averagePerMonth() | money }}</span>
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
    li {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 0.25rem 1rem;
      font-size: 0.9rem;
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

  private readonly monthFormat = new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  protected monthLabel(month: MonthKey): string {
    return this.monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  }

  protected readonly categories = CATEGORIES;
}
