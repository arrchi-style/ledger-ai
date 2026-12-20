import type { Money } from '@ledger-ai/shared/models';

/**
 * Moves between the user's own Monobank cards: black → white, or buying dollars with hryvnias.
 * Each one is two rows on two statements, money out on one card and the same money in on the
 * other, in the same second or close to it. Left alone they count as spending plus income.
 */

/** Both halves of a move are booked this close together. */
export const OWN_TRANSFER_WINDOW_MS = 2 * 60_000;
/**
 * Between currencies the halves are priced differently (the bank's rate on one card, the NBU
 * rate of the day on the other), so their UAH amounts may differ by this share.
 */
export const CROSS_CURRENCY_TOLERANCE = 0.03;

export interface TransferCandidate {
  readonly id: string;
  readonly bookedAt: string;
  /** What the operation was, in its own currency (both halves often show the same money). */
  readonly amount: Money;
  readonly amountUahMinor: number;
}

export type TransferMatch = 'exact' | 'cross-currency';

export interface TransferPair {
  readonly out: TransferCandidate;
  readonly in: TransferCandidate;
  readonly match: TransferMatch;
}

/**
 * How out and in could be two halves of one move, or null.
 * - exact: the same money on both rows, read one of three ways:
 *   - the same operation amount out and in (−2 000 UAH black / +2 000 UAH white);
 *   - an exchange as Monobank writes it: the hryvnia card's row is in the bought currency
 *     (−100 USD) and the dollar card's row is in hryvnias (+4 150 UAH), so the hryvnias that
 *     left one card are the operation amount of the other (the same the other way when selling);
 * - cross-currency: different operation currencies, UAH amounts within the tolerance.
 *
 * The UAH side of an exchange is the hryvnia card's own amount, exact; the foreign card's UAH
 * amount is the NBU estimate, so it is never compared exactly.
 */
export function matchOf(
  out: TransferCandidate,
  into: TransferCandidate,
): TransferMatch | null {
  if (out.amountUahMinor >= 0 || into.amountUahMinor <= 0) return null;
  const gap = Math.abs(Date.parse(out.bookedAt) - Date.parse(into.bookedAt));
  if (gap > OWN_TRANSFER_WINDOW_MS) return null;
  if (out.amount.currency === into.amount.currency)
    return -out.amount.amountMinor === into.amount.amountMinor ? 'exact' : null;
  // Hryvnias out of a UAH card = the operation amount on the foreign card, and back.
  const bought =
    into.amount.currency === 'UAH' &&
    -out.amountUahMinor === into.amount.amountMinor;
  const sold =
    out.amount.currency === 'UAH' &&
    -out.amount.amountMinor === into.amountUahMinor;
  if (bought || sold) return 'exact';
  const [sent, received] = [-out.amountUahMinor, into.amountUahMinor];
  return Math.abs(sent - received) <=
    CROSS_CURRENCY_TOLERANCE * Math.max(sent, received)
    ? 'cross-currency'
    : null;
}

/**
 * The pairs among the rows, each row in at most one. Exact matches first, then the closest in
 * time, so a row with two possible partners takes the likelier one. Rows sorted by time keep
 * the scan to the window around each row.
 *
 * A purchase cancelled within the window (−100 then +100 on the same card) pairs as well; that
 * is harmless: both halves stop counting, and together they were zero anyway.
 */
export function pairOwnTransfers(
  rows: readonly TransferCandidate[],
): TransferPair[] {
  const sorted = [...rows].sort((a, b) => a.bookedAt.localeCompare(b.bookedAt));
  const options: (TransferPair & { gap: number })[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const at = Date.parse(sorted[i].bookedAt);
    for (let j = i + 1; j < sorted.length; j++) {
      const gap = Date.parse(sorted[j].bookedAt) - at;
      if (gap > OWN_TRANSFER_WINDOW_MS) break;
      const [a, b] = [sorted[i], sorted[j]];
      const [out, into] = a.amountUahMinor < 0 ? [a, b] : [b, a];
      const match = matchOf(out, into);
      if (match) options.push({ out, in: into, match, gap });
    }
  }
  options.sort(
    (x, y) =>
      Number(x.match !== 'exact') - Number(y.match !== 'exact') ||
      x.gap - y.gap,
  );
  const used = new Set<string>();
  const pairs: TransferPair[] = [];
  for (const { out, in: into, match } of options) {
    if (used.has(out.id) || used.has(into.id)) continue;
    used.add(out.id).add(into.id);
    pairs.push({ out, in: into, match });
  }
  return pairs;
}
