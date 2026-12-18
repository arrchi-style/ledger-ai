import type { CategoryId, Money } from '@ledger-ai/shared/models';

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

/**
 * A problem with one line. Never carries values from the file (amounts, descriptions):
 * errors are shown in the UI and may reach logs.
 */
export interface ParseError {
  readonly line: number;
  readonly reason: string;
}

export interface ParseResult {
  readonly rows: readonly ParsedRow[];
  readonly errors: readonly ParseError[];
}
