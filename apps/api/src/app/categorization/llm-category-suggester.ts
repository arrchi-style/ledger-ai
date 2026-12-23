import type { CategorySuggestion } from '@ledger-ai/shared/models';
import { buildCategoryPrompt, type CategoryPrompt } from './category-prompt';
import { CategorySuggester } from './category-suggester';
import { parseSuggestions } from './parse-suggestions';

/**
 * The part every LLM provider shares: build the prompt, ask, check the answer. An adapter only
 * implements `complete`, translating the prompt into its API's request and returning the answer
 * text (template method). So the prompt and the checks are written and tested once.
 */
export abstract class LlmCategorySuggester extends CategorySuggester {
  async suggest(
    descriptions: readonly string[],
  ): Promise<CategorySuggestion[]> {
    if (descriptions.length === 0) return [];
    const raw = await this.complete(buildCategoryPrompt(descriptions));
    return parseSuggestions(raw, descriptions);
  }

  /**
   * Sends the prompt with its schema as structured output and returns the answer's JSON text.
   * @throws AiUnavailableError for quota, timeout or outage.
   */
  protected abstract complete(prompt: CategoryPrompt): Promise<string>;
}
