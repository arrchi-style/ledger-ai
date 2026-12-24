import type { Wallet } from '@ledger-ai/shared/models';
import type { WalletBalances } from '../transactions/transactions.repository';
import {
  type BalanceRow,
  statementEdges,
  suggestWallet,
} from './wallet-suggestion';

const black: Wallet = {
  id: 'black',
  source: 'monobank',
  currency: 'UAH',
  name: 'Mono Black',
};
const white: Wallet = { ...black, id: 'white', name: 'Mono White' };

const at = (day: number, hour = 12) =>
  `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

/** A statement of 1 000.00 → 700.00 over three days, newest first as Monobank lists it. */
const file: BalanceRow[] = [
  { bookedAt: at(12), balanceMinor: 700_00, cardAmountMinor: -100_00 },
  { bookedAt: at(11), balanceMinor: 800_00, cardAmountMinor: -100_00 },
  { bookedAt: at(10), balanceMinor: 900_00, cardAmountMinor: -100_00 },
];
const edges = statementEdges(file);

const noBalances = (...ids: string[]): WalletBalances[] =>
  ids.map((walletId) => ({ walletId, before: null, after: null }));

describe('statementEdges', () => {
  it('gives the balance before the first row and after the last one', () => {
    expect(edges).toEqual({
      from: at(10),
      to: at(12),
      opening: new Set([1_000_00]),
      closing: new Set([700_00]),
    });
  });

  it('keeps every candidate when rows share the first or last instant', () => {
    const tied = statementEdges([
      { bookedAt: at(10), balanceMinor: 900_00, cardAmountMinor: -100_00 },
      { bookedAt: at(10), balanceMinor: 850_00, cardAmountMinor: -50_00 },
    ]);
    expect(tied?.opening).toEqual(new Set([1_000_00, 900_00]));
    expect(tied?.closing).toEqual(new Set([900_00, 850_00]));
  });

  it('skips rows without a balance, and is null when none has one', () => {
    expect(
      statementEdges([
        { bookedAt: at(9), balanceMinor: null, cardAmountMinor: -1 },
        ...file,
      ])?.from,
    ).toBe(at(10));
    expect(
      statementEdges([
        { bookedAt: at(9), balanceMinor: null, cardAmountMinor: -1 },
      ]),
    ).toBeNull();
  });
});

describe('suggestWallet', () => {
  describe('overlap', () => {
    it('picks the one wallet the stored rows of the file are in', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(['white', null]),
          balances: noBalances('black', 'white'),
        }),
      ).toEqual({ suggestedId: 'white', reason: 'overlap' });
    });

    it('says nothing when the stored rows are in two wallets', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(['white', 'black']),
          balances: noBalances('black', 'white'),
        }),
      ).toEqual({ suggestedId: null, reason: null });
    });

    it('wins over the balance chain', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(['white']),
          balances: [
            {
              walletId: 'black',
              before: { balanceMinor: 1_000_00 },
              after: null,
            },
          ],
        }),
      ).toEqual({ suggestedId: 'white', reason: 'overlap' });
    });
  });

  describe('balance chain', () => {
    it('continues a wallet whose last earlier row left the opening balance', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(),
          balances: [
            {
              walletId: 'black',
              before: { balanceMinor: 1_000_00 },
              after: null,
            },
            {
              walletId: 'white',
              before: { balanceMinor: 1_234_00 },
              after: null,
            },
          ],
        }),
      ).toEqual({ suggestedId: 'black', reason: 'balance' });
    });

    it('goes before a wallet whose first later row started from the closing balance', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(),
          balances: [
            {
              walletId: 'white',
              before: null,
              // 650.00 after spending 50.00: it started from 700.00.
              after: { balanceMinor: 650_00, amountMinor: -50_00 },
            },
            {
              walletId: 'black',
              before: null,
              after: { balanceMinor: 650_00, amountMinor: null },
            },
          ],
        }),
      ).toEqual({ suggestedId: 'white', reason: 'balance' });
    });

    it('says nothing when both cards had that balance', () => {
      expect(
        suggestWallet(edges, [black, white], {
          overlap: new Set(),
          balances: [
            {
              walletId: 'black',
              before: { balanceMinor: 1_000_00 },
              after: null,
            },
            {
              walletId: 'white',
              before: null,
              after: { balanceMinor: 600_00, amountMinor: -100_00 },
            },
          ],
        }),
      ).toEqual({ suggestedId: null, reason: null });
    });

    it('ignores a statement without balances', () => {
      expect(
        suggestWallet(null, [black, white], {
          overlap: new Set(),
          balances: [],
        }),
      ).toEqual({ suggestedId: null, reason: null });
    });
  });

  describe('only one', () => {
    it('picks the only wallet of the bank and currency', () => {
      expect(
        suggestWallet(edges, [black], {
          overlap: new Set(),
          balances: noBalances('black'),
        }),
      ).toEqual({ suggestedId: 'black', reason: 'only-one' });
    });

    it('asks the user when there is none', () => {
      expect(
        suggestWallet(edges, [], { overlap: new Set([null]), balances: [] }),
      ).toEqual({ suggestedId: null, reason: null });
    });

    it('never suggests a stored row’s wallet that is not a candidate', () => {
      expect(
        suggestWallet(edges, [black], {
          overlap: new Set(['usd-card']),
          balances: noBalances('black'),
        }),
      ).toEqual({ suggestedId: 'black', reason: 'only-one' });
    });
  });
});
