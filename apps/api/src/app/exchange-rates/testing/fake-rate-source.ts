import { DayRates } from '../exchange-rates.repository';
import { RateSource, RateSourceError } from '../rate-source';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Answers from a table instead of the network and records what was asked for. */
export class FakeRateSource extends RateSource {
  /** Days asked for one by one. */
  readonly asked: string[] = [];
  /** [from, to] of each range request. */
  readonly rangesAsked: [string, string][] = [];
  /** Both endpoints fail. */
  failing = false;
  /** Only the range endpoint fails. */
  failingRange = false;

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
    return this.ratesOf(day);
  }

  async fetchRange(from: string, to: string): Promise<Map<string, DayRates>> {
    this.rangesAsked.push([from, to]);
    if (this.failing || this.failingRange) throw new RateSourceError('down');
    const result = new Map<string, DayRates>();
    for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS) {
      const day = new Date(t).toISOString().slice(0, 10);
      const rates = this.ratesOf(day);
      if (rates.size > 0) result.set(day, rates);
    }
    return result;
  }

  private ratesOf(day: string): DayRates {
    return new Map(Object.entries(this.days[day] ?? this.everyDay));
  }
}
