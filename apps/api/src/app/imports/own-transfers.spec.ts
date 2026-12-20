import {
  OWN_TRANSFER_WINDOW_MS,
  pairOwnTransfers,
  type TransferCandidate,
} from './own-transfers';

const at = (seconds: number) =>
  new Date(Date.UTC(2026, 10, 16, 10, 0, 0) + seconds * 1000).toISOString();

function row(
  id: string,
  seconds: number,
  amountUahMinor: number,
  amount = { amountMinor: amountUahMinor, currency: 'UAH' },
): TransferCandidate {
  return { id, bookedAt: at(seconds), amount, amountUahMinor };
}

const ids = (pairs: ReturnType<typeof pairOwnTransfers>) =>
  pairs.map((p) => [p.out.id, p.in.id, p.match]);

describe('pairOwnTransfers', () => {
  it('pairs black → white: the same hryvnias out and in, in the same second', () => {
    expect(
      ids(
        pairOwnTransfers([row('black', 0, -200_000), row('white', 0, 200_000)]),
      ),
    ).toEqual([['black', 'white', 'exact']]);
  });

  it('pairs buying dollars: −100 USD on the hryvnia card, +100 USD on the dollar card', () => {
    const uah = row('uah', 0, -415_000, {
      amountMinor: -10_000,
      currency: 'USD',
    });
    // The dollar side priced at the NBU rate: not the bank's 41.50.
    const usd = row('usd', 1, 412_000, {
      amountMinor: 10_000,
      currency: 'USD',
    });
    expect(ids(pairOwnTransfers([usd, uah]))).toEqual([
      ['uah', 'usd', 'exact'],
    ]);
  });

  it('pairs across currencies by the UAH amount, within 3 %', () => {
    const uah = row('uah', 0, -415_000);
    const usd = row('usd', 0, 405_000, {
      amountMinor: 10_000,
      currency: 'USD',
    });
    expect(ids(pairOwnTransfers([uah, usd]))).toEqual([
      ['uah', 'usd', 'cross-currency'],
    ]);
    const far = row('usd', 0, 380_000, { amountMinor: 9_000, currency: 'USD' });
    expect(pairOwnTransfers([uah, far])).toEqual([]);
  });

  it('leaves rows apart in time, of one sign, or of different money in one currency', () => {
    const windowSeconds = OWN_TRANSFER_WINDOW_MS / 1000;
    expect(
      pairOwnTransfers([
        row('a', 0, -200_000),
        row('b', windowSeconds + 1, 200_000),
      ]),
    ).toEqual([]);
    expect(
      pairOwnTransfers([row('a', 0, -200_000), row('b', 0, -200_000)]),
    ).toEqual([]);
    expect(
      pairOwnTransfers([row('a', 0, -200_000), row('b', 0, 199_999)]),
    ).toEqual([]);
  });

  it('uses each row once, the exact and closest partner first', () => {
    const out = row('out', 0, -200_000);
    const near = row('near', 5, 200_000);
    const far = row('far', 60, 200_000);
    const roughly = row('roughly', 1, 199_000, {
      amountMinor: 4_800,
      currency: 'USD',
    });
    expect(ids(pairOwnTransfers([far, roughly, out, near]))).toEqual([
      ['out', 'near', 'exact'],
    ]);
  });
});
