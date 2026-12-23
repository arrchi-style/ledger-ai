import type {
  ImportLineErrorCode,
  ImportLineErrorParams,
} from '@ledger-ai/shared/models';
import { lineError } from './line-error';
import type { CategoryId } from '@ledger-ai/shared/models';
import { isCurrencyCode, type ImportOptions } from '@ledger-ai/shared/models';
import { parseCsv } from './csv';
import { toMinor } from './decimal';
import { bestCheck, type HeaderCheck } from './header-check';
import type { ParseError, ParsedRow, ParseResult } from './parsed-row';

/**
 * Wise balance statement (CSV, one file per currency balance) → normalized rows.
 *
 * Shape checked with tools/csv-shape.mjs on real USD and IDR statements, 2026-12-19: 23 columns,
 * "TransferWise ID" like TRANSFER-123456789, "Date Time" as dd-mm-yyyy hh:mm:ss.sss,
 * Transaction Type DEBIT / CREDIT, Transaction Details Type such as TRANSFER or CONVERSION.
 *
 * Fees. Wise exports them two ways ("show fees separately" in the export form):
 *   - included: one row; Amount already has the fee in it, "Total fees" says how much;
 *   - separately: the operation row plus its own row "FEE-<operation id>".
 * Both are brought to ONE canonical form: the operation without its fee, plus a fee row
 * "FEE-<id>" described as "Wise fee". The fee has to be a row of its own: a conversion between
 * two of the user's balances is an own transfer (not spending), but the fee paid for it IS
 * spending, and folding it into the transfer would hide it. Same rows and same ids either way,
 * so a file of each kind can be imported over each other without duplicates.
 */
const COLUMNS = {
  id: 'TransferWise ID',
  dateTime: 'Date Time',
  amount: 'Amount',
  currency: 'Currency',
  description: 'Description',
  balance: 'Running Balance',
  fees: 'Total fees',
  type: 'Transaction Type',
  detailsType: 'Transaction Details Type',
} as const;
/** Used when present; an older export without them still parses. */
const OPTIONAL_COLUMNS = { merchant: 'Merchant' } as const;

type Column = keyof typeof COLUMNS | keyof typeof OPTIONAL_COLUMNS;

const FEE_PREFIX = 'FEE-';
export const WISE_FEE_DESCRIPTION = 'Wise fee';

/** "14-11-2026 09:15:00.123". */
const DATE_TIME =
  /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/;

/**
 * Wise writes local wall-clock time and does not say which zone. Not UTC: checked 2026-12-19 on
 * a real USD statement exported in Bali against six Binance P2P orders paid into it, whose
 * times are known. Every Wise credit sat exactly 8 h after the order read as UTC, and 1–80 min
 * after it read as UTC+8, always just before Binance released the coins, as it must be. So the
 * user says the zone (`utcOffsetMinutes`, the device's by default), as for Binance.
 * Dedup keys on the Wise id, not the time, so a re-import in another zone adds no duplicates.
 */
function wiseTimeToUtcIso(
  raw: string,
  utcOffsetMinutes: number,
): string | undefined {
  const m = DATE_TIME.exec(raw.trim());
  if (!m) return undefined;
  const [day, month, year, hour, minute, second] = m.slice(1, 7).map(Number);
  const ms = Number((m[7] ?? '0').padEnd(3, '0'));
  const date = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second, ms),
  );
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

/** What the statement itself says about a row; the user's rules can override both. */
function classify(
  detailsType: string,
  amountMinor: number,
): { category: CategoryId; isTransfer: boolean } {
  // Money moved between two of the user's own Wise balances (USD → IDR).
  if (detailsType === 'CONVERSION')
    return { category: 'transfers', isTransfer: true };
  // Topping up Wise from the user's own card or bank.
  if (detailsType === 'MONEY_ADDED')
    return { category: 'transfers', isTransfer: true };
  // Paying a person or a card payment: spending, category unknown until AI or a rule says.
  // Money in (a payment received, a deposit to account details): income.
  return amountMinor < 0
    ? { category: 'other', isTransfer: false }
    : { category: 'income', isTransfer: false };
}

