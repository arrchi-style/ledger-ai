import type { CategorySuggestion } from '@ledger-ai/shared/models';

/**
 * Suggests categories for merchant names. Abstract so the rest of the app never knows which model
 * answers: a local Ollama in development, a hosted free tier in production, a fake in tests and
 * the demo. Another provider is one more class and one line in the module.
 *
 * Gets descriptions only (no amounts, dates or user ids) and may return fewer suggestions than
 * names: a name the model is not sure about gets none.
 *
 * @throws AiUnavailableError when the provider cannot answer right now (quota, timeout, outage).
 */
export abstract class CategorySuggester {
  abstract suggest(
    descriptions: readonly string[],
  ): Promise<CategorySuggestion[]>;
}
