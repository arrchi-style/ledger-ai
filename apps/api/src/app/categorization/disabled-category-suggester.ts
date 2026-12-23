import { AiUnavailableError } from './ai-unavailable.error';
import { CategorySuggester, type SuggestionResult } from './category-suggester';

/** AI_PROVIDER=none. The UI hides the button then; a request that comes anyway gets "unavailable". */
export class DisabledCategorySuggester extends CategorySuggester {
  async suggest(): Promise<SuggestionResult> {
    throw new AiUnavailableError('provider', 'AI suggestions are turned off');
  }
}
