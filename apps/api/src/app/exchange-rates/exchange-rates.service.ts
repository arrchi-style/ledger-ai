import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { apiErrorBody, type Money } from '@ledger-ai/shared/models';
import { DayRates, ExchangeRatesRepository } from './exchange-rates.repository';
import { RateSource, RateSourceError } from './rate-source';
import { pricedAs } from './priced-as';
import { bookingDay, IsoDate, toUahMinor } from './uah';

/** At most this many single days are requested from NBU at once: polite to a public API. */
const CONCURRENT_FETCHES = 4;
/** From this many missing days on, one range request replaces the day-by-day ones. */
const RANGE_FROM_DAYS = 4;
/** Longest span one range request covers: a year of every currency is ~16 000 entries, ~3 s. */
const RANGE_MAX_DAYS = 366;

/** How far back a manual entry looks for a rate when its day has none yet. */
const LOOKBACK_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayBefore = (day: IsoDate, n: number): IsoDate =>
  new Date(Date.parse(day) - n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: IsoDate, to: IsoDate) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/**
 * Sorted missing days → [from, to] spans of at most RANGE_MAX_DAYS. A gap of a year between
 * two statements' days does not become one huge request: a new span starts past the limit.
 */
function spans(sortedDays: readonly IsoDate[]): [IsoDate, IsoDate][] {
  const result: [IsoDate, IsoDate][] = [];
  for (const day of sortedDays) {
    const last = result.at(-1);
    if (last && daysBetween(last[0], day) < RANGE_MAX_DAYS) last[1] = day;
    else result.push([day, day]);
  }
  return result;
}

export interface ToConvert {
  readonly bookedAt: string;
  readonly amount: Money;
}

export type UahConversion =
  | { readonly ok: true; readonly amountUahMinor: number }
  | {
      readonly ok: false;
      /** A line error code: the import shows it next to the row's line. */
      readonly code: 'nbu-rate-not-published' | 'nbu-no-rate';
      readonly params: { readonly day: string } | { readonly currency: string };
    };

/**
 * UAH amounts at the official NBU rate of each transaction's booking day (Kyiv date).
 * The day's rate, not today's: $100 spent in March stays the same number of hryvnias forever.
 *
 * Rates come from the cache table first; only days never seen are fetched. Many missing days (a
 * year-long statement on an empty cache) come in one range request, ~3 s instead of ~365 daily
 * requests; a few come day by day, all currencies of a day per request. A day NBU has not
 * published yet (today before the rate is set) is not cached, so the next import asks again.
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
        return { ok: false, code: 'nbu-rate-not-published', params: { day } };
      const code = pricedAs(amount.currency);
      const rate = dayRates.get(code);
      if (!rate)
        return {
          ok: false,
          code: 'nbu-no-rate',
          params: { currency: amount.currency },
        };
      return { ok: true, amountUahMinor: toUahMinor(amount.amountMinor, rate) };
    });
  }

  /**
   * One amount at the rate of its booking day, or of the latest day before it with a rate (at
   * most LOOKBACK_DAYS back): for a manual entry, where "no rate yet for today" is no reason to
   * refuse it. A statement import uses toUah: there each row must have its own day's rate.
   */
  async toUahAtLatest(item: ToConvert): Promise<UahConversion> {
    const { amount } = item;
    if (amount.currency === 'UAH')
      return { ok: true, amountUahMinor: amount.amountMinor };
    const day = bookingDay(item.bookedAt);
    const days = Array.from({ length: LOOKBACK_DAYS + 1 }, (_, n) =>
      dayBefore(day, n),
    );
    const rates = await this.ratesFor(days);
    const dayRates = days.map((d) => rates.get(d)).find((r) => r);
    if (!dayRates)
      return { ok: false, code: 'nbu-rate-not-published', params: { day } };
    const rate = dayRates.get(pricedAs(amount.currency));
    if (!rate)
      return {
        ok: false,
        code: 'nbu-no-rate',
        params: { currency: amount.currency },
      };
    return { ok: true, amountUahMinor: toUahMinor(amount.amountMinor, rate) };
  }

  /**
   * Makes sure the cache holds these days, fetching the missing ones: what a query that joins
   * the rate table (the feed in dollars) needs first. NBU down → 503, as for an import.
   */
  async ensureDays(days: readonly IsoDate[]): Promise<void> {
    await this.ratesFor(days);
  }

  /**
   * Fills the cache ahead of time, so imports and the $ feed never wait for NBU (or fail when it
   * is down): every missing day from `from` to `to`, oldest first, at most `maxDays` per call,
   * in range requests only. Run daily by the cron; a long history fills over a few runs.
   * Returns how many days were cached now and how many are still missing.
   */
  async backfill(
    from: IsoDate,
    to: IsoDate,
    maxDays: number,
  ): Promise<{ cached: number; missing: number }> {
    const all = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) =>
      new Date(Date.parse(from) + i * DAY_MS).toISOString().slice(0, 10),
    );
    const known = await this.repository.findDays(all);
    const missing = all.filter((d) => !known.has(d));
    const wanted = new Set(missing.slice(0, maxDays));
    let cached = 0;
    for (const [start, end] of spans([...wanted])) {
      const fetched = await this.source.fetchRange(start, end);
      // A span may cover days already cached between missing ones: only the missing count.
      const published = new Map(
        [...fetched].filter(
          ([day, dayRates]) => dayRates.size > 0 && wanted.has(day),
        ),
      );
      await this.repository.saveDays(published);
      cached += published.size;
    }
    return { cached, missing: missing.length - cached };
  }

  private async ratesFor(
    days: readonly IsoDate[],
  ): Promise<Map<IsoDate, DayRates>> {
    const rates = await this.repository.findDays(days);
    let missing = days.filter((d) => !rates.has(d)).sort();

    if (missing.length >= RANGE_FROM_DAYS) {
      try {
        for (const [from, to] of spans(missing)) {
          const fetched = await this.source.fetchRange(from, to);
          const published = new Map(
            [...fetched].filter(([, dayRates]) => dayRates.size > 0),
          );
          await this.repository.saveDays(published);
          for (const [day, dayRates] of published) rates.set(day, dayRates);
        }
      } catch (error) {
        // The range endpoint failing is no reason to fail the import: the daily one is next.
        if (!(error instanceof RateSourceError)) throw error;
      }
      missing = missing.filter((d) => !rates.has(d));
    }

    // Day by day, with a small worker pool: a few days, the ones the range did not have
    // (today, not published yet), or all of them if the range request failed.
    const queue = [...missing];
    const worker = async () => {
      for (let day = queue.shift(); day; day = queue.shift()) {
        const fetched = await this.fetchDay(day);
        if (fetched.size === 0) continue; // not published: do not cache
        await this.repository.saveDays(new Map([[day, fetched]]));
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
          apiErrorBody(
            503,
            'rates-unavailable',
            'NBU exchange rates are unavailable right now, try again later',
          ),
        );
      throw error;
    }
  }
}
