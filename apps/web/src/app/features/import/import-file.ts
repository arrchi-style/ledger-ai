import {
  FORMATS_WITH_TIME_ZONE,
  type ImportPreview,
  type ImportResult,
} from '@ledger-ai/shared/models';

/**
 * One picked file. Its state is a discriminated union, so impossible states stay out: no result
 * without a preview, no preview while the file is still being read.
 */
export type FileState =
  /** Waits its turn: the page reads one file at a time. */
  | { readonly kind: 'queued' }
  | { readonly kind: 'reading' }
  /** The server could not read it (unknown format, not UTF-8, too big): it can only be removed. */
  | { readonly kind: 'unreadable'; readonly message: string }
  /** `error`: the last import attempt failed; trying again is safe (imports are idempotent). */
  | {
      readonly kind: 'ready';
      readonly preview: ImportPreview;
      readonly error?: string;
    }
  | { readonly kind: 'importing'; readonly preview: ImportPreview }
  | {
      readonly kind: 'imported';
      readonly preview: ImportPreview;
      readonly result: ImportResult;
    };

export interface FileItem {
  readonly id: number;
  readonly file: File;
  /** Sent with every request; the server uses it only for statements that need it (Binance). */
  readonly utcOffset: number;
  readonly state: FileState;
}

/** What one "Import" run did, across all its files. */
export interface ImportRunSummary {
  readonly files: number;
  /** Transactions added, from statements. */
  readonly inserted: number;
  /** P2P orders added, from order histories: not transactions. */
  readonly orders: number;
  readonly duplicates: number;
  /** P2P trades matched with their payment. */
  readonly linked: number;
  /** Moves between own cards marked as transfers. */
  readonly transfers: number;
  readonly failed: number;
}

/** Same name, size and modification time: the same file picked again. */
export const fileKey = (f: File): string =>
  `${f.name}|${f.size}|${f.lastModified}`;

/** The server has not answered for this file yet: it waits, or it is being read now. */
export const isUnread = (item: FileItem): boolean =>
  item.state.kind === 'queued' || item.state.kind === 'reading';

export function previewOf(item: FileItem): ImportPreview | null {
  return 'preview' in item.state ? item.state.preview : null;
}

export function resultOf(item: FileItem): ImportResult | null {
  return item.state.kind === 'imported' ? item.state.result : null;
}

/** Why the last import of this file failed, if it did. */
export function importErrorOf(item: FileItem): string | null {
  return item.state.kind === 'ready' ? (item.state.error ?? null) : null;
}

/** Why the server could not read this file, if it could not. */
export function unreadableMessageOf(item: FileItem): string | null {
  return item.state.kind === 'unreadable' ? item.state.message : null;
}

/** Asked once the server has recognized a statement whose times need it (Binance, Wise). */
export function needsTimeZone(item: FileItem): boolean {
  const source = previewOf(item)?.source;
  return source !== undefined && FORMATS_WITH_TIME_ZONE.includes(source);
}
