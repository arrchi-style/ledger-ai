// Integration test: real Postgres. Run with `npx nx run api:test-int` (the *_test database).
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBudgetsRepository } from './prisma-budgets.repository';
import { budgetsRepositoryContract } from './testing/budgets-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

budgetsRepositoryContract('PrismaBudgetsRepository', async () => {
  // CASCADE: budgets reference users.
  await prisma.$executeRaw`TRUNCATE users, budgets CASCADE`;
  const [alice, bob] = await Promise.all(
    ['alice@test.local', 'bob@test.local'].map((email) =>
      prisma.user.create({ data: { email } }),
    ),
  );
  return {
    repository: new PrismaBudgetsRepository(prisma),
    userIds: [alice.id, bob.id],
  };
});

describe('budgets table', () => {
  it('goes away with its account', async () => {
    await prisma.$executeRaw`TRUNCATE users, budgets CASCADE`;
    const user = await prisma.user.create({ data: { email: 'c@test.local' } });
    const repo = new PrismaBudgetsRepository(prisma);
    await repo.save(user.id, {
      fromMonth: '2026-12',
      amountMinor: 1_00,
      currency: 'UAH',
    });
    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.budget.count()).toBe(0);
  });

  it('refuses a malformed month, a non-positive amount and an unknown currency', async () => {
    await prisma.$executeRaw`TRUNCATE users, budgets CASCADE`;
    const { id: userId } = await prisma.user.create({
      data: { email: 'd@test.local' },
    });
    const bad = [
      { fromMonth: '2026-13', amountMinor: 1n, currency: 'UAH' },
      { fromMonth: '2026-12', amountMinor: 0n, currency: 'UAH' },
      { fromMonth: '2026-12', amountMinor: 1n, currency: 'EUR' },
    ];
    for (const data of bad)
      await expect(
        prisma.budget.create({ data: { userId, ...data } }),
      ).rejects.toThrow();
  });
});
