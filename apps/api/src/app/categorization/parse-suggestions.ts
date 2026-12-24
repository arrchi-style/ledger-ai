import {
  type CategorySuggestion,
  isSuggestibleCategory,
} from '@ledger-ai/shared/models';
import { AiUnavailableError } from './ai-unavailable.error';

/**
 * Turns a model's raw answer into suggestions for the names that were sent. Structured output
 * makes the shape very likely, not certain: some providers only try their best, a local model can
 * stop half way, and the schema cannot say "only ids we sent" or "each id once". So the answer is
 * checked here like any other untrusted input:
 * - not JSON, or no `suggestions` array → the provider failed (AiUnavailableError);
 * - an item with an unknown id, a category outside the list, or "other" → dropped;
 * - an id answered twice → the first answer wins.
 */
export function parseSuggestions(
  raw: string,
  descriptions: readonly string[],
): CategorySuggestion[] {
  let answer: unknown;
  try {
    answer = JSON.parse(raw);
  } catch (error) {
    throw new AiUnavailableError(
      'provider',
      'The model did not answer with JSON',
      {
        cause: error,
      },
    );
  }
  const items = isObject(answer) ? answer['suggestions'] : undefined;
  if (!Array.isArray(items)) {
    throw new AiUnavailableError(
      'provider',
      'The model answer has no suggestions array',
    );
  }

  const seen = new Set<number>();
  const suggestions: CategorySuggestion[] = [];
  for (const item of items) {
    if (!isObject(item)) continue;
    const { id, category } = item;
    if (
      typeof id !== 'number' ||
      !Number.isInteger(id) ||
      id < 0 ||
      id >= descriptions.length ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    if (isSuggestibleCategory(category)) {
      suggestions.push({ description: descriptions[id], category });
    }
  }
  return suggestions;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
