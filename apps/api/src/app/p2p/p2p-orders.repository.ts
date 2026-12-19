import type { Money } from '@ledger-ai/shared/models';

/** A completed Binance P2P trade as the import keeps it: its fiat side, nothing about the other person. */
export interface P2pOrderData {
  readonly orderNo: string;
  /** Buy: the user paid fiat and got coins. Sell: the user gave coins and got fiat. */
  readonly side: 'buy' | 'sell';
  /** Positive. */
  readonly coin: Money;
  /** Positive: what changed hands in fiat. */
  readonly fiat: Money;
  /** UTC ISO: when the order was opened. */
  readonly orderedAt: string;
}

export interface StoredP2pOrder extends P2pOrderData {
  /** The payment this trade was matched with, or null while none is found. */
  readonly transactionId: string | null;
}

/**
 * Storage for P2P orders. Same tenant boundary as transactions: every method takes the owner's
 * id and only touches that user's orders.
 */
export abstract class P2pOrdersRepository {
  /** The stored orders among these order numbers. */
  abstract find(
    userId: string,
    orderNos: readonly string[],
  ): Promise<Map<string, StoredP2pOrder>>;
  /** Saves new orders, skipping any already stored. Returns how many were new. Safe to call twice. */
  abstract save(
    userId: string,
    orders: readonly P2pOrderData[],
  ): Promise<number>;
  /** Orders without a payment yet, oldest first. */
  abstract unlinked(userId: string): Promise<StoredP2pOrder[]>;
  /** Payments already matched with an order: no other order may take them. */
  abstract linkedTransactionIds(userId: string): Promise<Set<string>>;
  /**
   * Matches the order with the payment. False when the order is already matched or the payment
   * already belongs to another order (two imports racing): nothing changes then.
   */
  abstract link(
    userId: string,
    orderNo: string,
    transactionId: string,
  ): Promise<boolean>;
}
