// Integration test: real Postgres, real SQL. Run with `npx nx run api:test-int`.
// DATABASE_URL points at the *_test database (set in test/int-global-setup.ts), never the dev one.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTransactionsRepository } from './prisma-transactions.repository';
import { transactionsRepositoryContract } from './testing/transactions-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

transactionsRepositoryContract('PrismaTransactionsRepository', async () => {
  await prisma.$executeRaw`TRUNCATE transactions`;
  return new PrismaTransactionsRepository(prisma);
});
