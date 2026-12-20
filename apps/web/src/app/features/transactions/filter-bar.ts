import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import {
  CATEGORIES,
  CATEGORY_IDS,
  CategoryId,
  last12Months,
  MonthKey,
  Period,
  singleMonth,
  SOURCE_IDS,
  SOURCES,
  SourceId,
  toMonthKey,
  TransactionFilter,
  yearPeriod,
} from '@ledger-ai/shared/models';
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../shared/labels';
import { intlLocale } from '../../shared/intl-locale';

export type PeriodMode = 'month' | 'year' | 'last12' | 'custom' | 'all';

const PERIOD_MODES: readonly { id: PeriodMode; label: string }[] = [
  { id: 'month', label: $localize`:Period preset:Month` },
  { id: 'year', label: $localize`:Period preset:Year` },
  { id: 'last12', label: $localize`Last 12 months` },
  { id: 'custom', label: $localize`Custom range` },
  { id: 'all', label: $localize`All time` },
];

const thisMonth = (): MonthKey => toMonthKey(new Date().toISOString());

/** Which preset a period is, to show the right controls for it. */
export function modeOf(period: Period | null): PeriodMode {
  if (!period) return 'all';
  if (period.from === period.to) return 'month';
  const year = period.from.slice(0, 4);
  // Checked before last12: in December the last 12 months are exactly this year.
  if (period.from === `${year}-01` && period.to === `${year}-12`) return 'year';
  const recent = last12Months(thisMonth());
  if (period.from === recent.from && period.to === recent.to) return 'last12';
  return 'custom';
}

