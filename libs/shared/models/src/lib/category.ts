export const CATEGORY_IDS = [
  'groceries',
  'restaurants',
  'transport',
  'subscriptions',
  'housing',
  'utilities',
  'health',
  'shopping',
  'travel',
  'sport',
  'beauty',
  'atm',
  'income',
  'transfers',
  'other',
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface CategoryInfo {
  readonly id: CategoryId;
  readonly label: string;
  readonly icon: string;
}

export const CATEGORIES: Readonly<Record<CategoryId, CategoryInfo>> = {
  groceries: { id: 'groceries', label: 'Groceries', icon: '🛒' },
  restaurants: { id: 'restaurants', label: 'Cafés & restaurants', icon: '☕' },
  transport: { id: 'transport', label: 'Transport', icon: '🚕' },
  subscriptions: { id: 'subscriptions', label: 'Subscriptions', icon: '🔁' },
  housing: { id: 'housing', label: 'Housing & rent', icon: '🏠' },
  utilities: { id: 'utilities', label: 'Utilities & mobile', icon: '💡' },
  health: { id: 'health', label: 'Health', icon: '💊' },
  shopping: { id: 'shopping', label: 'Shopping', icon: '🛍️' },
  travel: { id: 'travel', label: 'Travel', icon: '✈️' },
  sport: { id: 'sport', label: 'Sport & fitness', icon: '🏄' },
  beauty: { id: 'beauty', label: 'Beauty & care', icon: '💆' },
  atm: { id: 'atm', label: 'Cash withdrawals', icon: '🏧' },
  income: { id: 'income', label: 'Income', icon: '💰' },
  transfers: { id: 'transfers', label: 'Transfers', icon: '🔄' },
  other: { id: 'other', label: 'Other', icon: '📦' },
};
