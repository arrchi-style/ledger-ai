import type {
  CategorizationStatus,
  CategorySuggestionList,
} from '@ledger-ai/shared/models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { AiUnavailableError } from './ai-unavailable.error';
import { AiUsageStore } from './ai-usage.store';
import { MAX_DESCRIPTIONS_PER_REQUEST } from './category-prompt';
import { CategorySuggester, type TokenUsage } from './category-suggester';
import { CategorySuggestionsRepository } from './category-suggestions.repository';
import {
  CATEGORIZATION_OPTIONS,
  type CategorizationOptions,
} from './categorization.options';

/**
 * How many of the user's names in "other" are looked at, most frequent first. Far more than
 * anyone has; it only bounds the queries.
 */
const MAX_TRACKED_DESCRIPTIONS = 1000;

@Injectable()
export class CategorizationService {
  private readonly logger = new Logger(CategorizationService.name);

  constructor(
    private readonly transactions: TransactionsRepository,
    private readonly suggester: CategorySuggester,
    private readonly usage: AiUsageStore,
    private readonly stored: CategorySuggestionsRepository,
    @Inject(CATEGORIZATION_OPTIONS)
    private readonly options: CategorizationOptions,
  ) {}

  status(): CategorizationStatus {
    const enabled = this.options.provider !== 'none';
    return { enabled, provider: enabled ? this.options.provider : null };
  }

  /**
   * The stored suggestions for the user's descriptions still in "other", most frequent first.
   * No AI call: free, so the page asks for it on every visit. A description that got a category
   * or a rule since drops out here, without the stored answer being touched.
   */
  async list(userId: string): Promise<CategorySuggestionList> {
    const names = await this.uncategorized(userId);
    const [shown, known] = await Promise.all([
      this.stored.shown(userId, names),
      this.stored.known(userId, names),
    ]);
    const byName = new Map(shown.map((s) => [s.description, s]));
    return {
      suggestions: names.flatMap((name) => byName.get(name) ?? []),
      unchecked: names.filter((name) => !known.has(name)).length,
    };
  }

  /**
   * Asks the AI about the most frequent names it has not seen yet (one request, at most 50) and
   * stores every answer, "not sure" too, so no name is sent twice. The server picks the names
   * from the user's own rows: a client cannot send text of its choice to the model. Saves no
   * rule: confirming a suggestion does, through the rules API.
   *
   * @throws AiUnavailableError when the provider cannot answer right now; nothing is stored.
   */
  async suggestFor(userId: string): Promise<CategorySuggestionList> {
    const names = await this.uncategorized(userId);
    const known = await this.stored.known(userId, names);
    const fresh = names
      .filter((name) => !known.has(name))
      .slice(0, MAX_DESCRIPTIONS_PER_REQUEST);
    if (fresh.length === 0) return this.list(userId);

    const suggestions = await this.ask(fresh);
    const answered = new Map(
      suggestions.map((s) => [s.description, s.category]),
    );
    await this.stored.save(
      userId,
      fresh.map((description) => ({
        description,
        category: answered.get(description) ?? null,
      })),
    );
    return this.list(userId);
  }

  /** The user skipped a suggestion: it is not shown again (and not asked about again). */
  async dismiss(userId: string, description: string): Promise<void> {
    await this.stored.dismiss(userId, description);
  }

  /**
   * The user's names in "other" that are still open: a name with a rule was decided by the user
   * (say, they accepted a suggestion and later put a row back in "other", or saved "other" as
   * the rule), so it is neither shown nor sent to the AI. Deleting the rule opens it again.
   */
  private async uncategorized(userId: string): Promise<string[]> {
    const [names, rules] = await Promise.all([
      this.transactions.uncategorizedDescriptions(
        userId,
        MAX_TRACKED_DESCRIPTIONS,
      ),
      this.transactions.listRules(userId),
    ]);
    const decided = new Set(rules.map((rule) => rule.description));
    return names.filter((name) => !decided.has(name));
  }

  private async ask(descriptions: readonly string[]) {
    try {
      const { suggestions, usage } = await this.suggester.suggest(descriptions);
      await this.record(true, usage);
      // Counts only: names and categories are the user's data.
      this.logger.log(
        `${suggestions.length} suggestions for ${descriptions.length} names`,
      );
      return suggestions;
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        await this.record(false, null);
        this.logger.warn(`AI unavailable (${error.reason}): ${error.message}`);
      }
      throw error;
    }
  }

  /** Counts a request to a real model; the fake and "off" cost nothing and are not counted. */
  private async record(ok: boolean, usage: TokenUsage | null): Promise<void> {
    if (!('model' in this.options)) return;
    try {
      await this.usage.record({
        provider: this.options.provider,
        model: this.options.model,
        ok,
        usage,
      });
    } catch (error) {
      // Safe to swallow: a missed count must not cost the user an answer they already have.
      this.logger.error('Could not record AI usage', error);
    }
  }
}
