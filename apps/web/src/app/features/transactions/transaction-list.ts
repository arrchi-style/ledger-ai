import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CATEGORIES, SOURCES } from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../shared/money.pipe';
import { DayGroup } from './transactions.utils';

@Component({
  selector: 'la-transaction-list',
  imports: [MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (group of days(); track group.day) {
      <section>
        <h3>{{ dayLabel(group.day) }}</h3>
        <ul>
          <!-- track by a stable id: re-fetched data keeps DOM nodes, sorting never mixes rows -->
          @for (t of group.transactions; track t.id) {
            <li [class.transfer]="t.isTransfer" [class.income]="t.amountUahMinor > 0 && !t.isTransfer">
              <span class="icon" aria-hidden="true">{{ categories[t.category].icon }}</span>
              <span class="main">
                <span class="description">{{ t.description }}</span>
                <span class="meta">{{ sources[t.source].label }} · {{ categories[t.category].label }}</span>
              </span>
              <span class="amounts">
                <span class="uah">{{ t.amountUahMinor | money }}</span>
                @if (t.amount.currency !== 'UAH') {
                  <span class="original">{{ t.amount.amountMinor | money: t.amount.currency }}</span>
                }
              </span>
            </li>
          }
        </ul>
      </section>
    } @empty {
      <p class="empty">No transactions match the filter.</p>
    }
  `,
  styles: `
    :host { display: grid; gap: 1.25rem; }
    h3 { margin: 0 0 0.4rem; font-size: 0.8rem; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
    ul { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 0.75rem; background: var(--surface); }
    li { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 0.75rem; padding: 0.7rem 0.9rem; }
    li + li { border-top: 1px solid var(--line); }
    .icon { font-size: 1.25rem; }
    .main { display: grid; min-width: 0; }
    .description { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { font-size: 0.78rem; color: var(--muted); }
    .amounts { display: grid; justify-items: end; font-variant-numeric: tabular-nums; }
    .original { font-size: 0.75rem; color: var(--muted); }
    .income .uah { color: var(--positive); }
    .transfer { opacity: 0.55; }
    .empty { color: var(--muted); text-align: center; padding: 2rem 0; }
  `,
})
export class TransactionList {
  readonly days = input.required<readonly DayGroup[]>();

  protected readonly categories = CATEGORIES;
  protected readonly sources = SOURCES;

  private readonly dayFormat = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  protected dayLabel(day: string): string {
    return this.dayFormat.format(new Date(`${day}T00:00:00Z`));
  }
}