@Component({
  selector: 'la-filter-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="row">
      <label class="field">
        <span i18n>Period</span>
        <select (change)="choose(asMode($event))">
          @for (m of periodModes; track m.id) {
            <option [value]="m.id" [selected]="m.id === mode()">
              {{ m.label }}
            </option>
          }
        </select>
      </label>

      @switch (mode()) {
        @case ('month') {
          <label class="field">
            <span i18n="Field label: one month">Month</span>
            <select (change)="emitPeriod(singleMonth(asMonth($event)))">
              @for (month of months(); track month) {
                <option
                  [value]="month"
                  [selected]="month === filter().period?.to"
                >
                  {{ monthLabel(month) }}
                </option>
              }
            </select>
          </label>
        }
        @case ('year') {
          <label class="field">
            <span i18n="Field label: one year">Year</span>
            <select (change)="emitPeriod(yearPeriod(+asText($event)))">
              @for (year of years(); track year) {
                <option
                  [value]="year"
                  [selected]="year === filter().period?.to?.slice(0, 4)"
                >
                  {{ year }}
                </option>
              }
            </select>
          </label>
        }
        @case ('custom') {
          <label class="field">
            <span i18n="First month of a range">From</span>
            <select (change)="setFrom(asMonth($event))">
              @for (month of oldestFirst(); track month) {
                <option
                  [value]="month"
                  [selected]="month === filter().period?.from"
                >
                  {{ monthLabel(month) }}
                </option>
              }
            </select>
          </label>
          <label class="field">
            <span i18n="Last month of a range">To</span>
            <select (change)="setTo(asMonth($event))">
              @for (month of oldestFirst(); track month) {
                <option
                  [value]="month"
                  [selected]="month === filter().period?.to"
                  [disabled]="month < (filter().period?.from ?? '')"
                >
                  {{ monthLabel(month) }}
                </option>
              }
            </select>
          </label>
        }
      }

      <label class="field">
        <span i18n>Category</span>
        <select
          [value]="filter().category"
          (change)="filterChange.emit({ category: asCategory($event) })"
        >
          <option value="all" i18n>All categories</option>
          @for (id of categoryIds; track id) {
            <option [value]="id">
              {{ categories[id].icon }} {{ categoryLabels[id] }}
            </option>
          }
        </select>
      </label>

      <label class="field grow">
        <span i18n>Search</span>
        <input
          type="search"
          placeholder="Merchant or description"
          i18n-placeholder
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

    <div class="chips" role="group" aria-label="Sources" i18n-aria-label>
      @for (id of sourceIds; track id) {
        <button
          type="button"
          class="chip"
          [class.active]="isSelected(id)"
          [attr.aria-pressed]="isSelected(id)"
          (click)="toggleSource(id)"
        >
          {{ sourceLabels[id] }}
        </button>
      }
      @if (
        filter().sources.length || filter().category !== 'all' || filter().query
      ) {
        <button
          type="button"
          class="chip reset"
          (click)="resetFilters.emit()"
          i18n
        >
          Reset
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .field {
      display: grid;
      gap: 0.25rem;
      font-size: 0.8rem;
      color: var(--muted);
      flex: 1 1 9rem;
      min-width: 0;
    }
    .field > select,
    .field > input {
      width: 100%;
    }
    .field.grow {
      flex: 1 1 100%;
    }
    @media (min-width: 640px) {
      .field.grow {
        flex-basis: 14rem;
      }
    }
    select,
    input {
      font: inherit;
      font-size: 0.95rem;
      color: var(--ink);
      padding: 0.5rem 0.6rem;
      border: 1px solid var(--line);
      border-radius: 0.5rem;
      background: var(--surface);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .chip {
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
      padding: 0.35rem 0.8rem;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: var(--surface);
      color: var(--ink);
    }
    .chip.active {
      background: var(--accent);
      border-color: var(--accent);
      color: #fff;
    }
    .chip.reset {
      border-style: dashed;
      color: var(--muted);
    }
  `,
})
export class FilterBar {
  readonly filter = input.required<TransactionFilter>();
  readonly months = input.required<readonly MonthKey[]>();
  readonly suggestions = input<readonly string[]>([]);

  readonly filterChange = output<Partial<TransactionFilter>>();
  readonly resetFilters = output<void>();

  protected readonly periodModes = PERIOD_MODES;
  protected readonly singleMonth = singleMonth;
  protected readonly yearPeriod = yearPeriod;
  /** The preset picked here; until then, the one the current period is. */
  private readonly chosenMode = signal<PeriodMode | null>(null);
  protected readonly mode = computed(
    () => this.chosenMode() ?? modeOf(this.filter().period),
  );
  /** Years that have data, newest first. */
  protected readonly years = computed(() => [
    ...new Set(this.months().map((m) => m.slice(0, 4))),
  ]);
  protected readonly oldestFirst = computed(() => [...this.months()].reverse());

  protected readonly sourceIds = SOURCE_IDS;
  protected readonly sources = SOURCES;
  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly categoryIds = CATEGORY_IDS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  private readonly monthFormat = new Intl.DateTimeFormat(intlLocale(), {
    month: 'long',
    year: 'numeric',
  });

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

  /** A preset picked: a period that fits it, starting from the one on screen. */
  protected choose(mode: PeriodMode): void {
    this.chosenMode.set(mode);
    const current = this.filter().period;
    const latest = current?.to ?? this.months()[0] ?? thisMonth();
    const periods: Record<PeriodMode, Period | null> = {
      month: singleMonth(latest),
      year: yearPeriod(Number(latest.slice(0, 4))),
      last12: last12Months(thisMonth()),
      // Custom starts from what is shown, or from all the months there are.
      custom: current ?? {
        from: this.months().at(-1) ?? latest,
        to: this.months()[0] ?? latest,
      },
      all: null,
    };
    this.emitPeriod(periods[mode]);
  }

  protected emitPeriod(period: Period | null): void {
    this.filterChange.emit({ period });
  }

  /** The other end follows when the range would turn inside out. */
  protected setFrom(from: MonthKey): void {
    const to = this.filter().period?.to ?? from;
    this.emitPeriod({ from, to: to < from ? from : to });
  }

  protected setTo(to: MonthKey): void {
    const from = this.filter().period?.from ?? to;
    this.emitPeriod({ from: from > to ? to : from, to });
  }

  protected asMode(event: Event): PeriodMode {
    return (event.target as HTMLSelectElement).value as PeriodMode;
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
