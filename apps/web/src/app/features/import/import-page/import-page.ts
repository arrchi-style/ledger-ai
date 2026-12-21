import {
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';
import {
  CATEGORIES,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_FILES,
  FORMATS_WITH_TIME_ZONE,
  UTC_OFFSET_MINUTES,
  type ImportPreview,
  type ImportResult,
} from '@ledger-ai/shared/models';
import { ImportsApi } from '../../../core/data/imports-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { intlLocale } from '../../../shared/intl-locale';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  CATEGORY_LABELS,
  SOURCE_LABELS,
  FORMAT_LABELS,
} from '../../../shared/labels';

/** 480 → "UTC+8", -210 → "UTC−3:30". */
function offsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '−' : '+';
  const abs = Math.abs(minutes);
  const rest = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

/** Whole hours across the real range, plus this device's offset if it is not a whole hour. */
function offsetChoices(device: number): readonly number[] {
  const hours = [];
  for (let m = UTC_OFFSET_MINUTES.min; m <= UTC_OFFSET_MINUTES.max; m += 60)
    hours.push(m);
  return hours.includes(device)
    ? hours
    : [...hours, device].sort((a, b) => a - b);
}

/**
 * One picked file. Its state is a discriminated union, so impossible states stay out: no result
 * without a preview, no preview while the file is still being read.
 */
type FileState =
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

interface FileItem {
  readonly id: number;
  readonly file: File;
  /** Sent with every request; the server uses it only for statements that need it (Binance). */
  readonly utcOffset: number;
  readonly state: FileState;
}

interface Summary {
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

@Component({
  selector: 'la-import-page',
  templateUrl: './import-page.html',
  styleUrl: './import-page.scss',
  imports: [MoneyPipe, RouterLink],
})
export class ImportPage {
  private readonly api = inject(ImportsApi);
  private readonly fileInput =
    viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly formatLabels = FORMAT_LABELS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  protected readonly maxFiles = MAX_IMPORT_FILES;
  private readonly dateTime = new Intl.DateTimeFormat(intlLocale(), {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  /** Binance's default at export is the device's zone: the same one the browser reports. */
  private readonly deviceOffset = -new Date().getTimezoneOffset();
  protected readonly offsetChoices = offsetChoices(this.deviceOffset);
  protected readonly offsetLabel = offsetLabel;

  protected readonly items = signal<readonly FileItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly summary = signal<Summary | null>(null);
  protected readonly importing = signal(false);
  protected readonly dragOver = signal(false);
  private nextId = 1;
  /** One file is read at a time: on an empty rate cache, parallel reads would fetch the same days. */
  private readingId: number | null = null;

  protected readonly reading = computed(() =>
    this.items().some((i) => i.state.kind === 'reading'),
  );
  /** Files with something new to import. */
  protected readonly toImport = computed(() =>
    this.items().filter(
      (i) => i.state.kind === 'ready' && i.state.preview.newCount > 0,
    ),
  );
  /** For the Import button: "Import 3 new rows from 2 files". */
  protected readonly importCounts = computed(() => {
    const ready = this.toImport();
    const rows = ready.reduce(
      (n, i) => n + (this.previewOf(i)?.newCount ?? 0),
      0,
    );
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
      // Checked here too, so a wrong file fails at once instead of after the upload.
      state:
        file.size > MAX_IMPORT_BYTES
          ? {
              kind: 'unreadable',
              message: $localize`The file is larger than 2 MB. Is it really a statement?`,
            }
          : { kind: 'reading' },
    }));
    this.items.update((items) => [...items, ...added]);
    this.clearInput();
    this.readNext();
  }

  protected remove(id: number): void {
    this.items.update((items) => items.filter((i) => i.id !== id));
  }

  protected changeTimeZone(id: number, minutes: number): void {
    // The rows' dates and duplicate checks depend on it: the file is read again.
    this.patch(id, { utcOffset: minutes, state: { kind: 'reading' } });
    this.readNext();
  }

  /** Imports every file with new rows, one after another, in the order they are listed. */
  protected async importAll(): Promise<void> {
    const queue = this.toImport();
    if (queue.length === 0) return;
    this.importing.set(true);
    this.error.set(null);
    let inserted = 0;
    let orders = 0;
    let duplicates = 0;
    let linked = 0;
    let transfers = 0;
    let failed = 0;
    for (const item of queue) {
      const preview = this.previewOf(item);
      if (!preview) continue;
      this.patch(item.id, { state: { kind: 'importing', preview } });
      try {
        const result = await firstValueFrom(
          this.api.commit(preview.source, item.file, {
            utcOffsetMinutes: item.utcOffset,
          }),
        );
        if (preview.source === 'binance-p2p') orders += result.inserted;
        else inserted += result.inserted;
        duplicates += result.duplicates;
        linked += result.linked ?? 0;
        transfers += result.transfers ?? 0;
        this.patch(item.id, { state: { kind: 'imported', preview, result } });
      } catch (e) {
        failed++;
        this.patch(item.id, {
          state: { kind: 'ready', preview, error: messageOf(e) },
        });
      }
    }
    this.importing.set(false);
    this.summary.set({
      files: queue.length - failed,
      inserted,
      orders,
      duplicates,
      linked,
      transfers,
      failed,
    });
  }

  protected reset(): void {
    this.clearInput();
    this.items.set([]);
    this.error.set(null);
    this.summary.set(null);
  }

  protected previewOf(item: FileItem): ImportPreview | null {
    return 'preview' in item.state ? item.state.preview : null;
  }

  protected resultOf(item: FileItem): ImportResult | null {
    return item.state.kind === 'imported' ? item.state.result : null;
  }

  protected importErrorOf(item: FileItem): string | null {
    return item.state.kind === 'ready' ? (item.state.error ?? null) : null;
  }

  /** Asked once the server has recognized a statement whose times need it (Binance, Wise). */
  protected needsTimeZone(item: FileItem): boolean {
    const source = this.previewOf(item)?.source;
    return source !== undefined && FORMATS_WITH_TIME_ZONE.includes(source);
  }

  protected removeLabel(name: string): string {
    return $localize`Remove ${name}:fileName:`;
  }

  protected formatDate(iso: string): string {
    return this.dateTime.format(new Date(iso));
  }

  private readNext(): void {
    if (this.readingId !== null) return;
    const next = this.items().find((i) => i.state.kind === 'reading');
    if (!next) return;
    this.readingId = next.id;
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
    if (now?.state.kind === 'reading' && now.utcOffset === read.utcOffset)
      this.patch(read.id, { state });
    this.readNext();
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

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

function messageOf(e: unknown): string {
  return e instanceof ApiError ? e.message : $localize`Something went wrong.`;
}
