import { CategoryId } from './category';
import { KnownCurrency } from './money';
import { SOURCES, SourceId } from './source';
import { Transaction } from './transaction';

/**
 * Fake but realistic demo data — never real statements.
 * Shared by the web demo repository and the API's in-memory store.
 * Fixed rates keep the demo deterministic; a real account's rows are at the NBU rate of their day.
 */
export const DEMO_RATE_TO_UAH: Readonly<Record<KnownCurrency, number>> = {
  UAH: 1,
  USD: 41.5,
  EUR: 48.6,
  USDT: 41.4,
};

interface Seed {
  readonly day: string;
  readonly source: SourceId;
  readonly description: string;
  /** Major units in the source currency. Negative = money out. */
  readonly amount: number;
  readonly category: CategoryId;
  readonly currency?: KnownCurrency;
  readonly transfer?: boolean;
}

const SEEDS: readonly Seed[] = [
  // November 2026
  {
    day: '2026-11-01',
    source: 'wise',
    description: 'Salary — Acme GmbH',
    amount: 2400,
    currency: 'USD',
    category: 'income',
  },
  {
    day: '2026-11-02',
    source: 'wise',
    description: 'Top-up to Monobank',
    amount: -1000,
    currency: 'USD',
    category: 'transfers',
    transfer: true,
  },
  {
    day: '2026-11-02',
    source: 'monobank',
    description: 'Top-up from Wise',
    amount: 41_500,
    category: 'transfers',
    transfer: true,
  },
  {
    day: '2026-11-03',
    source: 'monobank',
    description: 'Silpo',
    amount: -1_284.5,
    category: 'groceries',
  },
  {
    day: '2026-11-04',
    source: 'monobank',
    description: 'Uklon',
    amount: -186,
    category: 'transport',
  },
  {
    day: '2026-11-05',
    source: 'wise',
    description: 'Spotify',
    amount: -10.99,
    category: 'subscriptions',
  },
  {
    day: '2026-11-07',
    source: 'monobank',
    description: 'Aroma Kava',
    amount: -95,
    category: 'restaurants',
  },
  {
    day: '2026-11-08',
    source: 'cash',
    description: 'Farmers market',
    amount: -640,
    category: 'groceries',
  },
  {
    day: '2026-11-10',
    source: 'monobank',
    description: 'Kyivstar',
    amount: -250,
    category: 'utilities',
  },
  {
    day: '2026-11-12',
    source: 'binance',
    description: 'Binance Card — Rozetka',
    amount: -54.2,
    category: 'shopping',
  },
  {
    day: '2026-11-14',
    source: 'monobank',
    description: 'ATB',
    amount: -732.4,
    category: 'groceries',
  },
  {
    day: '2026-11-15',
    source: 'monobank',
    description: 'Bolt',
    amount: -214,
    category: 'transport',
  },
  {
    day: '2026-11-18',
    source: 'monobank',
    description: 'Apteka Podorozhnyk',
    amount: -418,
    category: 'health',
  },
  {
    day: '2026-11-20',
    source: 'wise',
    description: 'Booking.com',
    amount: -186,
    category: 'travel',
  },
  {
    day: '2026-11-22',
    source: 'monobank',
    description: 'Puzata Hata',
    amount: -312,
    category: 'restaurants',
  },
  {
    day: '2026-11-25',
    source: 'monobank',
    description: 'Kyivenergo',
    amount: -1_150,
    category: 'utilities',
  },
  {
    day: '2026-11-28',
    source: 'cash',
    description: 'Haircut',
    amount: -500,
    category: 'other',
  },
  // December 2026
  {
    day: '2026-12-01',
    source: 'wise',
    description: 'Salary — Acme GmbH',
    amount: 2400,
    currency: 'USD',
    category: 'income',
  },
  {
    day: '2026-12-01',
    source: 'wise',
    description: 'Top-up to Monobank',
    amount: -800,
    currency: 'USD',
    category: 'transfers',
    transfer: true,
  },
  {
    day: '2026-12-01',
    source: 'monobank',
    description: 'Top-up from Wise',
    amount: 33_200,
    category: 'transfers',
    transfer: true,
  },
  {
    day: '2026-12-02',
    source: 'monobank',
    description: 'Silpo',
    amount: -1_563.2,
    category: 'groceries',
  },
  {
    day: '2026-12-03',
    source: 'monobank',
    description: 'Uklon',
    amount: -164,
    category: 'transport',
  },
  {
    day: '2026-12-04',
    source: 'monobank',
    description: 'Netflix',
    amount: -299,
    category: 'subscriptions',
  },
  {
    day: '2026-12-05',
    source: 'wise',
    description: 'Spotify',
    amount: -10.99,
    category: 'subscriptions',
  },
  {
    day: '2026-12-05',
    source: 'monobank',
    description: 'Aroma Kava',
    amount: -110,
    category: 'restaurants',
  },
  {
    day: '2026-12-06',
    source: 'binance',
    description: 'Binance Card — Allo',
    amount: -129.9,
    category: 'shopping',
  },
  {
    day: '2026-12-07',
    source: 'cash',
    description: 'Christmas market',
    amount: -860,
    category: 'shopping',
  },
  {
    day: '2026-12-08',
    source: 'monobank',
    description: 'ATB',
    amount: -688.9,
    category: 'groceries',
  },
  {
    day: '2026-12-09',
    source: 'monobank',
    description: 'Bolt',
    amount: -238,
    category: 'transport',
  },
  {
    day: '2026-12-10',
    source: 'monobank',
    description: 'Kyivstar',
    amount: -250,
    category: 'utilities',
  },
  {
    day: '2026-12-11',
    source: 'monobank',
    description: 'Lviv Croissants',
    amount: -245,
    category: 'restaurants',
  },
  {
    day: '2026-12-12',
    source: 'monobank',
    description: 'Apteka ANC',
    amount: -356,
    category: 'health',
  },
  {
    day: '2026-12-12',
    source: 'wise',
    description: 'Ryanair',
    amount: -74.5,
    category: 'travel',
  },
];

export function buildDemoTransactions(): Transaction[] {
  return SEEDS.map((seed, index) => {
    const currency = seed.currency ?? SOURCES[seed.source].defaultCurrency;
    const amountMinor = Math.round(seed.amount * 100);
    return {
      id: `demo-${index + 1}`,
      source: seed.source,
      bookedAt: `${seed.day}T12:00:00Z`,
      description: seed.description,
      amount: { amountMinor, currency },
      amountUahMinor: Math.round(amountMinor * DEMO_RATE_TO_UAH[currency]),
      category: seed.category,
      isTransfer: seed.transfer ?? false,
      mcc: null,
    };
  });
}
