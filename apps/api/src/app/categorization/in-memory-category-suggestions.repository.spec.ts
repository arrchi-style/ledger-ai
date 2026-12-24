import { InMemoryCategorySuggestionsRepository } from './in-memory-category-suggestions.repository';
import { categorySuggestionsRepositoryContract } from './testing/category-suggestions-repository.contract';

categorySuggestionsRepositoryContract(
  'InMemoryCategorySuggestionsRepository',
  async () => ({
    repository: new InMemoryCategorySuggestionsRepository(),
    userIds: ['user-a', 'user-b'],
  }),
);
