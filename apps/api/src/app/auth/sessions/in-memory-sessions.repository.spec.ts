import { InMemorySessionsRepository } from './in-memory-sessions.repository';
import { sessionsRepositoryContract } from './testing/sessions-repository.contract';

sessionsRepositoryContract('InMemorySessionsRepository', async () => ({
  sessions: new InMemorySessionsRepository(),
  userIds: ['user-a', 'user-b'],
}));
