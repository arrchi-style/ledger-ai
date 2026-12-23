import { Module } from '@nestjs/common';
import { CategorySuggester } from './category-suggester';
import {
  CATEGORIZATION_OPTIONS,
  categorizationOptionsFromEnv,
  type CategorizationOptions,
} from './categorization.options';
import { DisabledCategorySuggester } from './disabled-category-suggester';
import { FakeCategorySuggester } from './fake-category-suggester';
import { OllamaCategorySuggester } from './ollama-category-suggester';

/** Picks the implementation; the options were validated when they were read. */
export function createCategorySuggester(
  options: CategorizationOptions,
): CategorySuggester {
  switch (options.provider) {
    case 'none':
      return new DisabledCategorySuggester();
    case 'fake':
      return new FakeCategorySuggester();
    case 'ollama':
      // Both are set by categorizationOptionsFromEnv for this provider.
      return new OllamaCategorySuggester(
        options.ollamaUrl as string,
        options.model as string,
      );
  }
}

@Module({
  providers: [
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
