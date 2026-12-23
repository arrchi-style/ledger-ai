import type {
  CategorizationStatus,
  CategorySuggestion,
} from '@ledger-ai/shared/models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { AiUnavailableError } from './ai-unavailable.error';
import { AiUsageStore } from './ai-usage.store';
import { MAX_DESCRIPTIONS_PER_REQUEST } from './category-prompt';
import { CategorySuggester, type TokenUsage } from './category-suggester';
import {
  CATEGORIZATION_OPTIONS,
  type CategorizationOptions,
} from './categorization.options';

@Injectable()
export class CategorizationService {
  private readonly logger = new Logger(CategorizationService.name);

  constructor(
    private readonly transactions: TransactionsRepository,
    private readonly suggester: CategorySuggester,
    private readonly usage: AiUsageStore,
    @Inject(CATEGORIZATION_OPTIONS)
    private readonly options: CategorizationOptions,
  ) {}

  status(): CategorizationStatus {
    const enabled = this.options.provider !== 'none';
    return { enabled, provider: enabled ? this.options.provider : null };
  }

  /**
   * Suggestions for the user's spending still in "other", most frequent names first. The server
   * picks the names from the user's own rows: a client cannot send text of its choice to the
   * model, and the batch never exceeds one request. Nothing is saved: confirming a suggestion
   * saves a rule through the rules API.
   *
   * @throws AiUnavailableError when the provider cannot answer right now.
   */
  async suggestFor(userId: string): Promise<CategorySuggestion[]> {
    const descriptions = await this.transactions.uncategorizedDescriptions(
      userId,
      MAX_DESCRIPTIONS_PER_REQUEST,
    );
    if (descriptions.length === 0) return [];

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
