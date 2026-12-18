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
