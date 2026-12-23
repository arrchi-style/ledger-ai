import type {
  ImportLineErrorCode,
  ImportLineErrorParams,
} from '@ledger-ai/shared/models';
import { lineError } from './line-error';
import type { CategoryId, ImportOptions } from '@ledger-ai/shared/models';
import { parseCsv } from './csv';
import { toMinorRounded } from './decimal';
import { bestCheck, type HeaderCheck } from './header-check';
import type { ParseError, ParsedRow, ParseResult } from './parsed-row';

/**
 * Binance account statement ("Transaction History" export: every coin, every wallet) → rows.
 *
 * Shape checked with tools/csv-shape.mjs on a real export, 2026-12-19: UTF-8 with BOM, CRLF,
 * 7 columns, headers in the app's language. Operations seen: Deposit, P2P Trading, and three
 * kinds of moves between the user's own Spot and Funding wallets. Coin: USDT.
 *
 * The user id column is never read: nothing from it is stored.
 */
const HEADERS = {
  uk: {
    time: 'Час',
    account: 'Акаунт',
    operation: 'Операція',
    coin: 'Монета',
    change: 'Змінити',
    remark: 'Примітка',
  },
  en: {
    time: 'UTC_Time',
    account: 'Account',
    operation: 'Operation',
    coin: 'Coin',
    change: 'Change',
    remark: 'Remark',
  },
} as const;

type Columns = Record<keyof (typeof HEADERS)['uk'], number>;

/**
 * Moves between two wallets of the same Binance account: every one is a pair of rows (−X from
 * one wallet, +X to the other) and changes nothing for the user, so they are left out entirely.
 */
const INTERNAL = new Set([
  'Transfer Between Spot and Funding',
  'Transfer Funds to Funding Wallet',
  'Transfer Funds to Spot',
  'Transfer Between Main and Funding Wallet',
]);

/** What each kept operation means. Anything else is an error, never a guess. */
const OPERATIONS: Readonly<
  Record<
    string,
    (amountMinor: number) => {
      description: string;
      category: CategoryId;
      isTransfer: boolean;
    }
  >
> = {
  // Coins arriving from outside: for this user, clients paying in USDT. A deposit from the
  // user's own wallet elsewhere can be marked as an own transfer in the row editor.
  Deposit: () => ({
    description: 'Binance deposit',
    category: 'income',
    isTransfer: false,
  }),
  // Buying or selling USDT for the user's own money with another person: the fiat side is a
  // Monobank payment or a Wise credit. Not spending, not income: an own transfer.
  'P2P Trading': (amountMinor) => ({
    description: amountMinor > 0 ? 'Binance P2P buy' : 'Binance P2P sell',
    category: 'transfers',
    isTransfer: true,
  }),
};

/** "2026-11-14 09:15:00". */
const TIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

/**
 * Binance writes wall-clock time in the zone picked at export (the device's by default) and does
 * not say which, so the user does: `utcOffsetMinutes` (480 for UTC+8). Getting it right matters
 * beyond display: a deposit's dedup key includes its time, and the same deposit exported once in
 * UTC+8 and once in UTC+2 must still be one row. Stored in UTC, it is.
 */
export function binanceTimeToUtcIso(
  raw: string,
  utcOffsetMinutes: number,
): string | undefined {
  const m = TIME.exec(raw.trim());
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    date.getUTCDate() !== day ||
    date.getUTCMonth() !== month - 1 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  )
    return undefined;
  return new Date(date.getTime() - utcOffsetMinutes * 60_000).toISOString();
}

function findColumns(header: readonly string[]): Columns | undefined {
  const names = header.map((h) => h.trim());
  for (const spec of Object.values(HEADERS)) {
    const columns = Object.fromEntries(
      Object.entries(spec).map(([key, name]) => [key, names.indexOf(name)]),
    ) as Columns;
    if (Object.values(columns).every((i) => i !== -1)) return columns;
  }
  return undefined;
}

/** Which Binance columns the header lacks, for its best-fitting language. */
export function checkBinanceHeader(header: readonly string[]): HeaderCheck {
  return bestCheck(
    header,
    Object.values(HEADERS).map((spec) => Object.values(spec)),
  );
}

export function parseBinanceCsv(
  text: string,
  { utcOffsetMinutes = 0 }: ImportOptions = {},
): ParseResult {
  const [header, ...records] = parseCsv(text);
  if (!header) return { rows: [], errors: [lineError(1, 'empty-file')] };
  const c = findColumns(header.fields);
  if (!c)
    return {
      rows: [],
      errors: [lineError(header.line, 'not-a-header', { format: 'binance' })],
    };

  const rows: ParsedRow[] = [];
  const errors: ParseError[] = [];
  // Rows identical in every field (two equal deposits in one second) are told apart by their
  // order of appearance, so an overlapping re-import still recognizes each of them.
  const seen = new Map<string, number>();

  for (const { line, fields } of records) {
    const fail = (code: ImportLineErrorCode, params?: ImportLineErrorParams) =>
      errors.push(lineError(line, code, params));
    if (fields.length !== header.fields.length) {
      fail('column-count', {
        expected: header.fields.length,
        got: fields.length,
      });
      continue;
    }
    const operation = fields[c.operation].trim();
    if (INTERNAL.has(operation)) continue;
    const meaning = OPERATIONS[operation];
    if (!meaning) {
      fail('unsupported-operation');
      continue;
    }
    const bookedAt = binanceTimeToUtcIso(fields[c.time], utcOffsetMinutes);
    if (!bookedAt) {
      fail('invalid-date');
      continue;
    }
    const coin = fields[c.coin].trim();
    if (!/^[A-Z0-9]{2,10}$/.test(coin)) {
      fail('invalid-coin');
      continue;
    }
    const amountMinor = toMinorRounded(fields[c.change]);
    if (amountMinor === undefined) {
      fail('invalid-amount');
      continue;
    }
    if (amountMinor === 0) {
      fail('amount-too-small');
      continue;
    }

    const account = fields[c.account].trim();
    const remark = fields[c.remark].trim();
    // A P2P row carries its order number: the key, and later the link to the P2P order export.
    const identity =
      operation === 'P2P Trading' && /^\d{6,30}$/.test(remark)
        ? `p2p:${remark}:${coin}`
        : [bookedAt, operation, account, coin, amountMinor].join('|');
    const occurrence = (seen.get(identity) ?? 0) + 1;
    seen.set(identity, occurrence);

    rows.push({
      line,
      bookedAt,
      ...meaning(amountMinor),
      mcc: null,
      amount: { amountMinor, currency: coin },
      amountUahMinor: null, // priced at the NBU rate on import (USDT as USD)
      balanceMinor: null,
      externalId: occurrence === 1 ? identity : `${identity}#${occurrence}`,
    });
  }
  return { rows, errors };
}
