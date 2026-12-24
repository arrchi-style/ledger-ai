// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaCategorySuggestionsRepository } from './prisma-category-suggestions.repository';
import { categorySuggestionsRepositoryContract } from './testing/category-suggestions-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

categorySuggestionsRepositoryContract(
  'PrismaCategorySuggestionsRepository',
  async () => {
    await prisma.$executeRaw`TRUNCATE users CASCADE`;
    const [a, b] = await Promise.all(
      ['alice@test.local', 'bob@test.local'].map((email) =>
        prisma.user.create({ data: { email } }),
      ),
    );
    return {
      repository: new PrismaCategorySuggestionsRepository(prisma),
      userIds: [a.id, b.id],
    };
  },
);
