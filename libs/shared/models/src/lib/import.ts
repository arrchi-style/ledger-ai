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

/** Sources whose statement times need the user to say the time zone. */
export const SOURCES_WITH_TIME_ZONE: readonly ImportSource[] = [
  'binance',
  'wise',
];

/** Largest statement accepted, in bytes. A year of Monobank rows is far below 1 MB. */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/**
 * Most files picked for one import. Each is still its own request (short, at most 2 MB): a year
 * of Wise is one file per currency, plus Monobank and Binance, well under this.
 */
export const MAX_IMPORT_FILES = 20;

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
