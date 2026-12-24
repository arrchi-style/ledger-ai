import {
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MAX_IMPORT_BYTES, MAX_IMPORT_FILES } from '@ledger-ai/shared/models';
import { ImportsApi } from '../../../core/data/imports-api';
import { WalletsService } from '../../../core/data/wallets.service';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { BusyIndicator } from '../../../shared/busy-indicator/busy-indicator';
import { ImportFileCard } from '../import-file-card/import-file-card';
import {
  fileKey,
  fillWallets,
  hasWorkToDo,
  isUnread,
  missingWallet,
  previewOf,
  walletAsked,
  type FileItem,
  type FileState,
  type ImportRunSummary,
} from '../import-file';
import { ImportSummary } from '../import-summary/import-summary';
import { deviceUtcOffset } from '../utc-offset';

/**
 * The import workflow: picks files, reads them one at a time for a preview, imports them in turn
 * and sums the run up. Its parts only show state and report choices; every request and every
 * state change happens here.
 */
@Component({
  selector: 'la-import-page',
  templateUrl: './import-page.html',
  styleUrl: './import-page.scss',
  imports: [BusyIndicator, ImportFileCard, ImportSummary],
})
export class ImportPage {
  private readonly api = inject(ImportsApi);
  protected readonly wallets = inject(WalletsService);
  private readonly fileInput =
    viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly maxFiles = MAX_IMPORT_FILES;
  /** Binance's default at export is the device's zone: the same one the browser reports. */
  private readonly deviceOffset = deviceUtcOffset();

  protected readonly items = signal<readonly FileItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly summary = signal<ImportRunSummary | null>(null);
  /** The import run in progress: which of its files is being imported, counted from 1. */
  private readonly run = signal<{ current: number; total: number } | null>(
    null,
  );
  protected readonly importing = computed(() => this.run() !== null);
  protected readonly dragOver = signal(false);
  private nextId = 1;
  /** One file is read at a time: on an empty rate cache, parallel reads would fetch the same days. */
  private readingId: number | null = null;

  protected readonly reading = computed(() => this.items().some(isUnread));
  /** Which file is being read or imported, for the indicator that floats over the long list. */
  protected readonly busyLabel = computed(() => {
    const run = this.run();
    if (run)
      return $localize`Importing file ${run.current}:current: of ${run.total}:total:…`;
    if (!this.reading()) return null;
    const total = this.items().length;
    const current = total - this.items().filter(isUnread).length + 1;
    return $localize`Reading file ${current}:current: of ${total}:total:…`;
  });
  /** Files with something to do: new rows, or stored rows to put in the picked wallet. */
  protected readonly toImport = computed(() =>
    this.items().filter(hasWorkToDo),
  );
  /** A card statement without a wallet holds the import back: its rows would have none. */
  protected readonly walletMissing = computed(() =>
    this.toImport().some(missingWallet),
  );
  /** For the Import button: "Import 3 new rows from 2 files". */
  protected readonly importCounts = computed(() => {
    const ready = this.toImport();
    const rows = ready.reduce((n, i) => n + (previewOf(i)?.newCount ?? 0), 0);
    return { rows, files: ready.length };
  });

  protected add(files: FileList | null): void {
    if (!files || files.length === 0) return;
    this.error.set(null);
    this.summary.set(null);
    const picked = Array.from({ length: files.length }, (_, i) =>
      files.item(i),
    ).filter((f): f is File => f !== null);
    // Picking the same file again (the input allows it) does not list it twice.
    const known = new Set(this.items().map((i) => fileKey(i.file)));
    const fresh = picked.filter((f) => !known.has(fileKey(f)));
    const room = MAX_IMPORT_FILES - this.items().length;
    if (fresh.length > room)
      this.error.set(
        $localize`Up to ${MAX_IMPORT_FILES}:max: files at once. Files left out: ${fresh.length - Math.max(room, 0)}:count:.`,
      );
    const added = fresh.slice(0, Math.max(room, 0)).map<FileItem>((file) => ({
      id: this.nextId++,
      file,
      utcOffset: this.deviceOffset,
      walletId: null,
      walletChosen: false,
      // Checked here too, so a wrong file fails at once instead of after the upload.
      state:
        file.size > MAX_IMPORT_BYTES
          ? {
              kind: 'unreadable',
              message: $localize`The file is larger than 2 MB. Is it really a statement?`,
            }
          : { kind: 'queued' },
    }));
    this.items.update((items) => [...items, ...added]);
    this.clearInput();
    this.readNext();
  }

