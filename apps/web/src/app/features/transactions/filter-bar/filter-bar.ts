import { Component, computed, input, output, signal } from '@angular/core';
import {
  CATEGORIES,
  CATEGORY_IDS,
  CategoryId,
  DisplayCurrency,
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
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../../shared/labels';
import { intlLocale } from '../../../shared/intl-locale';

/** Symbol and code: the symbol is quick to scan, the code is what a screen reader can say. */
const DISPLAY_CURRENCY_OPTIONS: readonly {
  id: DisplayCurrency;
  label: string;
}[] = [
  { id: 'UAH', label: '₴ UAH' },
  { id: 'USD', label: '$ USD' },
];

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
  templateUrl: './filter-bar.html',
  styleUrl: './filter-bar.scss',
})
export class FilterBar {
  readonly filter = input.required<TransactionFilter>();
  readonly months = input.required<readonly MonthKey[]>();
  readonly suggestions = input<readonly string[]>([]);

  readonly filterChange = output<Partial<TransactionFilter>>();
  readonly resetFilters = output<void>();

  protected readonly periodModes = PERIOD_MODES;
  protected readonly displayCurrencies = DISPLAY_CURRENCY_OPTIONS;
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

  protected chooseCurrency(currency: DisplayCurrency): void {
    if (currency !== this.filter().displayCurrency)
      this.filterChange.emit({ displayCurrency: currency });
  }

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
