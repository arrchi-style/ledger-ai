import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
  CATEGORIES,
  CATEGORY_IDS,
  CategoryId,
  MonthKey,
  SOURCE_IDS,
  SOURCES,
  SourceId,
  TransactionFilter,
} from '@ledger-ai/shared/models';

@Component({
  selector: 'la-filter-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="row">
      <label class="field">
        <span>Month</span>
        <select
          [value]="filter().month ?? ''"
          (change)="filterChange.emit({ month: asMonth($event) })"
        >
          @for (month of months(); track month) {
            <option [value]="month">{{ monthLabel(month) }}</option>
          }
        </select>
      </label>

      <label class="field">
        <span>Category</span>
        <select
          [value]="filter().category"
          (change)="filterChange.emit({ category: asCategory($event) })"
        >
          <option value="all">All categories</option>
          @for (id of categoryIds; track id) {
            <option [value]="id">{{ categories[id].icon }} {{ categories[id].label }}</option>
          }
        </select>
      </label>

      <label class="field grow">
        <span>Search</span>
        <input
          type="search"
          placeholder="Merchant or description"
          list="merchant-suggestions"
          autocomplete="off"
          [value]="filter().query"
          (input)="filterChange.emit({ query: asText($event) })"
        />
        <datalist id="merchant-suggestions">
          @for (name of suggestions(); track name) {
            <option [value]="name"></option>
          }
        </datalist>
      </label>
    </div>

    <div class="chips" role="group" aria-label="Sources">
      @for (id of sourceIds; track id) {
        <button
          type="button"
          class="chip"
          [class.active]="isSelected(id)"
          [attr.aria-pressed]="isSelected(id)"
          (click)="toggleSource(id)"
        >
          {{ sources[id].label }}
        </button>
      }
      @if (filter().sources.length || filter().category !== 'all' || filter().query) {
        <button type="button" class="chip reset" (click)="resetFilters.emit()">Reset</button>
      }
    </div>
  `,
  styles: `
    :host { display: grid; gap: 0.75rem; }
    .row { display: flex; flex-wrap: wrap; gap: 0.75rem; }
    .field { display: grid; gap: 0.25rem; font-size: 0.8rem; color: var(--muted); flex: 1 1 9rem; min-width: 0; }
    .field > select, .field > input { width: 100%; }
    .field.grow { flex: 1 1 100%; }
    @media (min-width: 640px) { .field.grow { flex-basis: 14rem; } }
    select, input {
      font: inherit; font-size: 0.95rem; color: var(--ink);
      padding: 0.5rem 0.6rem; border: 1px solid var(--line); border-radius: 0.5rem; background: var(--surface);
    }
    .chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .chip {
      font: inherit; font-size: 0.85rem; cursor: pointer;
      padding: 0.35rem 0.8rem; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink);
    }
    .chip.active { background: var(--accent); border-color: var(--accent); color: #fff; }
    .chip.reset { border-style: dashed; color: var(--muted); }
  `,
})
export class FilterBar {
  readonly filter = input.required<TransactionFilter>();
  readonly months = input.required<readonly MonthKey[]>();
  readonly suggestions = input<readonly string[]>([]);

  readonly filterChange = output<Partial<TransactionFilter>>();
  readonly resetFilters = output<void>();

  protected readonly sourceIds = SOURCE_IDS;
  protected readonly sources = SOURCES;
  protected readonly categoryIds = CATEGORY_IDS;
  protected readonly categories = CATEGORIES;

  private readonly monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

  protected isSelected(source: SourceId): boolean {
    return this.filter().sources.includes(source);
  }

  protected toggleSource(source: SourceId): void {
    const current = this.filter().sources;
    const sources = current.includes(source)
      ? current.filter((s) => s !== source)
      : [...current, source];
    this.filterChange.emit({ sources });
  }

  protected monthLabel(month: MonthKey): string {
    return this.monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  }

  protected asMonth(event: Event): MonthKey {
    return (event.target as HTMLSelectElement).value as MonthKey;
  }

  protected asCategory(event: Event): CategoryId | 'all' {
    return (event.target as HTMLSelectElement).value as CategoryId | 'all';
  }

  protected asText(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
