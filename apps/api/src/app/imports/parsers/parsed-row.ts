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
  /** What left the card, in UAH: the main amount everywhere in the app. */
  readonly amountUahMinor: number;
  /** Card balance after the operation; null if the bank does not give it. */
  readonly balanceMinor: number | null;
  readonly category: CategoryId;
}

/** Same shape the API returns: a line number and a reason, never values from the file. */
export type ParseError = ImportLineError;

export interface ParseResult {
  readonly rows: readonly ParsedRow[];
  readonly errors: readonly ParseError[];
}
