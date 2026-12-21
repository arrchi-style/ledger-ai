/** "YYYY-MM-DD": a calendar day, the key rates are stored and looked up by. */
export type IsoDate = string;

const kyivDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Kyiv',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The day whose NBU rate applies to a transaction: its date in Kyiv, where NBU sets the rate,
 * not in UTC. A payment at 00:30 Kyiv time on 1 December is 22:30 UTC on 30 November, and
 * the December rate is the right one. (en-CA formats as YYYY-MM-DD.)
 */
export function bookingDay(bookedAtUtcIso: string): IsoDate {
  return kyivDay.format(new Date(bookedAtUtcIso));
}

const RATE = /^(\d+)(?:\.(\d+))?$/;

/**
 * Amount in minor units × rate (UAH per 1 unit) → UAH kopecks, exactly.
 *
 * Both sides are in 1/100 units (see Money), so no extra scaling is needed. The rate stays a
 * decimal string and the product is computed in BigInt: as floats, -16 500 000 × 0.0024885
 * picks up binary noise, and an amount that sits exactly on .5 kopeck could round either way.
 * Halves round away from zero, so −0.5 and +0.5 kopeck are symmetric.
 */
export function toUahMinor(amountMinor: number, rate: string): number {
  const match = RATE.exec(rate);
  if (!match || !Number.isSafeInteger(amountMinor))
    throw new RangeError(`Cannot convert ${amountMinor} at rate ${rate}`);
  const [, whole, fraction = ''] = match;
  const scale = 10n ** BigInt(fraction.length);
  const product = BigInt(amountMinor) * BigInt(whole + fraction);

  const magnitude = product < 0n ? -product : product;
  const rounded =
    magnitude / scale + (2n * (magnitude % scale) >= scale ? 1n : 0n);
  const result = Number(product < 0n ? -rounded : rounded);
  if (!Number.isSafeInteger(result))
    throw new RangeError(`Converted amount ${result} is past 2^53`);
  return result;
}

/**
 * A rate as NBU's JSON gives it (a float: 0.0024885) → a decimal string. toFixed(10) matches the
 * column's scale; trailing zeros are dropped. Undefined for anything that is not a positive number.
 */
export function rateToDecimal(value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    return undefined;
  const fixed = value.toFixed(10).replace(/\.?0+$/, '');
  return fixed === '0' ? undefined : fixed;
}

/**
 * UAH kopecks ÷ rate (UAH per 1 unit) → minor units of that currency: the reverse of
 * `toUahMinor`, with the same exact BigInt math and the same rounding (halves away from zero),
 * which is also what Postgres `round(numeric)` does in the summary's SQL.
 */
export function fromUahMinor(uahMinor: number, rate: string): number {
  const match = RATE.exec(rate);
  if (!match || !Number.isSafeInteger(uahMinor))
    throw new RangeError(`Cannot convert ${uahMinor} at rate ${rate}`);
  const [, whole, fraction = ''] = match;
  const divisor = BigInt(whole + fraction);
  if (divisor === 0n) throw new RangeError(`Rate ${rate} is zero`);
  const dividend = BigInt(uahMinor) * 10n ** BigInt(fraction.length);

  const magnitude = dividend < 0n ? -dividend : dividend;
  const rounded =
    magnitude / divisor + (2n * (magnitude % divisor) >= divisor ? 1n : 0n);
  return Number(dividend < 0n ? -rounded : rounded);
}
