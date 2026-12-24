import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  CATEGORIES,
  CATEGORY_IDS,
  CategoryId,
  DisplayCurrency,
  MonthKey,
  Period,
  singleMonth,
  SOURCE_IDS,
  SOURCES,
  SourceId,
  monthKeyIn,
  TransactionFilter,
  type Wallet,
  yearPeriod,
} from '@ledger-ai/shared/models';
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../../shared/labels';
import { intlLocale } from '../../../shared/intl-locale';
import { TimeZoneService } from '../../../core/time-zone/time-zone.service';

/** Symbol and code: the symbol is quick to scan, the code is what a screen reader can say. */
const DISPLAY_CURRENCY_OPTIONS: readonly {
  id: DisplayCurrency;
  label: string;
}[] = [
  { id: 'UAH', label: '₴ UAH' },
  { id: 'USD', label: '$ USD' },
];

export type PeriodMode = 'month' | 'year' | 'custom' | 'all';

const PERIOD_MODES: readonly { id: PeriodMode; label: string }[] = [
  { id: 'month', label: $localize`:Period preset:Month` },
  { id: 'year', label: $localize`:Period preset:Year` },
  { id: 'custom', label: $localize`Custom range` },
  { id: 'all', label: $localize`All time` },
];

/** Which preset a period is, to show the right controls for it. */
export function modeOf(period: Period | null): PeriodMode {
  if (!period) return 'all';
  if (period.from === period.to) return 'month';
  const year = period.from.slice(0, 4);
  if (period.from === `${year}-01` && period.to === `${year}-12`) return 'year';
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
  /** Chips to narrow the rows to some cards; none while the user has no wallet. */
  readonly wallets = input<readonly Wallet[]>([]);

  readonly filterChange = output<Partial<TransactionFilter>>();
  private readonly timeZone = inject(TimeZoneService);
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
  protected readonly from = computed(() => this.filter().period?.from);
  protected readonly to = computed(() => this.filter().period?.to);

  protected readonly sourceIds = SOURCE_IDS;
  protected readonly sources = SOURCES;
  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly categoryIds = CATEGORY_IDS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  /** The year is in its own dropdown next to it, so the month goes alone. */
  private readonly monthFormat = new Intl.DateTimeFormat(intlLocale(), {
    month: 'long',
    timeZone: 'UTC',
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

  protected isWalletSelected(id: string): boolean {
    return this.filter().wallets.includes(id);
  }

  protected toggleWallet(id: string): void {
    const current = this.filter().wallets;
    const wallets = current.includes(id)
      ? current.filter((w) => w !== id)
      : [...current, id];
    this.filterChange.emit({ wallets });
  }

  /** Anything that narrows the rows is set: Reset has something to clear. */
  protected readonly narrowed = computed(() => {
    const f = this.filter();
    return (
      f.sources.length > 0 ||
      f.wallets.length > 0 ||
      f.category !== 'all' ||
      f.query !== ''
    );
  });

  /** A preset picked: a period that fits it, starting from the one on screen. */
  protected choose(mode: PeriodMode): void {
    this.chosenMode.set(mode);
    const current = this.filter().period;
    const latest =
      current?.to ??
      this.months()[0] ??
      monthKeyIn(new Date(), this.timeZone.current());
    const periods: Record<PeriodMode, Period | null> = {
      // A year or a range may end in a month with nothing in it yet.
      month: singleMonth(this.months().find((m) => m <= latest) ?? latest),
      year: yearPeriod(Number(latest.slice(0, 4))),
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

  /** That year's months with data, oldest first: what its Month dropdown offers. */
  protected monthsIn(year: string | undefined): MonthKey[] {
    if (!year) return [];
    return this.months()
      .filter((m) => m.startsWith(`${year}-`))
      .reverse();
  }

  /** Another year picked: the same month in it if that has data, else its latest one. */
  protected pickYear(year: string, keep: MonthKey | undefined): MonthKey {
    const same = `${year}-${keep?.slice(5) ?? '12'}` as MonthKey;
    const inYear = this.monthsIn(year);
    return inYear.includes(same) ? same : (inYear.at(-1) ?? same);
  }

  /**
   * The nearest month with data before (-1) or after (+1) this one, so empty
   * months are skipped; null past either end, which disables the button.
   */
  protected step(month: MonthKey | undefined, by: 1 | -1): MonthKey | null {
    if (!month) return null;
    const newestFirst = this.months();
    const found =
      by < 0
        ? newestFirst.find((m) => m < month)
        : newestFirst.findLast((m) => m > month);
    return found ?? null;
  }

  /** The same for years with data. */
  protected stepYear(year: string | undefined, by: 1 | -1): string | null {
    if (!year) return null;
    const newestFirst = this.years();
    const found =
      by < 0
        ? newestFirst.find((y) => y < year)
        : newestFirst.findLast((y) => y > year);
    return found ?? null;
  }

  protected yearOf(month: MonthKey | undefined): string | undefined {
    return month?.slice(0, 4);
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
