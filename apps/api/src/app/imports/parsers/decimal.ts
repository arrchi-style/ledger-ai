/** Values banks use for "nothing here": em dash, en dash, hyphen, empty. */
const EMPTY = new Set(['', '—', '–', '-']);

const DECIMAL = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/;

/**
 * "-1234.5" → -123450 minor units, by string surgery instead of `parseFloat(v) * 100`:
 * floats turn 1.005 * 100 into 100.49999999999999, and money must be exact.
 * Returns null for an empty marker, undefined for anything that is not a 0–2 decimal number.
 */
export function toMinor(raw: string): number | null | undefined {
  const value = raw.trim().replace(/−/g, '-'); // "−" (minus sign) → "-"
  if (EMPTY.has(value)) return null;
  const match = DECIMAL.exec(value);
  if (!match) return undefined;
  const [, sign, whole, fraction = ''] = match;
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor)) return undefined;
  return sign === '-' ? -minor : minor;
}

const LONG_DECIMAL = /^([+-]?)(\d+)(?:\.(\d+))?$/;

/**
 * Like toMinor, but for crypto amounts with up to 18 decimals ("12.34567891" USDT): rounded to
 * minor units (1/100), halves away from zero, again by string surgery, never floats.
 * Undefined for anything that is not a plain decimal number (no empty markers here).
 */
export function toMinorRounded(raw: string): number | undefined {
  const match = LONG_DECIMAL.exec(raw.trim().replace(/−/g, '-'));
  if (!match || (match[3]?.length ?? 0) > 18) return undefined;
  const [, sign, whole, fraction = ''] = match;
  const cents = Number(fraction.padEnd(2, '0').slice(0, 2));
  const roundUp = Number(fraction[2] ?? '0') >= 5 ? 1 : 0;
  const minor = Number(whole) * 100 + cents + roundUp;
  if (!Number.isSafeInteger(minor)) return undefined;
  return sign === '-' && minor !== 0 ? -minor : minor;
}

const SCIENTIFIC = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d{1,2})$/;

/**
 * "-6.543e6" → -654300000 minor units: Monobank writes some big operation amounts (millions of
 * rupiah) in exponent notation. The value is taken as written, by moving the decimal point in
 * the string (never floats), then rounded to minor units like toMinorRounded. Undefined for
 * anything else, plain decimals included: those go through toMinor.
 */
export function scientificToMinor(raw: string): number | undefined {
  const match = SCIENTIFIC.exec(raw.trim().replace(/−/g, '-'));
  if (!match) return undefined;
  const [, sign, whole, fraction = '', exponentText] = match;
  const exponent = Number(exponentText);
  // Leading zeros stay: they keep the point where it was, and a plain number allows them.
  const digits = whole + fraction;
  const point = whole.length + exponent;
  const plain =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return toMinorRounded(`${sign}${plain}`);
}
