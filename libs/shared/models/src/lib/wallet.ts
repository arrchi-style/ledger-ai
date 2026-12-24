import { SourceId } from './source';

/**
 * Where a transaction's money sat: one card or balance, e.g. a black and a white UAH card of the
 * same bank, or a Wise EUR balance. Named `Wallet` because `account` is the user's profile.
 */
export interface Wallet {
  readonly id: string;
  readonly source: SourceId;
  /**
   * The card's or balance's currency ('UAH', 'USDT'). Null: rows in any currency, as cash typed
   * in by hand.
   */
  readonly currency: string | null;
  /** Unique per user, 1–40 characters. */
  readonly name: string;
}

export const MAX_WALLET_NAME_LENGTH = 40;
