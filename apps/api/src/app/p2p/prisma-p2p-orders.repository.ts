import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type P2pOrder as P2pOrderRow,
} from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  P2pOrderData,
  P2pOrdersRepository,
  StoredP2pOrder,
} from './p2p-orders.repository';

function toOrder(row: P2pOrderRow): StoredP2pOrder {
  return {
    orderNo: row.orderNo,
    side: row.side === 'buy' ? 'buy' : 'sell', // CHECK allows only these two
    coin: {
      amountMinor: Number(row.coinAmountMinor),
      currency: row.coinCurrency,
    },
    fiat: {
      amountMinor: Number(row.fiatAmountMinor),
      currency: row.fiatCurrency,
    },
    orderedAt: row.orderedAt.toISOString(),
    transactionId: row.transactionId,
  };
}

@Injectable()
export class PrismaP2pOrdersRepository extends P2pOrdersRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async find(userId: string, orderNos: readonly string[]) {
    if (orderNos.length === 0) return new Map<string, StoredP2pOrder>();
    const rows = await this.prisma.p2pOrder.findMany({
      where: { userId, orderNo: { in: [...orderNos] } },
    });
    return new Map(rows.map((r) => [r.orderNo, toOrder(r)]));
  }

  async save(userId: string, orders: readonly P2pOrderData[]) {
    if (orders.length === 0) return 0;
    const { count } = await this.prisma.p2pOrder.createMany({
      data: orders.map((o) => ({
        userId,
        orderNo: o.orderNo,
        side: o.side,
        coinAmountMinor: o.coin.amountMinor,
        coinCurrency: o.coin.currency,
        fiatAmountMinor: o.fiat.amountMinor,
        fiatCurrency: o.fiat.currency,
        orderedAt: new Date(o.orderedAt),
      })),
      skipDuplicates: true,
    });
    return count;
  }

  async unlinked(userId: string) {
    const rows = await this.prisma.p2pOrder.findMany({
      where: { userId, transactionId: null },
      orderBy: [{ orderedAt: 'asc' }, { orderNo: 'asc' }],
    });
    return rows.map(toOrder);
  }

  async linkedTransactionIds(userId: string) {
    const rows = await this.prisma.p2pOrder.findMany({
      where: { userId, transactionId: { not: null } },
      select: { transactionId: true },
    });
    return new Set(
      rows.map((r) => r.transactionId).filter((id) => id !== null),
    );
  }

  async link(userId: string, orderNo: string, transactionId: string) {
    try {
      // Only an unmatched order changes; the unique index refuses a payment that is taken.
      const { count } = await this.prisma.p2pOrder.updateMany({
        where: { userId, orderNo, transactionId: null },
        data: { transactionId },
      });
      return count === 1;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        return false;
      throw error;
    }
  }
}
