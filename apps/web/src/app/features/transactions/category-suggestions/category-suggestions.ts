import { Component, computed, inject, output, signal } from '@angular/core';
import {
  CATEGORIES,
  SUGGESTIBLE_CATEGORY_IDS,
  type CategorizationStatus,
  type CategorySuggestionList,
  type SuggestibleCategoryId,
  type TransactionRule,
} from '@ledger-ai/shared/models';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { RulesApi } from '../../../core/data/rules-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { CATEGORY_LABELS } from '../../../shared/labels';
import { Spinner } from '../../../shared/spinner/spinner';

/** One suggestion on screen: the user may pick another category before confirming. */
interface Item {
  readonly description: string;
  readonly suggested: SuggestibleCategoryId;
  readonly category: SuggestibleCategoryId;
  readonly saving: boolean;
}

type Phase = 'idle' | 'loading';

/** Who reads the names, said in the card: the user should know before pressing the button. */
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  groq: 'Groq',
  gemini: 'Google Gemini',
  ollama: 'Ollama',
  fake: 'test',
};

/**
 * AI category suggestions for the user's transactions still in "Other". Hidden while the server
 * says the feature is off. The server keeps the AI's answers: suggestions the user has not dealt
 * with wait, folded, for later, and asking again sends only names the AI has not seen.
 * Confirming one saves a rule (the same as "Apply to all" in the row editor).
 */
@Component({
  selector: 'la-category-suggestions',
  templateUrl: './category-suggestions.html',
  styleUrl: './category-suggestions.scss',
  imports: [Spinner],
})
export class CategorySuggestions {
  private readonly api = inject(CategorizationApi);
  private readonly rules = inject(RulesApi);

  /** A rule was saved: the page updates its rows and sums. */
  readonly ruleSaved = output<TransactionRule>();

  protected readonly status = signal<CategorizationStatus | null>(null);
  protected readonly phase = signal<Phase>('idle');
  protected readonly items = signal<readonly Item[]>([]);
  /** Names the AI has not seen; null until the list has loaded. */
  protected readonly unchecked = signal<number | null>(null);
  /** Folded on arrival: the list waits until the user wants it; unfolded after asking. */
  protected readonly expanded = signal(false);
  protected readonly message = signal<{
    readonly text: string;
    readonly error: boolean;
  } | null>(null);

  /** One live region for everything: waiting, saved, refused. */
  protected readonly statusText = computed(() =>
    this.phase() === 'loading'
      ? $localize`Asking the AI… usually a few seconds, longer the first time.`
      : (this.message()?.text ?? ''),
  );

  protected readonly categoryIds = SUGGESTIBLE_CATEGORY_IDS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;

  constructor() {
    // No status (an old server, a network error): no card, the rest of the page is unaffected.
    this.api.status().subscribe({
      next: (status) => {
        this.status.set(status);
        if (status.enabled) this.loadList();
      },
      error: () => this.status.set(null),
    });
  }

  protected providerName(): string {
    const provider = this.status()?.provider ?? '';
    return PROVIDER_NAMES[provider] ?? provider;
  }

  protected ask(): void {
    this.phase.set('loading');
    this.message.set(null);
    const before = this.items().length;
    this.api.suggest().subscribe({
      next: (list) => {
        this.show(list);
        this.phase.set('idle');
        this.expanded.set(true);
        if (list.suggestions.length === before)
          this.message.set({
            text: $localize`No new suggestions: the AI was not sure about the new names.`,
            error: false,
          });
      },
      error: (error: unknown) => {
        this.phase.set('idle');
        this.message.set({ text: askFailure(error), error: true });
      },
    });
  }

  protected toggled(open: boolean): void {
    this.expanded.set(open);
  }

  protected choose(item: Item, category: SuggestibleCategoryId): void {
    this.update(item.description, { category });
  }

  protected accept(item: Item): void {
    this.update(item.description, { saving: true });
    this.rules
      .save({ description: item.description, category: item.category })
      .subscribe({
        next: ({ rule, updated }) => {
          this.remove(item.description);
          this.message.set({
            text: $localize`Rule saved for “${item.description}:description:”. Transactions updated: ${updated}:count:.`,
            error: false,
          });
          this.ruleSaved.emit(rule);
        },
        error: () => {
          this.update(item.description, { saving: false });
          this.message.set({
            text: $localize`Could not save the rule.`,
            error: true,
          });
        },
      });
  }

  /** No rule; the server remembers it, so it is neither shown nor sent to the AI again. */
  protected skip(item: Item): void {
    this.update(item.description, { saving: true });
    this.api.dismiss(item.description).subscribe({
      next: () => this.remove(item.description),
      error: () => {
        this.update(item.description, { saving: false });
        this.message.set({
          text: $localize`Could not skip the suggestion.`,
          error: true,
        });
      },
    });
  }

  protected categoryLabel(item: Item): string {
    return $localize`Category for ${item.description}:description:`;
  }

  protected acceptLabel(item: Item): string {
    return $localize`Accept the category for ${item.description}:description:`;
  }

  protected skipLabel(item: Item): string {
    return $localize`Skip ${item.description}:description:`;
  }

  /** No status line on failure: the card just shows the button, as before any suggestion. */
  private loadList(): void {
    this.api.list().subscribe({
      next: (list) => this.show(list),
      error: () => this.unchecked.set(null),
    });
  }

  /** Keeps a category the user already picked for a suggestion still on screen. */
  private show(list: CategorySuggestionList): void {
    const picked = new Map(
      this.items().map((i) => [i.description, i.category]),
    );
    this.items.set(
      list.suggestions.map(({ description, category }) => ({
        description,
        suggested: category,
        category: picked.get(description) ?? category,
        saving: false,
      })),
    );
    this.unchecked.set(list.unchecked);
  }

  private update(description: string, patch: Partial<Item>): void {
    this.items.update((items) =>
      items.map((i) =>
        i.description === description ? { ...i, ...patch } : i,
      ),
    );
  }

  private remove(description: string): void {
    this.items.update((items) =>
      items.filter((i) => i.description !== description),
    );
  }
}

/**
 * Our own texts for the two expected refusals, in the user's language (the server's are English).
 * 429: our daily limit, for this user or for everyone. 503: the provider cannot answer.
 */
function askFailure(error: unknown): string {
  if (error instanceof ApiError && error.status === 429)
    return $localize`Today's AI suggestions are used up. Try again tomorrow.`;
  if (error instanceof ApiError && error.status === 503)
    return $localize`AI suggestions are temporarily unavailable. Try again later.`;
  return error instanceof ApiError
    ? error.message
    : $localize`Something went wrong.`;
}
