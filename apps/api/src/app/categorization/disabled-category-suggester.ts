import type { CategorySuggestion } from '@ledger-ai/shared/models';
import { AiUnavailableError } from './ai-unavailable.error';
import { CategorySuggester } from './category-suggester';

/** AI_PROVIDER=none. The UI hides the button then; a request that comes anyway gets "unavailable". */
export class DisabledCategorySuggester extends CategorySuggester {
  async suggest(): Promise<CategorySuggestion[]> {
    throw new AiUnavailableError('provider', 'AI suggestions are turned off');
  }
}
