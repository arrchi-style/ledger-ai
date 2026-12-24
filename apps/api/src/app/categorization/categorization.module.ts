import { GoogleGenAI } from '@google/genai';
import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { AiUsageStore } from './ai-usage.store';
import Groq from 'groq-sdk';
import { CategorySuggester } from './category-suggester';
import { CategorySuggestionsRepository } from './category-suggestions.repository';
import { CategorizationController } from './categorization.controller';
import { CategorizationService } from './categorization.service';
import {
  CATEGORIZATION_OPTIONS,
  categorizationOptionsFromEnv,
  type CategorizationOptions,
} from './categorization.options';
import { DisabledCategorySuggester } from './disabled-category-suggester';
import { FakeCategorySuggester } from './fake-category-suggester';
import { GeminiCategorySuggester } from './gemini-category-suggester';
import { GroqCategorySuggester } from './groq-category-suggester';
import { HOSTED_MAX_RETRIES, HOSTED_TIMEOUT_MS } from './hosted-request';
import { OllamaCategorySuggester } from './ollama-category-suggester';
import { PrismaAiUsageStore } from './prisma-ai-usage.store';
import { PrismaCategorySuggestionsRepository } from './prisma-category-suggestions.repository';

/**
 * Picks the implementation; the options were validated when they were read. The only place
 * that knows the SDKs' clients: adding a provider is one adapter file and one case here.
 */
export function createCategorySuggester(
  options: CategorizationOptions,
): CategorySuggester {
  switch (options.provider) {
    case 'none':
      return new DisabledCategorySuggester();
    case 'fake':
      return new FakeCategorySuggester();
    case 'ollama':
      return new OllamaCategorySuggester(options.ollamaUrl, options.model);
    case 'groq': {
      const groq = new Groq({
        apiKey: options.apiKey,
        timeout: HOSTED_TIMEOUT_MS,
        maxRetries: HOSTED_MAX_RETRIES,
      });
      return new GroqCategorySuggester(
        (params) => groq.chat.completions.create(params),
        options.model,
      );
    }
    case 'gemini': {
      const gemini = new GoogleGenAI({
        apiKey: options.apiKey,
        httpOptions: {
          timeout: HOSTED_TIMEOUT_MS,
          retryOptions: { attempts: HOSTED_MAX_RETRIES + 1, maxDelay: 2 },
        },
      });
      return new GeminiCategorySuggester(
        (params) => gemini.models.generateContent(params),
        options.model,
      );
    }
  }
}

@Module({
  // Transactions: the user's descriptions in "other"; rate limits: the daily budgets.
  imports: [TransactionsModule, RateLimitModule],
  controllers: [CategorizationController],
  providers: [
    CategorizationService,
    { provide: AiUsageStore, useClass: PrismaAiUsageStore },
    {
      provide: CategorySuggestionsRepository,
      useClass: PrismaCategorySuggestionsRepository,
    },
    {
      provide: CATEGORIZATION_OPTIONS,
      useFactory: () => categorizationOptionsFromEnv(),
    },
    {
      provide: CategorySuggester,
      inject: [CATEGORIZATION_OPTIONS],
      useFactory: createCategorySuggester,
    },
  ],
  exports: [CategorySuggester, CATEGORIZATION_OPTIONS],
})
export class CategorizationModule {}
