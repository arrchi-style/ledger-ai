import { DayRates } from '../exchange-rates.repository';
import { RateSource, RateSourceError } from '../rate-source';

/** Answers from a table instead of the network and records which days were asked for. */
export class FakeRateSource extends RateSource {
  readonly asked: string[] = [];
  failing = false;

  /** `everyDay`: rates for any day not in `days` (handy when the dates do not matter). */
  constructor(
    private readonly days: Record<string, Record<string, string>> = {},
    private readonly everyDay: Record<string, string> = {},
  ) {
    super();
  }

  async fetchDay(day: string): Promise<DayRates> {
    this.asked.push(day);
    if (this.failing) throw new RateSourceError('down');
    return new Map(Object.entries(this.days[day] ?? this.everyDay));
  }
}
