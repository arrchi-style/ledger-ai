import {
  P2pOrderData,
  P2pOrdersRepository,
  StoredP2pOrder,
} from './p2p-orders.repository';

/** For unit tests; the contract tests prove it behaves like the Prisma one. */
export class InMemoryP2pOrdersRepository extends P2pOrdersRepository {
  private orders: { userId: string; order: StoredP2pOrder }[] = [];

  private own(userId: string): StoredP2pOrder[] {
    return this.orders.filter((o) => o.userId === userId).map((o) => o.order);
  }

  async find(userId: string, orderNos: readonly string[]) {
    const wanted = new Set(orderNos);
    return new Map(
      this.own(userId)
        .filter((o) => wanted.has(o.orderNo))
        .map((o) => [o.orderNo, o]),
    );
  }

  async save(userId: string, orders: readonly P2pOrderData[]) {
    let inserted = 0;
    for (const order of orders) {
      if (this.own(userId).some((o) => o.orderNo === order.orderNo)) continue;
      const { orderNo, side, coin, fiat, orderedAt } = order;
      this.orders.push({
        userId,
        order: { orderNo, side, coin, fiat, orderedAt, transactionId: null },
      });
      inserted++;
    }
    return inserted;
  }

  async unlinked(userId: string) {
    return this.own(userId)
      .filter((o) => o.transactionId === null)
      .sort((a, b) => a.orderedAt.localeCompare(b.orderedAt));
  }

  async linkedTransactionIds(userId: string) {
    return new Set(
      this.own(userId)
        .map((o) => o.transactionId)
        .filter((id) => id !== null),
    );
  }

  async link(userId: string, orderNo: string, transactionId: string) {
    const entry = this.orders.find(
      (o) => o.userId === userId && o.order.orderNo === orderNo,
    );
    // The unique index on transaction_id is global, as in Postgres.
    const taken = this.orders.some(
      (o) => o.order.transactionId === transactionId,
    );
    if (!entry || entry.order.transactionId !== null || taken) return false;
    entry.order = { ...entry.order, transactionId };
    return true;
  }
}
