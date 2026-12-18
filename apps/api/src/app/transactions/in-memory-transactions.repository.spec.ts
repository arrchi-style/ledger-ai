import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import { transactionsRepositoryContract } from './testing/transactions-repository.contract';

transactionsRepositoryContract(
  'InMemoryTransactionsRepository',
  async () => new InMemoryTransactionsRepository(),
);
