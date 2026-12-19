import { beforeEach, describe, expect, it } from 'vitest';
import type { TransactionsRepository } from '../../transactions/transactions.repository';
import type {
  P2pOrderData,
  P2pOrdersRepository,
} from '../p2p-orders.repository';

export const order = (
  orderNo: string,
  overrides: Partial<P2pOrderData> = {},
): P2pOrderData => ({
  orderNo,
  side: 'sell',
  coin: { amountMinor: 41_000, currency: 'USDT' },
  fiat: { amountMinor: 40_600, currency: 'USD' },
  orderedAt: '2026-12-16T03:48:30.000Z',
  ...overrides,
});

/**
 * Contract tests: the same cases against every P2pOrdersRepository (in-memory with the unit
 * tests, Prisma against Postgres with `nx run api:test-int`).
 */
export function p2pOrdersRepositoryContract(
  name: string,
  /** Empty stores and the ids of two existing users. */
  make: () => Promise<{
    orders: P2pOrdersRepository;
    transactions: TransactionsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (P2pOrdersRepository contract)`, () => {
    let orders: P2pOrdersRepository;
    let transactions: TransactionsRepository;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      ({
        orders,
        transactions,
        userIds: [alice, bob],
      } = await make());
    });

    /** A real payment row: Postgres checks the foreign key. */
    const payment = (userId: string) =>
      transactions.create(userId, {
        source: 'wise',
        bookedAt: '2026-12-16T04:20:00.000Z',
        description: 'Received money',
        amount: { amountMinor: 40_600, currency: 'USD' },
        amountUahMinor: 1_624_000,
        category: 'income',
        isTransfer: false,
        mcc: null,
      });

    it('saves new orders once and finds them by number', async () => {
      await expect(orders.save(alice, [order('1'), order('2')])).resolves.toBe(
        2,
      );
      await expect(orders.save(alice, [order('2'), order('3')])).resolves.toBe(
        1,
      );
      const found = await orders.find(alice, ['1', '3', '9']);
      expect([...found.keys()].sort()).toEqual(['1', '3']);
      expect(found.get('1')).toEqual({ ...order('1'), transactionId: null });
      await expect(orders.find(alice, [])).resolves.toEqual(new Map());
    });

    it('lists unmatched orders oldest first', async () => {
      await orders.save(alice, [
        order('late', { orderedAt: '2026-12-16T05:00:00.000Z' }),
        order('early', { orderedAt: '2026-11-01T05:00:00.000Z' }),
      ]);
      expect((await orders.unlinked(alice)).map((o) => o.orderNo)).toEqual([
        'early',
        'late',
      ]);
    });

    it('links an order with one payment, once', async () => {
      await orders.save(alice, [order('1'), order('2')]);
      const paid = await payment(alice);
      await expect(orders.link(alice, '1', paid.id)).resolves.toBe(true);
      // The order is matched already; the payment belongs to order 1.
      await expect(orders.link(alice, '1', paid.id)).resolves.toBe(false);
      await expect(orders.link(alice, '2', paid.id)).resolves.toBe(false);
      await expect(orders.linkedTransactionIds(alice)).resolves.toEqual(
        new Set([paid.id]),
      );
      expect((await orders.unlinked(alice)).map((o) => o.orderNo)).toEqual([
        '2',
      ]);
      expect((await orders.find(alice, ['1'])).get('1')?.transactionId).toBe(
        paid.id,
      );
    });

    it("keeps users' orders apart", async () => {
      await orders.save(alice, [order('1')]);
      // Bob may have an order with the same number: it is his own row.
      await expect(orders.save(bob, [order('1')])).resolves.toBe(1);
      const paid = await payment(alice);
      await orders.link(alice, '1', paid.id);
      await expect(orders.unlinked(bob)).resolves.toHaveLength(1);
      await expect(orders.linkedTransactionIds(bob)).resolves.toEqual(
        new Set(),
      );
      await expect(orders.link(bob, 'none', paid.id)).resolves.toBe(false);
    });
  });
}