  constructor() {
    this.wallets.load();
  }

  protected remove(id: number): void {
    this.items.update((items) =>
      fillWallets(
        items.filter((i) => i.id !== id),
        this.wallets.all(),
      ),
    );
  }

  protected chooseWallet(id: number, walletId: string): void {
    this.patch(id, { walletId, walletChosen: true, walletError: undefined });
    this.refillWallets();
  }

  /** "+ New wallet…" on a card: made for that card's bank and currency, then picked. */
  protected async createWallet(id: number, name: string): Promise<void> {
    const item = this.items().find((i) => i.id === id);
    const asked = item && walletAsked(item);
    if (!asked) return;
    try {
      const wallet = await firstValueFrom(
        this.wallets.create({
          source: asked.source,
          currency: asked.currency,
          name,
        }),
      );
      this.chooseWallet(id, wallet.id);
    } catch (e) {
      this.patch(id, { walletError: messageOf(e) });
    }
  }

  protected changeTimeZone(id: number, minutes: number): void {
    // The rows' dates and duplicate checks depend on it: the file is read again.
    this.patch(id, { utcOffset: minutes, state: { kind: 'queued' } });
    this.readNext();
  }

  /** Imports every file with new rows, one after another, in the order they are listed. */
  protected async importAll(): Promise<void> {
    const queue = this.toImport();
    if (queue.length === 0) return;
    this.error.set(null);
    let inserted = 0;
    let orders = 0;
    let duplicates = 0;
    let linked = 0;
    let transfers = 0;
    let moved = 0;
    let failed = 0;
    for (const [index, item] of queue.entries()) {
      this.run.set({ current: index + 1, total: queue.length });
      const preview = previewOf(item);
      if (!preview) continue;
      this.patch(item.id, { state: { kind: 'importing', preview } });
      try {
        const result = await firstValueFrom(
          this.api.commit(
            preview.source,
            item.file,
            { utcOffsetMinutes: item.utcOffset },
            item.walletId ?? undefined,
          ),
        );
        if (preview.source === 'binance-p2p') orders += result.inserted;
        else inserted += result.inserted;
        duplicates += result.duplicates;
        linked += result.linked ?? 0;
        transfers += result.transfers ?? 0;
        moved += result.moved ?? 0;
        this.patch(item.id, { state: { kind: 'imported', preview, result } });
      } catch (e) {
        failed++;
        this.patch(item.id, {
          state: { kind: 'ready', preview, error: messageOf(e) },
        });
      }
    }
    this.run.set(null);
    // Wise and Binance balances got their wallets on the server.
    this.wallets.load();
    this.summary.set({
      files: queue.length - failed,
      inserted,
      orders,
      duplicates,
      linked,
      transfers,
      moved,
      failed,
    });
  }

  protected reset(): void {
    this.clearInput();
    this.items.set([]);
    this.error.set(null);
    this.summary.set(null);
  }

  private readNext(): void {
    if (this.readingId !== null) return;
    const next = this.items().find((i) => i.state.kind === 'queued');
    if (!next) return;
    this.readingId = next.id;
    this.patch(next.id, { state: { kind: 'reading' } });
    this.api
      .preview(next.file, { utcOffsetMinutes: next.utcOffset })
      .subscribe({
        next: (preview) => this.finishRead(next, { kind: 'ready', preview }),
        error: (e: unknown) =>
          this.finishRead(next, { kind: 'unreadable', message: messageOf(e) }),
      });
  }

  private finishRead(read: FileItem, state: FileState): void {
    this.readingId = null;
    // Removed meanwhile, or its time zone changed: this answer is stale and is dropped.
    const now = this.items().find((i) => i.id === read.id);
    if (now?.state.kind === 'reading' && now.utcOffset === read.utcOffset) {
      this.patch(read.id, { state });
      this.refillWallets();
    }
    this.readNext();
  }

  private refillWallets(): void {
    this.items.update((items) => fillWallets(items, this.wallets.all()));
  }

  private patch(id: number, changes: Partial<Omit<FileItem, 'id'>>): void {
    this.items.update((items) =>
      items.map((i) => (i.id === id ? { ...i, ...changes } : i)),
    );
  }

  private clearInput(): void {
    // Otherwise picking the same file again fires no change event.
    const input = this.fileInput()?.nativeElement;
    if (input) input.value = '';
  }
}

function messageOf(e: unknown): string {
  return e instanceof ApiError ? e.message : $localize`Something went wrong.`;
}
