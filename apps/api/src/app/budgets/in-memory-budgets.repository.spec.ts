import { InMemoryBudgetsRepository } from './in-memory-budgets.repository';
import { budgetsRepositoryContract } from './testing/budgets-repository.contract';

budgetsRepositoryContract('InMemoryBudgetsRepository', async () => ({
  repository: new InMemoryBudgetsRepository(),
  userIds: ['alice', 'bob'],
}));
