import type { CategoryId } from './category';
import type { Money } from './money';
import type { SourceId } from './source';

/** Sources with a statement parser. */
export const IMPORT_SOURCES = [
  'monobank',
  'wise',
  'binance',
] as const satisfies readonly SourceId[];
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/**
 * Every file the import reads: the statements above, plus the Binance P2P order history. That
 * one holds no transactions of its own (its coin side is already in the transaction history):
 * it gives the fiat side of each trade, so the matching Wise credit or Monobank payment becomes
 * an own transfer instead of income or spending.
 */
export const IMPORT_FORMATS = [...IMPORT_SOURCES, 'binance-p2p'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export const IMPORT_FORMAT_INFO: Readonly<
  Record<ImportFormat, { readonly label: string; readonly bank: string }>
> = {
  monobank: { label: 'Monobank statement', bank: 'Monobank' },
  wise: { label: 'Wise statement', bank: 'Wise' },
  binance: { label: 'Binance transaction history', bank: 'Binance' },
  'binance-p2p': { label: 'Binance P2P order history', bank: 'Binance' },
};

/**
 * What a file cannot say about itself, sent next to it. Binance and Wise write local times
 * without saying the zone: Binance the one picked at export, Wise the one it was exported in
 * (both the device's by default: UTC+8 in Bali).
 */
export interface ImportOptions {
  /** Offset of the statement's times from UTC, in minutes: 480 for UTC+8. Default 0. */
  readonly utcOffsetMinutes?: number;
}
/** UTC−12:00 … UTC+14:00, the range of real time zones. */
export const UTC_OFFSET_MINUTES = { min: -720, max: 840 } as const;

/** Formats whose times need the user to say the time zone (Monobank gives Kyiv time). */
export const FORMATS_WITH_TIME_ZONE: readonly ImportFormat[] = [
  'binance',
  'binance-p2p',
  'wise',
];

/** Largest statement accepted, in bytes. A year of Monobank rows is far below 1 MB. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/**
 * Most files picked for one import. Each is still its own request (short, at most 2 MB): a year
 * of Wise is one file per currency, plus Monobank and Binance, well under this.
 */
export const MAX_IMPORT_FILES = 20;

/** Why a line could not be read, for the client to say in its language. */
export const IMPORT_LINE_ERROR_CODES = [
  'empty-file',
  'not-a-header',
  'invalid-card-currency',
  'column-count',
  'invalid-date',
  'invalid-amount',
  'invalid-currency',
  'invalid-balance',
  'invalid-fee',
  'invalid-mcc',
  'invalid-transfer-id',
  'invalid-order-number',
  'duplicate-order-number',
  'invalid-coin',
  'invalid-asset',
  'invalid-fiat-currency',
  'unsupported-operation',
  'unsupported-order-type',
  'amount-too-small',
  'nbu-rate-not-published',
  'nbu-no-rate',
] as const;
export type ImportLineErrorCode = (typeof IMPORT_LINE_ERROR_CODES)[number];

/** Details some codes carry. */
export interface ImportLineErrorParams {
  /** `not-a-header`: the format the header was checked against. */
  readonly format?: ImportFormat;
  /** `column-count`: columns in the header and in this line. */
  readonly expected?: number;
  readonly got?: number;
  /** `nbu-rate-not-published`: the Kyiv booking day, YYYY-MM-DD. */
  readonly day?: string;
  /** `nbu-no-rate`: the currency NBU does not quote (a code, not free text). */
  readonly currency?: string;
}

/**
 * A line that could not be read. Only the line number and a reason, never free text from the
 * file: errors are shown in the UI and may end up in logs. `reason` is the code in English.
 */
export interface ImportLineError {
  readonly line: number;
  readonly code: ImportLineErrorCode;
  readonly reason: string;
  readonly params?: ImportLineErrorParams;
}

export interface ImportPreviewRow {
  readonly line: number;
  readonly bookedAt: string;
  readonly description: string;
  readonly amount: Money;
  readonly amountUahMinor: number;
  /** After the user's rules: what will be stored. */
  readonly category: CategoryId;
  /** An own transfer (from the statement itself or a rule): not counted as spending. */
  readonly isTransfer: boolean;
  /** A payment that came back, or the money returned (see `Transaction.returned`). */
  readonly returned: boolean;
  /** Already in the database, or an earlier line of the same file: will be skipped. */
  readonly duplicate: boolean;
  /**
   * P2P order history only: the payment this trade was matched with (a Wise credit, a Monobank
   * debit), or null when none is imported yet. Absent for statements.
   */
  readonly match?: P2pMatch | null;
}

/** The fiat side of a P2P trade, as stored. */
export interface P2pMatch {
  readonly source: SourceId;
  readonly bookedAt: string;
  readonly description: string;
}

/**
 * Why the import picked a wallet for a statement:
 * - `overlap`: rows of the file are already stored, all in this wallet;
 * - `balance`: the file's balances continue the stored rows of this wallet (and of no other);
 * - `only-one`: the only wallet of this bank and currency.
 */
export const WALLET_REASONS = ['overlap', 'balance', 'only-one'] as const;
export type WalletReason = (typeof WALLET_REASONS)[number];

/**
 * The wallet a statement goes to: the user picks one of `source` and `currency`, the suggested
 * one picked for them. Only for a Monobank card: Wise and Binance rows go to a wallet per
 * currency, made when first needed.
 */
export interface ImportWallet {
  /** Null: no rule decided, the user picks or creates one. */
  readonly suggestedId: string | null;
  readonly reason: WalletReason | null;
  readonly source: SourceId;
  /** The card's currency, from the statement. */
  readonly currency: string;
}

/** What an import would do. Nothing is written yet. */
export interface ImportPreview {
  /** What the file was recognized as. Named `source` on the wire, as when there were only banks. */
  readonly source: ImportFormat;
  readonly rows: readonly ImportPreviewRow[];
  readonly errors: readonly ImportLineError[];
  readonly newCount: number;
  readonly duplicateCount: number;
  /** Absent: the rows' wallets need no choice (Wise, Binance) or there are none (P2P orders). */
  readonly wallet?: ImportWallet;
}

export interface ImportResult {
  readonly inserted: number;
  /** Rows skipped because they were already imported. */
  readonly duplicates: number;
  readonly errors: readonly ImportLineError[];
  /**
   * P2P trades matched with their payment during this import, whichever file came in: the P2P
   * order history, or the statement that holds the payments. Absent = 0.
   */
  readonly linked?: number;
  /**
   * Moves between the user's own Monobank cards found during this import (black → white, buying
   * dollars with hryvnias), both halves marked as own transfers. Absent = 0.
   */
  readonly transfers?: number;
  /**
   * Rows already stored that this import put in its wallet: imported before wallets, or into
   * another wallet by mistake. Absent = 0.
   */
  readonly moved?: number;
}
