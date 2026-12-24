import type {
  CategorySuggestion,
  SuggestibleCategoryId,
} from '@ledger-ai/shared/models';

/** The model's answer for one description: a category, or null when it was not sure. */
export interface SuggestionAnswer {
  readonly description: string;
  readonly category: SuggestibleCategoryId | null;
}

/**
 * The AI's stored answers per user and description: the cache that sends a name to the model
 * only once. Every method takes the descriptions it is about, so a query never reads more than
 * the page needs. Postgres in the app, in memory in unit tests.
 */
export abstract class CategorySuggestionsRepository {
  /** Which of these descriptions already have an answer of any kind, skipped ones included. */
  abstract known(
    userId: string,
    descriptions: readonly string[],
  ): Promise<Set<string>>;

  /** The answers with a category the user has not skipped, for these descriptions. Any order. */
  abstract shown(
    userId: string,
    descriptions: readonly string[],
  ): Promise<CategorySuggestion[]>;

  /** Stores new answers. A description that already has one keeps it. */
  abstract save(
    userId: string,
    answers: readonly SuggestionAnswer[],
  ): Promise<void>;

  /** The user skipped it: not shown again. Nothing happens for an unknown description. */
  abstract dismiss(userId: string, description: string): Promise<void>;
}
