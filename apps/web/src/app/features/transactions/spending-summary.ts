import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CATEGORIES } from '@ledger-ai/shared/models';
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
          <span class="name">{{ categories[item.category].icon }} {{ categories[item.category].label }}</span>
          <span class="value">{{ item.totalUahMinor | money }}</span>
          <span class="bar" [style.width.%]="item.share * 100"></span>
        </li>
      } @empty {
        <li class="empty">No spending for this filter.</li>
      }
    </ul>
  `,
  styles: `
    :host { display: grid; gap: 1rem; }
    .total { display: grid; gap: 0.15rem; }
    .label { font-size: 0.8rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
    strong { font-size: 1.9rem; font-variant-numeric: tabular-nums; }
    .hint { font-size: 0.75rem; color: var(--muted); }
    .bars { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
    li { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 1rem; font-size: 0.9rem; }
    .value { font-variant-numeric: tabular-nums; }
    .bar { grid-column: 1 / -1; height: 0.4rem; border-radius: 999px; background: var(--accent); min-width: 2px; }
    .empty { color: var(--muted); }
  `,
})
export class SpendingSummary {
  readonly totalUahMinor = input.required<number>();
  readonly byCategory = input.required<readonly CategorySpending[]>();

  protected readonly categories = CATEGORIES;
}
