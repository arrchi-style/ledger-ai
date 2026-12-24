import { InMemoryWalletsRepository } from './in-memory-wallets.repository';
import { walletsRepositoryContract } from './testing/wallets-repository.contract';

walletsRepositoryContract('InMemoryWalletsRepository', async () => ({
  repository: new InMemoryWalletsRepository(),
  userIds: ['alice', 'bob'],
}));
