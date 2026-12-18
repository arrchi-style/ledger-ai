import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import { transactionsRepositoryContract } from './testing/transactions-repository.contract';

transactionsRepositoryContract('InMemoryTransactionsRepository', async () => ({
  repository: new InMemoryTransactionsRepository(),
  userIds: ['alice', 'bob'],
}));
