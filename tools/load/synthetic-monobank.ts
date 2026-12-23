// Synthetic Monobank statements (English export) for the load test: made-up merchants, amounts
// and times from a seeded generator. No real data ever goes in here.

const HEADER =
  '"Date and time","Description","MCC","Card currency amount, (UAH)","Operation amount","Operation currency","Exchange rate","Commission, (UAH)","Cashback amount, (UAH)","Balance"';

const MERCHANTS: [string, string, number][] = [
  // description, MCC, typical spend in UAH
  ['Silpo', '5411', 900],
  ['ATB', '5411', 450],
  ['Novus', '5411', 1200],
  ['Aroma Kava', '5814', 95],
  ['Puzata Hata', '5812', 320],
  ['Uklon', '4121', 180],
  ['Bolt', '4121', 160],
  ['WOG', '5541', 1500],
  ['Apteka ANC', '5912', 380],
  ['Rozetka', '5732', 2600],
  ['Netflix', '4899', 280],
  ['Kyivstar', '4814', 250],
];

/** Mulberry32: small, fast, seeded, good enough for test data. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Operation {
  /** Kyiv wall-clock time, as Monobank writes it. */
  readonly at: Date;
  readonly description: string;
  readonly mcc: string;
  /** Kopecks, negative for money out. */
  readonly amountMinor: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
// The Date is used as a plain wall clock (its UTC fields), never as an instant.
const kyiv = (d: Date) =>
  `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
const uah = (minor: number) => (minor / 100).toFixed(2);

/** One card's statement: newest first, with a running balance, as Monobank exports it. */
export function toCsv(
  operations: readonly Operation[],
  openingMinor: number,
): string {
  const sorted = [...operations].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
  let balance = openingMinor;
  const lines = sorted.map((op) => {
    balance += op.amountMinor;
    const amount = uah(op.amountMinor);
    return `"${kyiv(op.at)}","${op.description}","${op.mcc}","${amount}","${amount}","UAH","—","—","—","${uah(balance)}"`;
  });
  return [HEADER, ...lines.reverse()].join('\n') + '\n';
}

/**
 * Two cards (black and white) over `from`..`to`: everyday spending on both, a salary on black,
 * and own transfers black → white twice a week (the same money out and in within seconds), so
 * the import's own-transfer matcher has pairs to mark.
 */
export function twoCards(
  seed: number,
  from: Date,
  to: Date,
  perDay: number,
): { black: Operation[]; white: Operation[] } {
  const random = rng(seed);
  const black: Operation[] = [];
  const white: Operation[] = [];
  for (let day = from.getTime(); day < to.getTime(); day += 86_400_000) {
    const date = new Date(day);
    const count = Math.round(perDay * (0.5 + random()));
    for (let i = 0; i < count; i++) {
      const [description, mcc, typical] =
        MERCHANTS[Math.floor(random() * MERCHANTS.length)];
      const at = new Date(day + Math.floor((8 + random() * 14) * 3_600_000));
      const amountMinor = -Math.round(typical * (0.4 + random() * 1.2) * 100);
      (random() < 0.7 ? black : white).push({
        at,
        description,
        mcc,
        amountMinor,
      });
    }
    if (date.getUTCDate() === 5)
      black.push({
        at: new Date(day + 10 * 3_600_000),
        description: 'Salary',
        mcc: '4829',
        amountMinor: 9_500_000,
      });
    if (date.getUTCDay() === 1 || date.getUTCDay() === 4) {
      const at = new Date(
        day + 12 * 3_600_000 + Math.floor(random() * 3_600_000),
      );
      const amountMinor = Math.round((500 + random() * 4500) * 100);
      black.push({
        at,
        description: 'To White card',
        mcc: '4829',
        amountMinor: -amountMinor,
      });
      white.push({
        at: new Date(at.getTime() + 3_000),
        description: 'From Black card',
        mcc: '4829',
        amountMinor,
      });
    }
  }
  return { black, white };
}