function findColumns(
  header: readonly string[],
): Partial<Record<Column, number>> | undefined {
  const names = header.map((h) => h.trim());
  const found: Partial<Record<Column, number>> = {};
  for (const [key, name] of Object.entries(COLUMNS)) {
    const index = names.indexOf(name);
    if (index === -1) return undefined;
    found[key as Column] = index;
  }
  for (const [key, name] of Object.entries(OPTIONAL_COLUMNS)) {
    const index = names.indexOf(name);
    if (index !== -1) found[key as Column] = index;
  }
  return found;
}

/**
 * The "fees shown separately" export appends the fee to the operation's description:
 * "Sent money to X (fee: 9,500.00 IDR)". Dropped, so both export styles give the same text and
 * a rule saved on one matches rows from the other. (Checked on real files, 2026-12-19.)
 */
const FEE_NOTE = / \(fee: [\d,]+(?:\.\d+)? [A-Z]{3,4}\)$/;
const withoutFeeNote = (description: string) =>
  description.replace(FEE_NOTE, '');

/** Which Wise columns the header lacks. */
export function checkWiseHeader(header: readonly string[]): HeaderCheck {
  return bestCheck(header, [Object.values(COLUMNS)]);
}

interface RawRow {
  readonly line: number;
  readonly id: string;
  readonly bookedAt: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly description: string;
  readonly balanceMinor: number;
  readonly feeMinor: number;
  readonly detailsType: string;
}

/** Reads every record into a typed row, or an error with its line number. */
function readRows(
  text: string,
  { utcOffsetMinutes = 0 }: ImportOptions = {},
): {
  raw: RawRow[];
  errors: ParseError[];
} {
  const [header, ...records] = parseCsv(text);
  if (!header) return { raw: [], errors: [lineError(1, 'empty-file')] };
  const c = findColumns(header.fields);
  if (!c)
    return {
      raw: [],
      errors: [lineError(header.line, 'not-a-header', { format: 'wise' })],
    };

  const raw: RawRow[] = [];
  const errors: ParseError[] = [];
  const field = (fields: readonly string[], column: Column) => {
    const index = c[column];
    return index === undefined ? '' : fields[index].trim();
  };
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
    const id = field(fields, 'id');
    if (!/^[A-Z0-9_-]{1,64}$/.test(id)) {
      fail('invalid-transfer-id');
      continue;
    }
    const bookedAt = wiseTimeToUtcIso(
      field(fields, 'dateTime'),
      utcOffsetMinutes,
    );
    if (!bookedAt) {
      fail('invalid-date');
      continue;
    }
    const amountMinor = toMinor(field(fields, 'amount'));
    if (amountMinor == null || amountMinor === 0) {
      fail('invalid-amount');
      continue;
    }
    const currency = field(fields, 'currency');
    if (!isCurrencyCode(currency)) {
      fail('invalid-currency');
      continue;
    }
    const balanceMinor = toMinor(field(fields, 'balance'));
    if (balanceMinor == null) {
      fail('invalid-balance');
      continue;
    }
    const fee = toMinor(field(fields, 'fees'));
    if (fee === undefined || (fee !== null && fee < 0)) {
      fail('invalid-fee');
      continue;
    }
    // A card payment names the shop in Merchant; Description then reads "Card transaction of…".
    const merchant = field(fields, 'merchant');
    raw.push({
      line,
      id,
      bookedAt,
      amountMinor,
      currency,
      description: merchant || withoutFeeNote(field(fields, 'description')),
      balanceMinor,
      feeMinor: fee ?? 0,
      detailsType: field(fields, 'detailsType'),
    });
  }
  return { raw, errors };
}

/**
 * Dedup key. A Wise id is not unique even within one balance: a returned transfer comes back
 * as a CREDIT with the same id as the DEBIT that sent it. A conversion has the same id in both
 * currencies. So the key is id + currency + direction.
 */
const externalId = (id: string, currency: string, amountMinor: number) =>
  `${id}:${currency}:${amountMinor < 0 ? 'out' : 'in'}`;

