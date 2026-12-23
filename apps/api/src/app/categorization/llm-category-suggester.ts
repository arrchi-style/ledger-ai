import { buildCategoryPrompt, type CategoryPrompt } from './category-prompt';
import {
  CategorySuggester,
  type SuggestionResult,
  type TokenUsage,
} from './category-suggester';
import { parseSuggestions } from './parse-suggestions';

/** What an adapter gets back from its provider. */
export interface LlmAnswer {
  /** The answer's JSON text, not yet checked. */
  readonly text: string;
  readonly usage: TokenUsage | null;
}

/**
 * The part every LLM provider shares: build the prompt, ask, check the answer. An adapter only
 * implements `complete`, translating the prompt into its API's request and returning the answer
 * text with its token counts (template method). So the prompt and the checks are written and
 * tested once.
 */
export abstract class LlmCategorySuggester extends CategorySuggester {
  async suggest(descriptions: readonly string[]): Promise<SuggestionResult> {
    if (descriptions.length === 0) return { suggestions: [], usage: null };
    const answer = await this.complete(buildCategoryPrompt(descriptions));
    return {
      suggestions: parseSuggestions(answer.text, descriptions),
      usage: answer.usage,
    };
  }

  /**
   * Sends the prompt with its schema as structured output and returns the answer's JSON text.
   * @throws AiUnavailableError for quota, timeout or outage.
   */
  protected abstract complete(prompt: CategoryPrompt): Promise<LlmAnswer>;
}
