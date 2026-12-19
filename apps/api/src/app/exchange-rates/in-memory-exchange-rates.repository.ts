import { DayRates, ExchangeRatesRepository } from './exchange-rates.repository';
import type { IsoDate } from './uah';

/** For unit tests. */
export class InMemoryExchangeRatesRepository extends ExchangeRatesRepository {
  readonly days = new Map<IsoDate, DayRates>();

  async findDays(days: readonly IsoDate[]) {
    const found = new Map<IsoDate, DayRates>();
    for (const day of days) {
      const rates = this.days.get(day);
      if (rates) found.set(day, rates);
    }
    return found;
  }

  async saveDay(day: IsoDate, rates: DayRates) {
    if (!this.days.has(day)) this.days.set(day, new Map(rates));
  }
}
