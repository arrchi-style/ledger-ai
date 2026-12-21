// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../../prisma/prisma.service';
import { PrismaSessionsRepository } from './prisma-sessions.repository';
import { sessionsRepositoryContract } from './testing/sessions-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

sessionsRepositoryContract('PrismaSessionsRepository', async () => {
  await prisma.$executeRaw`TRUNCATE users CASCADE`;
  const [a, b] = await Promise.all(
    ['alice@test.local', 'bob@test.local'].map((email) =>
      prisma.user.create({ data: { email } }),
    ),
  );
  return {
    sessions: new PrismaSessionsRepository(prisma),
    userIds: [a.id, b.id],
  };
});
