import type {
  CategoryId,
  ImportLineError,
  Money,
} from '@ledger-ai/shared/models';

/** One statement operation, normalized; the import step turns it into a Transaction. */
export interface ParsedRow {
  /** Line in the file, for error messages and the import preview. */
  readonly line: number;
  /** UTC ISO date-time. */
  readonly bookedAt: string;
  readonly description: string;
  readonly mcc: number | null;
  /** What the merchant charged, in its currency (IDR in Bali). */
  readonly amount: Money;
  /**
   * What left the card, in UAH: the main amount everywhere in the app. Null when the statement
   * has no UAH amount (Wise, Binance): the import fills it in at the booking day's NBU rate.
   */
  readonly amountUahMinor: number | null;
  /**
   * The money to price at the NBU rate when `amountUahMinor` is null, if not `amount`: what left
   * a USD or EUR Monobank card, in the card's currency.
   */
  readonly priceIn?: Money;
  /** Card balance after the operation; null if the bank does not give it. */
  readonly balanceMinor: number | null;
  readonly category: CategoryId;
  /**
   * Known from the statement itself to be a move between the user's own accounts (a Wise
   * conversion between two of its balances). Absent = false; the user's rules may still set it.
   */
  readonly isTransfer?: boolean;
  /** A payment that came back, the money returned, or its refunded fee: see `Transaction.returned`. */
  readonly returned?: boolean;
  /**
   * The bank's own id for the operation, when the statement has one (Wise: "TRANSFER-123…").
   * Deduplication then keys on it instead of on the row's contents.
   */
  readonly externalId?: string;
}

/** Same shape the API returns: a line number and a reason, never values from the file. */
export type ParseError = ImportLineError;

export interface ParseResult {
  readonly rows: readonly ParsedRow[];
  readonly errors: readonly ParseError[];
  /** A statement of one card (Monobank): its currency, from the header. */
  readonly cardCurrency?: string;
}
