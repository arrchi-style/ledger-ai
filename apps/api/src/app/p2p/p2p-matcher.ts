import { Injectable } from '@nestjs/common';
import type { Transaction } from '@ledger-ai/shared/models';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { P2pOrderData, P2pOrdersRepository } from './p2p-orders.repository';

/**
 * Where a trade's payment may sit, around the moment the order was opened. Checked 2026-12-19
 * on six real sells paid into Wise USD: every credit came 1–80 min after the order (and before
 * Binance released the coins). A little room before for clock differences, three hours after
 * for slow payments and appeals; wider would invite another payment of the same round amount.
 */
const BEFORE_MS = 15 * 60_000;
const AFTER_MS = 3 * 60 * 60_000;

/**
 * Finds the payment each P2P trade came with: the Wise credit from the buyer of the user's USDT,
 * or the Monobank payment to the seller the user bought from. Same currency, exactly the order's
 * total (in for a sale, out for a purchase), inside the window; the closest in time wins, and
 * one payment settles one trade. Matched payments become own transfers: selling one's own USDT
 * is neither income nor spending.
 *
 * Runs after every import, so the order of imports does not matter: a P2P history imported
 * before the Wise statement is matched when the statement comes.
 */
@Injectable()
export class P2pMatcher {
  constructor(
    private readonly transactions: TransactionsRepository,
    private readonly orders: P2pOrdersRepository,
  ) {}

  /**
   * Read-only: the payment each order would be matched with, by order number. Orders are taken
   * oldest first, each skipping payments already matched (`taken`) or chosen for an earlier one.
   */
  async findPayments(
    userId: string,
    orders: readonly P2pOrderData[],
    taken: ReadonlySet<string> = new Set(),
  ): Promise<Map<string, Transaction>> {
    const used = new Set(taken);
    const found = new Map<string, Transaction>();
    const oldestFirst = [...orders].sort((a, b) =>
      a.orderedAt.localeCompare(b.orderedAt),
    );
    for (const order of oldestFirst) {
      const at = Date.parse(order.orderedAt);
      const candidates = await this.transactions.findByAmount(userId, {
        currency: order.fiat.currency,
        amountMinor:
          order.side === 'sell'
            ? order.fiat.amountMinor
            : -order.fiat.amountMinor,
        from: new Date(at - BEFORE_MS).toISOString(),
        to: new Date(at + AFTER_MS).toISOString(),
      });
      const distance = (t: Transaction) =>
        Math.abs(Date.parse(t.bookedAt) - at);
      const payment = candidates
        // The coin side lives on Binance; the payment is anywhere else (a bank, cash).
        .filter((t) => t.source !== 'binance' && !used.has(t.id))
        .sort((a, b) => distance(a) - distance(b))[0];
      if (!payment) continue;
      used.add(payment.id);
      found.set(order.orderNo, payment);
    }
    return found;
  }

  /** Matches every stored order that has no payment yet. Returns how many were matched now. */
  async linkAll(userId: string): Promise<number> {
    const unlinked = await this.orders.unlinked(userId);
    if (unlinked.length === 0) return 0;
    const taken = await this.orders.linkedTransactionIds(userId);
    const found = await this.findPayments(userId, unlinked, taken);
    let linked = 0;
    for (const [orderNo, payment] of found) {
      // The link first: the unique index settles two imports racing for the same payment, and
      // only the payment that was really linked is changed.
      if (!(await this.orders.link(userId, orderNo, payment.id))) continue;
      await this.transactions.update(userId, payment.id, {
        isTransfer: true,
        category: 'transfers',
      });
      linked++;
    }
    return linked;
  }
}
