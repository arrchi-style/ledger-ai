import { InMemoryTransactionsRepository } from './in-memory-transactions.repository';
import { transactionsRepositoryContract } from './testing/transactions-repository.contract';

transactionsRepositoryContract('InMemoryTransactionsRepository', async () => {
  const repository = new InMemoryTransactionsRepository();
  return {
    repository,
    userIds: ['alice', 'bob'],
    walletIds: ['black', 'white'],
    addRates: async (currency, byDay) => repository.addRates(currency, byDay),
  };
});
