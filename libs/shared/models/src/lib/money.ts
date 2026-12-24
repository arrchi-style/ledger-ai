/**
 * Currencies the app knows rates for: manual cash entries and demo data use these.
 * Imported statements can carry any currency (IDR on a Bali card payment), so `Money`
 * takes any ISO 4217 code, not just this list.
 */
export const KNOWN_CURRENCIES = ['UAH', 'USD', 'EUR', 'USDT'] as const;
export type KnownCurrency = (typeof KNOWN_CURRENCIES)[number];

/** Largest cash entry, in minor units of any currency: 100 000.00. */
export const MAX_CASH_AMOUNT_MINOR = 10_000_000;

/** ISO 4217 alphabetic code ('UAH', 'IDR') or a crypto ticker such as 'USDT'. */
export type CurrencyCode = string;

const CURRENCY_CODE = /^[A-Z]{3,4}$/;

export function isCurrencyCode(value: string): value is CurrencyCode {
  return CURRENCY_CODE.test(value);
}

/**
 * Money is stored in minor units as an integer, so sums never suffer from floating-point
 * errors (0.1 + 0.2 !== 0.3). One minor unit is always 1/100 of the major unit, whatever
 * the currency: simple and uniform; Intl decides how many digits to display.
 */
export interface Money {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

/**
 * Currencies the feed and the summary can be shown in. Every amount is converted at the official
 * NBU rate of its own booking day, not today's: $100 spent in March stays $100 a year later.
 */
export const DISPLAY_CURRENCIES = ['UAH', 'USD'] as const;
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

export function isDisplayCurrency(value: unknown): value is DisplayCurrency {
  return (
    typeof value === 'string' &&
    (DISPLAY_CURRENCIES as readonly string[]).includes(value)
  );
}
