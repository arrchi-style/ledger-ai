import type { Wallet, WalletReason } from '@ledger-ai/shared/models';
import type { WalletBalances } from '../transactions/transactions.repository';

/** A statement row as the balance chain sees it. */
export interface BalanceRow {
  readonly bookedAt: string;
  /** The card balance after the row; null when the bank did not give one. */
  readonly balanceMinor: number | null;
  /** What left or reached the card, in the card's currency. */
  readonly cardAmountMinor: number;
}

/**
 * Where a statement starts and ends: its first and last booking instants, the balance before
 * its first row and after its last one. Sets, because rows booked at the same instant come in
 * no order we can trust, so each of them may be the first (or the last).
 */
export interface StatementEdges {
  readonly from: string;
  readonly to: string;
  readonly opening: ReadonlySet<number>;
  readonly closing: ReadonlySet<number>;
}

export function statementEdges(
  rows: readonly BalanceRow[],
): StatementEdges | null {
  const withBalance = rows.filter(
    (r): r is BalanceRow & { balanceMinor: number } => r.balanceMinor !== null,
  );
  if (withBalance.length === 0) return null;
  const times = withBalance.map((r) => Date.parse(r.bookedAt));
  const first = Math.min(...times);
  const last = Math.max(...times);
  const at = (t: number) => withBalance.filter((_, i) => times[i] === t);
  return {
    from: new Date(first).toISOString(),
    to: new Date(last).toISOString(),
    opening: new Set(at(first).map((r) => r.balanceMinor - r.cardAmountMinor)),
    closing: new Set(at(last).map((r) => r.balanceMinor)),
  };
}

export interface WalletSuggestion {
  readonly suggestedId: string | null;
  readonly reason: WalletReason | null;
}

const none: WalletSuggestion = { suggestedId: null, reason: null };

/**
 * The wallet a card statement most likely belongs to, among `candidates` (the user's wallets
 * of the statement's bank and currency). Each rule speaks only when its answer is unambiguous;
 * otherwise the next one is asked, and in the end the user:
 *   1. overlap: the stored rows the file repeats are all in one wallet;
 *   2. balance: the balance before the file is the one after a wallet's last row before it, or
 *      the balance after the file is the one before a wallet's first row after it: two cards
 *      with the same balance at that moment are a tie, and a tie says nothing;
 *   3. only-one: there is a single candidate.
 */
export function suggestWallet(
  edges: StatementEdges | null,
  candidates: readonly Wallet[],
  stored: {
    /** The wallets of the file's rows already stored (null: stored without one). */
    readonly overlap: ReadonlySet<string | null>;
    readonly balances: readonly WalletBalances[];
  },
): WalletSuggestion {
  const ids = new Set(candidates.map((w) => w.id));

  const overlapping = [...stored.overlap].filter(
    (id): id is string => id !== null,
  );
  if (overlapping.length === 1 && ids.has(overlapping[0]))
    return { suggestedId: overlapping[0], reason: 'overlap' };

  if (edges) {
    const chained = stored.balances.filter(
      ({ walletId, before, after }) =>
        ids.has(walletId) &&
        ((before !== null && edges.opening.has(before.balanceMinor)) ||
          (after !== null &&
            after.amountMinor !== null &&
            edges.closing.has(after.balanceMinor - after.amountMinor))),
    );
    if (chained.length === 1)
      return { suggestedId: chained[0].walletId, reason: 'balance' };
  }

  if (candidates.length === 1)
    return { suggestedId: candidates[0].id, reason: 'only-one' };
  return none;
}
