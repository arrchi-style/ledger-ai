import type { CategoryId } from './category';
import type { Money } from './money';
import type { SourceId } from './source';

/** Sources with a statement parser. Binance joins when its parser exists. */
export const IMPORT_SOURCES = [
  'monobank',
  'wise',
] as const satisfies readonly SourceId[];
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** Largest statement accepted, in bytes. A year of Monobank rows is far below 1 MB. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/**
 * A line that could not be read. Only the line number and a reason, never values from the
 * file: errors are shown in the UI and may end up in logs.
 */
export interface ImportLineError {
  readonly line: number;
  readonly reason: string;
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
  /** Already in the database, or an earlier line of the same file: will be skipped. */
  readonly duplicate: boolean;
}

/** What an import would do. Nothing is written yet. */
export interface ImportPreview {
  readonly source: ImportSource;
  readonly rows: readonly ImportPreviewRow[];
  readonly errors: readonly ImportLineError[];
  readonly newCount: number;
  readonly duplicateCount: number;
}

export interface ImportResult {
  readonly inserted: number;
  /** Rows skipped because they were already imported. */
  readonly duplicates: number;
  readonly errors: readonly ImportLineError[];
}
