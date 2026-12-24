// Integration test: real Postgres. Run with `npx nx run api:test-int` (the *_test database).
import { PrismaService } from '../prisma/prisma.service';
import { PrismaWalletsRepository } from './prisma-wallets.repository';
import { walletsRepositoryContract } from './testing/wallets-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

const reset = () => prisma.$executeRaw`TRUNCATE users, wallets CASCADE`;

walletsRepositoryContract('PrismaWalletsRepository', async () => {
  await reset();
  const [alice, bob] = await Promise.all(
    ['alice@test.local', 'bob@test.local'].map((email) =>
      prisma.user.create({ data: { email } }),
    ),
  );
  return {
    repository: new PrismaWalletsRepository(prisma),
    userIds: [alice.id, bob.id],
  };
});

describe('wallets table', () => {
  const repo = new PrismaWalletsRepository(prisma);

  async function userWithRow() {
    await reset();
    const user = await prisma.user.create({ data: { email: 'c@test.local' } });
    const wallet = await repo.create(user.id, {
      source: 'monobank',
      currency: 'UAH',
      name: 'Mono Black',
    });
    const row = await prisma.transaction.create({
      data: {
        userId: user.id,
        walletId: wallet.id,
        source: 'monobank',
        bookedAt: new Date('2026-11-15T12:00:00Z'),
        description: 'Silpo',
        amountMinor: -100_00n,
        currency: 'UAH',
        amountUahMinor: -100_00,
        category: 'groceries',
      },
    });
    return { user, wallet, row };
  }

  it('deleting a wallet keeps its rows, without a wallet', async () => {
    const { user, wallet, row } = await userWithRow();
    await repo.delete(user.id, wallet.id);
    const kept = await prisma.transaction.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(kept.walletId).toBeNull();
  });

  it('goes away with its account', async () => {
    const { user } = await userWithRow();
    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.wallet.count()).toBe(0);
  });

  it('refuses an empty name and one past 40 characters', async () => {
    const { user } = await userWithRow();
    for (const name of ['', 'x'.repeat(41)])
      await expect(
        prisma.wallet.create({
          data: { userId: user.id, source: 'cash', name },
        }),
      ).rejects.toThrow();
  });
});
