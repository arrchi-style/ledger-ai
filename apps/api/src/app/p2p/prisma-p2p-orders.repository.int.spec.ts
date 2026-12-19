// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTransactionsRepository } from '../transactions/prisma-transactions.repository';
import { PrismaP2pOrdersRepository } from './prisma-p2p-orders.repository';
import {
  order,
  p2pOrdersRepositoryContract,
} from './testing/p2p-orders-repository.contract';

const prisma = new PrismaService();

afterAll(() => prisma.$disconnect());

async function setUp() {
  await prisma.$executeRaw`TRUNCATE users, transactions, p2p_orders CASCADE`;
  const [alice, bob] = await Promise.all(
    ['alice@test.local', 'bob@test.local'].map((email) =>
      prisma.user.create({ data: { email } }),
    ),
  );
  return {
    orders: new PrismaP2pOrdersRepository(prisma),
    transactions: new PrismaTransactionsRepository(prisma),
    userIds: [alice.id, bob.id] as const,
  };
}

p2pOrdersRepositoryContract('PrismaP2pOrdersRepository', setUp);

describe('PrismaP2pOrdersRepository (database only)', () => {
  it('unlinks the order when its payment is deleted, so it can match again', async () => {
    const { orders, transactions, userIds } = await setUp();
    const [alice] = userIds;
    await orders.save(alice, [order('1')]);
    const paid = await transactions.create(alice, {
      source: 'wise',
      bookedAt: '2026-12-16T04:20:00.000Z',
      description: 'Received money',
      amount: { amountMinor: 40_600, currency: 'USD' },
      amountUahMinor: 1_624_000,
      category: 'income',
      isTransfer: false,
      mcc: null,
    });
    await orders.link(alice, '1', paid.id);
    await transactions.delete(alice, paid.id);
    expect((await orders.unlinked(alice)).map((o) => o.orderNo)).toEqual(['1']);
  });

  it('refuses a side other than buy or sell, and non-positive amounts (CHECK)', async () => {
    const { orders, userIds } = await setUp();
    await expect(
      orders.save(userIds[0], [order('1', { side: 'swap' as 'buy' })]),
    ).rejects.toThrow();
    await expect(
      orders.save(userIds[0], [
        order('2', { fiat: { amountMinor: 0, currency: 'USD' } }),
      ]),
    ).rejects.toThrow();
  });
});
