import type { IsoDate } from './uah';

/** One day's rates: currency → UAH per 1 unit, as a decimal string ("45.3849"). */
export type DayRates = ReadonlyMap<string, string>;

/**
 * Storage for the NBU rate cache. Abstract (a DI token) so unit tests use the in-memory one.
 * A day is stored whole or not at all: a day in the table means "every currency NBU had".
 */
export abstract class ExchangeRatesRepository {
  /** The stored days among these; days never fetched are simply absent. */
  abstract findDays(days: readonly IsoDate[]): Promise<Map<IsoDate, DayRates>>;
  /**
   * Saves fetched days in one statement. Safe to call twice (two imports fetching the same days
   * at once): a day already stored keeps its rates.
   */
  abstract saveDays(days: ReadonlyMap<IsoDate, DayRates>): Promise<void>;
}
