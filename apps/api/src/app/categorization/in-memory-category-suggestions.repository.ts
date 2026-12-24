import type { CategorySuggestion } from '@ledger-ai/shared/models';
import {
  CategorySuggestionsRepository,
  type SuggestionAnswer,
} from './category-suggestions.repository';

interface Row extends SuggestionAnswer {
  readonly dismissed: boolean;
}

export class InMemoryCategorySuggestionsRepository extends CategorySuggestionsRepository {
  /** userId → description → answer */
  private readonly rows = new Map<string, Map<string, Row>>();

  async known(
    userId: string,
    descriptions: readonly string[],
  ): Promise<Set<string>> {
    const own = this.own(userId);
    return new Set(descriptions.filter((d) => own.has(d)));
  }

  async shown(
    userId: string,
    descriptions: readonly string[],
  ): Promise<CategorySuggestion[]> {
    const own = this.own(userId);
    return descriptions.flatMap((description) => {
      const row = own.get(description);
      return row?.category && !row.dismissed
        ? [{ description, category: row.category }]
        : [];
    });
  }

  async save(
    userId: string,
    answers: readonly SuggestionAnswer[],
  ): Promise<void> {
    const own = this.own(userId);
    for (const answer of answers)
      if (!own.has(answer.description))
        own.set(answer.description, { ...answer, dismissed: false });
  }

  async dismiss(userId: string, description: string): Promise<void> {
    const own = this.own(userId);
    const row = own.get(description);
    if (row) own.set(description, { ...row, dismissed: true });
  }

  private own(userId: string): Map<string, Row> {
    let own = this.rows.get(userId);
    if (!own) this.rows.set(userId, (own = new Map()));
    return own;
  }
}
