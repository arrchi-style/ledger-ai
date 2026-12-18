import { KnownCurrency } from './money';

/** Where the money was spent from: a bank, an exchange, or cash. */
export const SOURCE_IDS = ['monobank', 'wise', 'binance', 'cash'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export interface SourceInfo {
  readonly id: SourceId;
  readonly label: string;
  readonly defaultCurrency: KnownCurrency;
}

export const SOURCES: Readonly<Record<SourceId, SourceInfo>> = {
  monobank: { id: 'monobank', label: 'Monobank', defaultCurrency: 'UAH' },
  wise: { id: 'wise', label: 'Wise', defaultCurrency: 'EUR' },
  binance: { id: 'binance', label: 'Binance', defaultCurrency: 'USDT' },
  cash: { id: 'cash', label: 'Cash', defaultCurrency: 'UAH' },
};
