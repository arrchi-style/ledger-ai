import { addMonths, type MonthKey } from './transaction';

/**
 * Where months begin and end when nothing else is said: the API's answer to a client that sends
 * no zone, and what the app did before zones existed.
 */
export const DEFAULT_TIME_ZONE = 'UTC';

/** IANA names are short: the longest real one is about 30 characters. */
const MAX_TIME_ZONE_LENGTH = 64;

/** An IANA time zone this runtime knows ('Europe/Kyiv', 'Asia/Makassar', 'UTC'). */
export function isTimeZone(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_TIME_ZONE_LENGTH
  )
    return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone: creating one costs far more than using it. */
function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

/** The calendar date and clock time in `timeZone` at an instant. */
function wallClock(epochMs: number, timeZone: string): WallClock {
  const p = Object.fromEntries(
    partsFormatter(timeZone)
      .formatToParts(epochMs)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)]),
  );
  return p as unknown as WallClock;
}

/** The zone's offset from UTC at an instant, in ms: +8 h for Bali, +2 or +3 h for Kyiv. */
function offsetAt(epochMs: number, timeZone: string): number {
  const w = wallClock(epochMs, timeZone);
  const asUtc = Date.UTC(
    w.year,
    w.month - 1,
    w.day,
    w.hour,
    w.minute,
    w.second,
  );
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The instant a zone's clock shows `hour`:00 on `day` ('YYYY-MM-DD'). The offset is read twice,
 * because the offset at "that time read as UTC" can differ from the one at the real instant when
 * a DST switch falls between them.
 */
export function wallTimeIn(day: string, hour: number, timeZone: string): Date {
  const [year, m, d] = day.split('-').map(Number);
  const naive = Date.UTC(year, m - 1, d, hour);
  const guess = naive - offsetAt(naive, timeZone);
  return new Date(naive - offsetAt(guess, timeZone));
}

/** The first instant of a month in a zone: midnight of the 1st there. */
export function monthStart(month: MonthKey, timeZone: string): Date {
  return wallTimeIn(`${month}-01`, 0, timeZone);
}

/** [first instant of `from`, first instant of the month after `to`) in a zone. */
export function periodRangeIn(
  period: { readonly from: MonthKey; readonly to: MonthKey },
  timeZone: string,
): { gte: Date; lt: Date } {
  return {
    gte: monthStart(period.from, timeZone),
    lt: monthStart(addMonths(period.to, 1), timeZone),
  };
}

/** The month an instant falls in, in a zone. */
export function monthKeyIn(instant: string | Date, timeZone: string): MonthKey {
  return dayKeyIn(instant, timeZone).slice(0, 7) as MonthKey;
}

/** The calendar day ('YYYY-MM-DD') an instant falls on, in a zone. */
export function dayKeyIn(instant: string | Date, timeZone: string): string {
  const w = wallClock(new Date(instant).getTime(), timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}