export function parseWiseCsv(
  text: string,
  options: ImportOptions = {},
): ParseResult {
  const { raw, errors } = readRows(text, options);
  const ids = new Set(raw.map((r) => r.id));
  // When each operation (money out) happened: its fee row takes the same moment. The two
  // export styles stamp a separate fee row a little differently; the operation's time is stable.
  const sentAt = new Map(
    raw
      .filter((r) => r.amountMinor < 0 && !r.id.startsWith(FEE_PREFIX))
      .map((r) => [r.id, r.bookedAt]),
  );
  const rows: ParsedRow[] = [];

  const feeRow = (
    line: number,
    feeId: string,
    bookedAt: string,
    feeMinor: number,
    currency: string,
  ): ParsedRow => ({
    line,
    bookedAt: sentAt.get(feeId.slice(FEE_PREFIX.length)) ?? bookedAt,
    description: WISE_FEE_DESCRIPTION,
    mcc: null,
    amount: { amountMinor: -feeMinor, currency },
    amountUahMinor: currency === 'UAH' ? -feeMinor : null,
    balanceMinor: null,
    category: 'other',
    isTransfer: false,
    externalId: externalId(feeId, currency, -feeMinor),
  });

  for (const r of raw) {
    if (r.id.startsWith(FEE_PREFIX)) {
      // "Separately" export: already a fee row of its own. Amount is negative.
      rows.push(feeRow(r.line, r.id, r.bookedAt, -r.amountMinor, r.currency));
      continue;
    }
    // "Included" export: Amount has the fee in it. Take it out and give it a row of its own,
    // unless the file already has that row (then this Amount is without the fee).
    // Only money out pays a fee. On money in (a returned transfer) "Total fees" repeats the
    // original fee and the amount already includes its refund: it stays whole.
    const splitFee =
      r.amountMinor < 0 && r.feeMinor > 0 && !ids.has(FEE_PREFIX + r.id);
    const amountMinor = splitFee ? r.amountMinor + r.feeMinor : r.amountMinor;
    rows.push({
      line: r.line,
      bookedAt: r.bookedAt,
      description: r.description,
      mcc: null,
      amount: { amountMinor, currency: r.currency },
      amountUahMinor: r.currency === 'UAH' ? amountMinor : null,
      balanceMinor: r.balanceMinor,
      ...classify(r.detailsType, amountMinor),
      externalId: externalId(r.id, r.currency, amountMinor),
    });
    if (splitFee)
      rows.push(
        feeRow(r.line, FEE_PREFIX + r.id, r.bookedAt, r.feeMinor, r.currency),
      );
  }
  return { rows: markReturnedTransfers(rows), errors };
}

/**
 * A transfer the receiving bank rejected comes back as money in under the same Wise id (common
 * with Indonesian banks). The pair is no spending and no income: both rows are marked returned
 * (and so neutral), so neither summary is inflated. The money in takes the payment's category:
 * the list shows what the payment was for. The fee stays spending (it was paid), unless the
 * money that came back covers it too: then it was refunded and is returned as well.
 *
 * Only a pair inside one file is seen: a payment in November returned in December needs both
 * months in one statement (or a later cross-import check).
 */
function markReturnedTransfers(rows: ParsedRow[]): ParsedRow[] {
  const byKey = new Map(rows.map((r) => [r.externalId, r]));
  const returned = new Set<string>();
  const categoryOf = new Map<string, CategoryId>();
  for (const back of rows) {
    const key = back.externalId ?? '';
    if (!key.endsWith(':in') || key.startsWith(FEE_PREFIX)) continue;
    const base = key.slice(0, -':in'.length); // "TRANSFER-123:IDR"
    const out = byKey.get(`${base}:out`);
    if (!out) continue;
    returned.add(key).add(`${base}:out`);
    categoryOf.set(key, out.category);
    const feeKey = `${FEE_PREFIX}${base}:out`;
    const fee = -(byKey.get(feeKey)?.amount.amountMinor ?? 0);
    if (fee > 0 && back.amount.amountMinor === -out.amount.amountMinor + fee)
      returned.add(feeKey);
  }
  return rows.map((r) => {
    const key = r.externalId ?? '';
    if (!returned.has(key)) return r;
    const category = categoryOf.get(key) ?? r.category;
    return { ...r, category, isTransfer: true, returned: true };
  });
}

/** For tools/wise-check.ts: the rows as read, before fees are normalized. */
export const readWiseRows = readRows;
