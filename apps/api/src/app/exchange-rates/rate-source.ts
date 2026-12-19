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
  /**
   * Every published day from `from` to `to` inclusive, in one request. Days not published yet
   * are absent from the map. Throws RateSourceError when the source itself fails.
   */
  abstract fetchRange(
    from: IsoDate,
    to: IsoDate,
  ): Promise<Map<IsoDate, DayRates>>;
}

const NBU_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
const NBU_RANGE_URL = 'https://bank.gov.ua/NBU_Exchange/exchange_site';
const TIMEOUT_MS = 10_000;
/** A year of all currencies is ~16 000 entries, ~3 s on 2026-12-19. */
const RANGE_TIMEOUT_MS = 20_000;

/** GET a JSON array from NBU; any failure becomes a RateSourceError. */
async function getArray(url: string, timeoutMs: number): Promise<unknown[]> {
  let body: unknown;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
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
  return body;
}

const compact = (day: IsoDate) => day.replaceAll('-', '');
/** "14.11.2026" → "2026-11-14"; undefined for anything else. */
function nbuDateToIso(value: unknown): IsoDate | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
}
const isCode = (cc: unknown): cc is string =>
  typeof cc === 'string' && /^[A-Z]{3}$/.test(cc);

/**
 * National Bank of Ukraine, public JSON API, no key. One request returns all ~45 currencies:
 *   GET ?date=20261114&json → [{ "cc": "USD", "rate": 45.3849, "exchangedate": "14.11.2026" }, …]
 * Checked on 2026-12-19: weekends and holidays return the last set rate (Saturday = Friday's),
 * a future date returns []. The request carries only a date, nothing about the user.
 */
@Injectable()
export class NbuRateSource extends RateSource {
  async fetchDay(day: IsoDate): Promise<DayRates> {
    const body = await getArray(
      `${NBU_URL}?date=${compact(day)}&json`,
      TIMEOUT_MS,
    );
    const rates = new Map<string, string>();
    for (const entry of body as {
      cc?: unknown;
      rate?: unknown;
      exchangedate?: unknown;
    }[]) {
      const rate = rateToDecimal(entry?.rate);
      // An entry for another day is ignored rather than stored under the wrong one.
      if (
        !isCode(entry?.cc) ||
        !rate ||
        nbuDateToIso(entry.exchangedate) !== day
      )
        continue;
      rates.set(entry.cc, rate);
    }
    return rates;
  }

  /**
   * The range endpoint, checked on 2026-12-19:
   *   GET exchange_site?start=20261201&end=20261218&json →
   *     [{ "cc": "IDR", "rate": 2.4547, "units": 1000, "rate_per_unit": 0.0024547,
   *        "exchangedate": "10.12.2026" }, …]
   * Weekends are included (Saturday = Friday's rate). Unlike the daily endpoint, `rate` here is
   * per `units` (IDR, VND per 1000; HUF, KRW per 100), so `rate_per_unit` is the one to take:
   * it equals the daily endpoint's `rate`. An entry whose two numbers disagree is skipped.
   */
  async fetchRange(
    from: IsoDate,
    to: IsoDate,
  ): Promise<Map<IsoDate, DayRates>> {
    const body = await getArray(
      `${NBU_RANGE_URL}?start=${compact(from)}&end=${compact(to)}&sort=exchangedate&order=asc&json`,
      RANGE_TIMEOUT_MS,
    );
    const days = new Map<IsoDate, Map<string, string>>();
    for (const entry of body as {
      cc?: unknown;
      rate?: unknown;
      units?: unknown;
      rate_per_unit?: unknown;
      exchangedate?: unknown;
    }[]) {
      const day = nbuDateToIso(entry?.exchangedate);
      const rate = rateToDecimal(entry?.rate_per_unit);
      const { units, rate: perUnits, rate_per_unit: perUnit } = entry ?? {};
      if (!day || day < from || day > to || !isCode(entry.cc) || !rate)
        continue;
      if (
        typeof units !== 'number' ||
        typeof perUnits !== 'number' ||
        typeof perUnit !== 'number' ||
        !(units > 0) ||
        Math.abs(perUnit * units - perUnits) > perUnits * 1e-6
      )
        continue;
      if (!days.has(day)) days.set(day, new Map());
      days.get(day)?.set(entry.cc, rate);
    }
    return days;
  }
}
