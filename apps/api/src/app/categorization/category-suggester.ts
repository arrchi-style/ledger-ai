import type { CategorySuggestion } from '@ledger-ai/shared/models';

/** Tokens one request used, as the provider reports them: what cost and quotas are counted in. */
export interface TokenUsage {
  readonly promptTokens: number;
  /** The answer plus any reasoning tokens: providers bill and count both. */
  readonly outputTokens: number;
}

export interface SuggestionResult {
  readonly suggestions: CategorySuggestion[];
  /** Null when no model was asked (an empty list, the fake) or the provider gave no counts. */
  readonly usage: TokenUsage | null;
}

/**
 * Suggests categories for merchant names. Abstract so the rest of the app never knows which model
 * answers: a local Ollama in development, a hosted free tier in production, a fake in tests.
 * Another provider is one more class and one line in the module.
 *
 * Gets descriptions only (no amounts, dates or user ids) and may return fewer suggestions than
 * names: a name the model is not sure about gets none.
 *
 * @throws AiUnavailableError when the provider cannot answer right now (quota, timeout, outage).
 */
export abstract class CategorySuggester {
  abstract suggest(descriptions: readonly string[]): Promise<SuggestionResult>;
}
