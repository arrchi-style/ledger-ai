import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { InMemoryP2pOrdersRepository } from './in-memory-p2p-orders.repository';
import { p2pOrdersRepositoryContract } from './testing/p2p-orders-repository.contract';

p2pOrdersRepositoryContract('InMemoryP2pOrdersRepository', async () => ({
  orders: new InMemoryP2pOrdersRepository(),
  transactions: new InMemoryTransactionsRepository(),
  userIds: ['alice', 'bob'],
}));
