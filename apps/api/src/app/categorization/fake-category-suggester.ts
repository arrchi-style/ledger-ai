import type { SuggestibleCategoryId } from '@ledger-ai/shared/models';
import { AiUnavailableError } from './ai-unavailable.error';
import { CategorySuggester, type SuggestionResult } from './category-suggester';

/** Keywords for the demo data and tests. Not a real categorizer: no network, no cost, same answer. */
const KEYWORDS: readonly (readonly [RegExp, SuggestibleCategoryId])[] = [
  [/supermarket|market|silpo|atb|indomaret/i, 'groceries'],
  [/caf[eé]|coffee|restaurant|starbucks/i, 'restaurants'],
  [/uber|bolt|taxi|metro|fuel/i, 'transport'],
  [/netflix|spotify|youtube|icloud/i, 'subscriptions'],
  [/pharma|apteka|clinic/i, 'health'],
  [/hotel|airbnb|booking|airlines/i, 'travel'],
];

/**
 * Stands in for an LLM in tests and local runs without a model.
 * `quota` mode answers like a provider whose free tier is used up, to exercise that path.
 */
export class FakeCategorySuggester extends CategorySuggester {
  constructor(private readonly mode: 'ok' | 'quota' = 'ok') {
    super();
  }

  async suggest(descriptions: readonly string[]): Promise<SuggestionResult> {
    if (this.mode === 'quota') {
      throw new AiUnavailableError('quota', 'Fake provider: quota used up');
    }
    const suggestions = descriptions.flatMap((description) => {
      const match = KEYWORDS.find(([pattern]) => pattern.test(description));
      return match ? [{ description, category: match[1] }] : [];
    });
    return { suggestions, usage: null };
  }
}
