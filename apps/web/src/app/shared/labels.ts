import type {
  CategoryId,
  ImportFormat,
  SourceId,
} from '@ledger-ai/shared/models';

// The display names, in the language of this build. The shared models keep the English ones for
// the API and the AI prompts; the web app shows these.

export const CATEGORY_LABELS: Readonly<Record<CategoryId, string>> = {
  groceries: $localize`:Spending category:Groceries`,
  restaurants: $localize`:Spending category:Cafés & restaurants`,
  transport: $localize`:Spending category:Transport`,
  subscriptions: $localize`:Spending category:Subscriptions`,
  housing: $localize`:Spending category:Housing & rent`,
  utilities: $localize`:Spending category:Utilities & mobile`,
  health: $localize`:Spending category:Health`,
  shopping: $localize`:Spending category:Shopping`,
  travel: $localize`:Spending category:Travel`,
  sport: $localize`:Spending category:Sport & fitness`,
  beauty: $localize`:Spending category:Beauty & care`,
  atm: $localize`:Spending category:Cash withdrawals`,
  income: $localize`:Spending category:Income`,
  transfers: $localize`:Spending category:Transfers`,
  other: $localize`:Spending category:Other`,
};

/** Bank names stay as they are; only cash has a name to translate. */
export const SOURCE_LABELS: Readonly<Record<SourceId, string>> = {
  monobank: 'Monobank',
  wise: 'Wise',
  binance: 'Binance',
  cash: $localize`:Transaction source:Cash`,
};

export const FORMAT_LABELS: Readonly<Record<ImportFormat, string>> = {
  monobank: $localize`Monobank statement`,
  wise: $localize`Wise statement`,
  binance: $localize`Binance transaction history`,
  'binance-p2p': $localize`Binance P2P order history`,
};
