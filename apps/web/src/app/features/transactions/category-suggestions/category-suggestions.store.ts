import { computed, inject, Injectable, signal } from '@angular/core';
import type {
  CategorizationStatus,
  CategorySuggestionList,
  SuggestibleCategoryId,
} from '@ledger-ai/shared/models';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { RulesApi } from '../../../core/data/rules-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { TransactionsStore } from '../transactions.store';

/** One suggestion on screen: the user may pick another category before confirming. */
export interface SuggestionItem {
  readonly description: string;
  readonly suggested: SuggestibleCategoryId;
  readonly category: SuggestibleCategoryId;
  readonly saving: boolean;
}

export interface StatusMessage {
  readonly text: string;
  readonly error: boolean;
}

/** Who reads the names, said before the user asks. */
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  groq: 'Groq',
  gemini: 'Google Gemini',
  ollama: 'Ollama',
  fake: 'test',
};

/**
 * AI category suggestions for one transactions page: shared by the button beside "Other" in the
 * spending summary and the panel over the list. Provided by the page, so it lives and dies with
 * it. The server keeps the AI's answers, so loading them is free; only `ask` costs a request.
 */
@Injectable()
export class CategorySuggestionsStore {
  private readonly api = inject(CategorizationApi);
  private readonly rules = inject(RulesApi);
  private readonly transactions = inject(TransactionsStore);

  private readonly status = signal<CategorizationStatus | null>(null);
  readonly asking = signal(false);
  readonly items = signal<readonly SuggestionItem[]>([]);
  /** Names the AI has not seen; null until the list has loaded (then asking is still allowed). */
  readonly unchecked = signal<number | null>(null);
  /** Closed on arrival: the suggestions wait, the button's badge says how many. */
  readonly open = signal(false);
  readonly message = signal<StatusMessage | null>(null);

  readonly enabled = computed(() => this.status()?.enabled === true);
  readonly providerName = computed(() => {
    const provider = this.status()?.provider ?? '';
    return PROVIDER_NAMES[provider] ?? provider;
  });
  readonly canAsk = computed(() => !this.asking() && this.unchecked() !== 0);
  /**
   * Whether the button is worth its place: suggestions to review or names to check (or the
   * panel is open). With neither, there is nothing it could do.
   */
  readonly hasWork = computed(
    () =>
      this.enabled() &&
      (this.open() ||
        this.asking() ||
        this.items().length > 0 ||
        this.unchecked() !== 0),
  );

  /** One live region for everything: waiting, saved, refused. */
  readonly statusText = computed(() =>
    this.asking()
      ? $localize`Asking the AI… usually a few seconds, longer the first time.`
      : (this.message()?.text ?? ''),
  );

  /** Called once by the page. No status (old server, offline): no button, nothing else breaks. */
  init(): void {
    this.api.status().subscribe({
      next: (status) => {
        this.status.set(status);
        if (status.enabled) this.loadList();
      },
      error: () => this.status.set(null),
    });
  }

  /** The button: show waiting suggestions, or ask the AI when there are none. */
  toggle(): void {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    this.open.set(true);
    if (this.items().length === 0 && this.canAsk()) this.ask();
  }

  close(): void {
    this.open.set(false);
    this.message.set(null);
  }

  /** Sends only the names the AI has not seen; the server returns the whole list. */
  ask(): void {
    this.asking.set(true);
    this.open.set(true);
    this.message.set(null);
    const before = this.items().length;
    this.api.suggest().subscribe({
      next: (list) => {
        this.show(list);
        this.asking.set(false);
        if (list.suggestions.length === before)
          this.message.set({
            text: $localize`No new suggestions: the AI was not sure about the new names.`,
            error: false,
          });
      },
      error: (error: unknown) => {
        this.asking.set(false);
        this.message.set({ text: askFailure(error), error: true });
      },
    });
  }

  choose(description: string, category: SuggestibleCategoryId): void {
    this.update(description, { category });
  }

  /** Saved as a rule (as "Apply to all" in the row editor); the loaded rows and sums follow. */
  accept(item: SuggestionItem): void {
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
          this.transactions.ruleSaved(rule);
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
  skip(item: SuggestionItem): void {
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

  private update(description: string, patch: Partial<SuggestionItem>): void {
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
