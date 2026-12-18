// Integration test: real Postgres, real SQL. Run with `npx nx run api:test-int`.
// DATABASE_URL points at the *_test database (set in test/int-global-setup.ts), never the dev one.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTransactionsRepository } from './prisma-transactions.repository';
import { transactionsRepositoryContract } from './testing/transactions-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

transactionsRepositoryContract('PrismaTransactionsRepository', async () => {
  // CASCADE: transactions reference users.
  await prisma.$executeRaw`TRUNCATE users, transactions, transaction_rules CASCADE`;
  // Real rows: user_id is a foreign key.
  const [alice, bob] = await Promise.all(
    ['alice@test.local', 'bob@test.local'].map((email) =>
      prisma.user.create({ data: { email } }),
    ),
  );
  return {
    repository: new PrismaTransactionsRepository(prisma),
    userIds: [alice.id, bob.id],
  };
});
