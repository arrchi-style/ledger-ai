import { Injectable } from '@nestjs/common';
import { DayRates } from './exchange-rates.repository';
import { IsoDate, rateToDecimal } from './uah';

/** The rate source could not be reached or answered with something unreadable. */
export class RateSourceError extends Error {}

/** Where official rates come from. Abstract so tests never touch the network. */
export abstract class RateSource {
  /**
   * Every currency's rate for one day. An empty map means "not published": a future day, or
   * today before NBU sets it. Throws RateSourceError when the source itself fails.
   */
  abstract fetchDay(day: IsoDate): Promise<DayRates>;
}

const NBU_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
const TIMEOUT_MS = 10_000;

/**
 * National Bank of Ukraine, public JSON API, no key. One request returns all ~45 currencies:
 *   GET ?date=20261114&json → [{ "cc": "USD", "rate": 45.3849, "exchangedate": "14.11.2026" }, …]
 * Checked on 2026-12-19: weekends and holidays return the last set rate (Saturday = Friday's),
 * a future date returns []. The request carries only a date, nothing about the user.
 */
@Injectable()
export class NbuRateSource extends RateSource {
  async fetchDay(day: IsoDate): Promise<DayRates> {
    const url = `${NBU_URL}?date=${day.replaceAll('-', '')}&json`;
    let body: unknown;
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok)
        throw new RateSourceError(`NBU answered ${response.status}`);
      body = await response.json();
    } catch (error) {
      if (error instanceof RateSourceError) throw error;
      throw new RateSourceError('NBU is unreachable', { cause: error });
    }
    if (!Array.isArray(body))
      throw new RateSourceError('NBU answered with an unexpected shape');

    // "14.11.2026": an entry for another day is ignored rather than stored under the wrong one.
    const [year, month, date] = day.split('-');
    const expectedDate = `${date}.${month}.${year}`;
    const rates = new Map<string, string>();
    for (const entry of body) {
      const cc: unknown = entry?.cc;
      const rate = rateToDecimal(entry?.rate);
      if (typeof cc !== 'string' || !/^[A-Z]{3}$/.test(cc) || !rate) continue;
      if (entry.exchangedate !== expectedDate) continue;
      rates.set(cc, rate);
    }
    return rates;
  }
}
