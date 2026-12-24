import {
  FORMATS_WITH_TIME_ZONE,
  type ImportPreview,
  type ImportResult,
  type ImportWallet,
  type Wallet,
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
  /** A card statement's wallet, picked by the user or for them; null: none yet. */
  readonly walletId: string | null;
  /** The user picked `walletId` themselves: it is never replaced by a suggestion. */
  readonly walletChosen: boolean;
  /** Why making a new wallet for this file failed. */
  readonly walletError?: string;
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
  /** Stored rows put in the wallet of their statement. */
  readonly moved: number;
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

/** The wallet question of a card statement (Monobank), once read; null for any other file. */
export function walletAsked(item: FileItem): ImportWallet | null {
  return previewOf(item)?.wallet ?? null;
}

/** The user's wallets a file may go to: same bank and card currency. */
export function walletCandidates(
  asked: ImportWallet,
  wallets: readonly Wallet[],
): Wallet[] {
  return wallets.filter(
    (w) => w.source === asked.source && w.currency === asked.currency,
  );
}

/**
 * Fills the wallet of every card statement the user has not decided: the server's suggestion,
 * else the one wallet of its kind that no file above it uses. Two UAH cards picked together get
 * one each: pick black for the first, the second becomes white. A file nobody can tell stays null.
 */
export function fillWallets(
  items: readonly FileItem[],
  wallets: readonly Wallet[],
): FileItem[] {
  const filled: FileItem[] = [];
  for (const item of items) {
    const asked = walletAsked(item);
    if (!asked || item.walletChosen) {
      filled.push(item);
      continue;
    }
    // Decided files count wherever they are; filled ones only above this one.
    const used = new Set(
      [...filled, ...items.filter((i) => i.walletChosen)]
        .filter((i) => i !== item && i.walletId !== null)
        .map((i) => i.walletId),
    );
    const free = walletCandidates(asked, wallets).filter(
      (w) => !used.has(w.id),
    );
    const walletId =
      asked.suggestedId ?? (free.length === 1 ? free[0].id : null);
    filled.push(walletId === item.walletId ? item : { ...item, walletId });
  }
  return filled;
}

/**
 * Worth an import: new rows, or a card statement whose stored rows may belong to another
 * wallet than the one picked (all of them were in it only when the server said so).
 */
export function hasWorkToDo(item: FileItem): boolean {
  if (item.state.kind !== 'ready') return false;
  const { preview } = item.state;
  if (preview.newCount > 0) return true;
  const asked = preview.wallet;
  return (
    !!asked &&
    item.walletId !== null &&
    preview.duplicateCount > 0 &&
    !(asked.reason === 'overlap' && asked.suggestedId === item.walletId)
  );
}

/** A card statement can only be imported into a wallet. */
export function missingWallet(item: FileItem): boolean {
  return walletAsked(item) !== null && item.walletId === null;
}
