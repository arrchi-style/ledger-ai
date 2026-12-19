import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Money } from '@ledger-ai/shared/models';
import { DayRates, ExchangeRatesRepository } from './exchange-rates.repository';
import { RateSource, RateSourceError } from './rate-source';
import { bookingDay, IsoDate, toUahMinor } from './uah';

/**
 * NBU publishes no crypto rates. Dollar stablecoins are valued as 1 USD: the market price
 * stays within a fraction of a percent of that, far below what matters for a spending summary.
 */
const PRICED_AS: Readonly<Record<string, string>> = {
  USDT: 'USD',
  USDC: 'USD',
};

/** At most this many days are requested from NBU at once: polite to a public API. */
const CONCURRENT_FETCHES = 4;

export interface ToConvert {
  readonly bookedAt: string;
  readonly amount: Money;
}

export type UahConversion =
  | { readonly ok: true; readonly amountUahMinor: number }
  | { readonly ok: false; readonly reason: string };

/**
 * UAH amounts at the official NBU rate of each transaction's booking day (Kyiv date).
 * The day's rate, not today's: $100 spent in March stays the same number of hryvnias forever.
 *
 * Rates come from the cache table first; only days never seen are fetched, all currencies of a
 * day in one request. A day NBU has not published yet (today before the rate is set) is not
 * cached, so the next import asks again.
 */
@Injectable()
export class ExchangeRatesService {
  constructor(
    private readonly repository: ExchangeRatesRepository,
    private readonly source: RateSource,
  ) {}

  /**
   * One result per item, in the same order. A row that cannot be priced (a currency NBU does not
   * quote, a day with no rate yet) is a per-row failure; NBU being down fails the whole call
   * with 503, so an import never goes in half-converted.
   */
  async toUah(items: readonly ToConvert[]): Promise<UahConversion[]> {
    const days = [
      ...new Set(
        items
          .filter((i) => i.amount.currency !== 'UAH')
          .map((i) => bookingDay(i.bookedAt)),
      ),
    ];
    const rates = await this.ratesFor(days);

    return items.map(({ bookedAt, amount }) => {
      if (amount.currency === 'UAH')
        return { ok: true, amountUahMinor: amount.amountMinor };
      const day = bookingDay(bookedAt);
      const dayRates = rates.get(day);
      if (!dayRates)
        return { ok: false, reason: `no NBU rate published for ${day} yet` };
      const code = PRICED_AS[amount.currency] ?? amount.currency;
      const rate = dayRates.get(code);
      if (!rate)
        return { ok: false, reason: `NBU has no rate for ${amount.currency}` };
      return { ok: true, amountUahMinor: toUahMinor(amount.amountMinor, rate) };
    });
  }

  private async ratesFor(
    days: readonly IsoDate[],
  ): Promise<Map<IsoDate, DayRates>> {
    const rates = await this.repository.findDays(days);
    const missing = days.filter((d) => !rates.has(d));

    // A small worker pool: a year-long statement is ~365 days to fetch on the first import.
    const queue = [...missing];
    const worker = async () => {
      for (let day = queue.shift(); day; day = queue.shift()) {
        const fetched = await this.fetchDay(day);
        if (fetched.size === 0) continue; // not published: do not cache
        await this.repository.saveDay(day, fetched);
        rates.set(day, fetched);
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(CONCURRENT_FETCHES, queue.length) },
        worker,
      ),
    );
    return rates;
  }

  private async fetchDay(day: IsoDate): Promise<DayRates> {
    try {
      return await this.source.fetchDay(day);
    } catch (error) {
      if (error instanceof RateSourceError)
        throw new ServiceUnavailableException(
          'NBU exchange rates are unavailable right now, try again later',
        );
      throw error;
    }
  }
}
