import type { CategoryId } from './category';

/**
 * Categories an AI may suggest for a merchant name. Income, own transfers and cash withdrawals
 * are left out: they are not "what was bought" but a direction of money the bank or a rule knows
 * better than a guess from the name. "other" is left out too: it is the answer "not sure", and
 * that is no suggestion at all.
 */
export const SUGGESTIBLE_CATEGORY_IDS = [
  'groceries',
  'restaurants',
  'transport',
  'subscriptions',
  'utilities',
  'health',
  'shopping',
  'travel',
  'sport',
  'beauty',
] as const satisfies readonly CategoryId[];
export type SuggestibleCategoryId = (typeof SUGGESTIBLE_CATEGORY_IDS)[number];

export function isSuggestibleCategory(
  value: unknown,
): value is SuggestibleCategoryId {
  return (SUGGESTIBLE_CATEGORY_IDS as readonly unknown[]).includes(value);
}

/** One proposal: the user confirms it (it becomes a rule) or skips it. Nothing is saved before. */
export interface CategorySuggestion {
  /** The exact transaction description, so confirming it can save a rule for it. */
  readonly description: string;
  readonly category: SuggestibleCategoryId;
}

/** Whether the server can suggest categories, and who answers: the privacy page names them. */
export interface CategorizationStatus {
  readonly enabled: boolean;
  /** groq, gemini, ollama or fake; null when the feature is off. */
  readonly provider: string | null;
}
