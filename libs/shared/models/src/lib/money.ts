export const CURRENCIES = ['UAH', 'USD', 'EUR', 'USDT'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

/**
 * Money is stored in minor units (kopecks, cents) as an integer,
 * so sums never suffer from floating-point errors (0.1 + 0.2 !== 0.3).
 */
export interface Money {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}
