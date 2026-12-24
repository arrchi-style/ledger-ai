import { Component, inject } from '@angular/core';
import {
  CATEGORIES,
  SUGGESTIBLE_CATEGORY_IDS,
  type SuggestibleCategoryId,
} from '@ledger-ai/shared/models';
import { CATEGORY_LABELS } from '../../../shared/labels';
import { Spinner } from '../../../shared/spinner/spinner';
import {
  CategorySuggestionsStore,
  type SuggestionItem,
} from './category-suggestions.store';

/**
 * The panel over the transaction list: the AI's suggestions to accept (saved as a rule), change
 * or skip. Opened by the ✨ button beside "Other"; hidden otherwise, so it takes no room.
 */
@Component({
  selector: 'la-category-suggestions',
  templateUrl: './category-suggestions.html',
  styleUrl: './category-suggestions.scss',
  imports: [Spinner],
})
export class CategorySuggestions {
  protected readonly store = inject(CategorySuggestionsStore);

  protected readonly categoryIds = SUGGESTIBLE_CATEGORY_IDS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  protected choose(
    item: SuggestionItem,
    category: SuggestibleCategoryId,
  ): void {
    this.store.choose(item.description, category);
  }

  protected categoryLabel(item: SuggestionItem): string {
    return $localize`Category for ${item.description}:description:`;
  }

  protected acceptLabel(item: SuggestionItem): string {
    return $localize`Accept the category for ${item.description}:description:`;
  }

  protected skipLabel(item: SuggestionItem): string {
    return $localize`Skip ${item.description}:description:`;
  }
}
