import {
  ChangeDetectionStrategy,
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
import { ImportsApi } from '../../core/data/imports-api';
import { ApiError } from '../../core/http/api-error.interceptor';
import { intlLocale } from '../../shared/intl-locale';
import { MoneyPipe } from '../../shared/money.pipe';
import {
  CATEGORY_LABELS,
  SOURCE_LABELS,
  FORMAT_LABELS,
} from '../../shared/labels';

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
  imports: [MoneyPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 i18n>Import statements</h1>
    <p class="note" i18n>
      Files are read in memory on the server and never stored. The bank is
      recognized from each file. Rows that are already imported are skipped, so
      importing the same file twice is safe.
    </p>

    <label
      class="card drop"
      [class.over]="dragOver()"
      (dragover)="$event.preventDefault(); dragOver.set(true)"
      (dragleave)="dragOver.set(false)"
      (drop)="
        $event.preventDefault();
        dragOver.set(false);
        add($event.dataTransfer?.files ?? null)
      "
    >
      <span i18n>Statements (CSV)</span>
      <input
        #fileInput
        type="file"
        accept=".csv,text/csv"
        multiple
        (change)="add($any($event.target).files)"
        [disabled]="importing()"
      />
      <small i18n
        >Pick or drop several files at once: Monobank, Wise (one file per
        currency), Binance. Up to {{ maxFiles }}.</small
      >
    </label>

    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }

    @if (summary(); as s) {
      <div class="card" role="status">
        <!-- "Imported 3 rows." / "… from 2 files.": rows unless only P2P orders came in -->
        <p class="headline">
          @if (s.orders === 0) {
            <ng-container i18n
              >Imported
              {s.inserted, plural, one {1 row} other {{{ s.inserted }} rows}
              }{s.files, plural, =1 {} other {&ngsp;from {{ s.files }} files}
              }.</ng-container
            >
          } @else if (s.inserted === 0) {
            <ng-container i18n
              >Imported
              {s.orders, plural,
                one {1 P2P order}
                other {{{ s.orders }} P2P orders}

              }{s.files, plural, =1 {} other {&ngsp;from {{ s.files }} files}
              }.</ng-container
            >
          } @else {
            <ng-container i18n
              >Imported
              {s.inserted, plural, one {1 row} other {{{ s.inserted }} rows}}
              and
              {s.orders, plural,
                one {1 P2P order}
                other {{{ s.orders }} P2P orders}

              }{s.files, plural, =1 {} other {&ngsp;from {{ s.files }} files}
              }.</ng-container
            >
          }
        </p>
        @if (s.duplicates > 0) {
          <p i18n>Already imported, skipped: {{ s.duplicates }}.</p>
        }
        @if (s.linked > 0) {
          <p i18n>
            {s.linked, plural,
              one {Matched 1 P2P trade with its payment}
              other {Matched {{ s.linked }} P2P trades with their payments}

            }: no longer counted as income or spending.
          </p>
        }
        @if (s.transfers > 0) {
          <p i18n>
            {s.transfers, plural,
              one {Found 1 transfer}
              other {Found {{ s.transfers }} transfers}
            }
            between your own cards: marked as own transfers, not counted as
            spending or income.
          </p>
        }
        @if (s.failed > 0) {
          <p class="error" i18n>
            {s.failed, plural,
              one {1 file failed}
              other {{{ s.failed }} files failed}

            }: see below, then try again.
          </p>
        }
        <div class="actions">
          <a routerLink="/transactions" i18n>View transactions</a>
          <button type="button" class="secondary" (click)="reset()" i18n>
            Import more files
          </button>
        </div>
      </div>
    }

    @if (items().length > 0) {
      <ul class="files">
        @for (item of items(); track item.id) {
          <li class="card" [attr.aria-label]="item.file.name">
            <div class="file-head">
              <div>
                <strong class="name">{{ item.file.name }}</strong>
                @if (previewOf(item); as p) {
                  <span class="source">{{ formatLabels[p.source] }}</span>
                }
              </div>
              @if (item.state.kind !== 'imported') {
                <button
                  type="button"
                  class="secondary small"
                  (click)="remove(item.id)"
                  [disabled]="importing()"
                  [attr.aria-label]="removeLabel(item.file.name)"
                  i18n
                >
                  Remove
                </button>
              }
            </div>

            @if (item.state.kind === 'reading') {
              <p class="muted" i18n>Reading…</p>
            }
            @if (item.state.kind === 'unreadable') {
              <p class="error" role="alert">{{ item.state.message }}</p>
            }

            @if (previewOf(item); as p) {
              <p class="counts" i18n>
                <strong>New: {{ p.newCount }}</strong> · already imported:
                {{ p.duplicateCount }} · errors: {{ p.errors.length }}
              </p>
              @if (resultOf(item); as r) {
                <p class="done">
                  @if (p.source === 'binance-p2p') {
                    <ng-container i18n
                      >✓ Saved
                      {r.inserted, plural,
                        one {1 order}
                        other {{{ r.inserted }} orders}
                      }</ng-container
                    >
                  } @else {
                    <ng-container i18n
                      >✓ Imported
                      {r.inserted, plural,
                        one {1 row}
                        other {{{ r.inserted }} rows}
                      }</ng-container
                    >
                  }
                  @if (r.duplicates > 0) {
                    <ng-container i18n
                      >· already there, skipped:
                      {{ r.duplicates }}</ng-container
                    >
                  }
                  @if (r.linked) {
                    <ng-container i18n
                      >· P2P trades matched: {{ r.linked }}</ng-container
                    >
                  }
                  @if (r.transfers) {
                    <ng-container i18n
                      >· own transfers found: {{ r.transfers }}</ng-container
                    >
                  }
                </p>
              }
              @if (importErrorOf(item); as message) {
                <p class="error" role="alert">{{ message }}</p>
              }

              @if (needsTimeZone(item)) {
                <label class="field zone">
                  <span i18n>Statement time zone</span>
                  <select
                    (change)="
                      changeTimeZone(item.id, +$any($event.target).value)
                    "
                    [disabled]="importing() || item.state.kind !== 'ready'"
                    [attr.aria-describedby]="'zone-hint-' + item.id"
                  >
                    @for (m of offsetChoices; track m) {
                      <!-- [selected] per option: a [value] on the select runs before @for adds the options. -->
                      <option [value]="m" [selected]="m === item.utcOffset">
                        {{ offsetLabel(m) }}
                      </option>
                    }
                  </select>
                  <small [id]="'zone-hint-' + item.id" i18n
                    >The file says only the local time. Usually the zone of the
                    device it was exported on; changing it reads the file
                    again.</small
                  >
                </label>
              }

              @if (p.errors.length > 0) {
                <ul class="errors">
                  @for (e of p.errors; track e.line) {
                    <li i18n>Line {{ e.line }}: {{ e.reason }}</li>
                  }
                </ul>
              }

              @if (p.rows.length > 0) {
                <details>
                  <summary i18n>
                    {p.rows.length, plural,
                      one {Show 1 row}
                      other {Show {{ p.rows.length }} rows}
                    }
                  </summary>
                  <div class="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col" i18n>Date</th>
                          <th scope="col" i18n>Description</th>
                          <th scope="col" i18n>Category</th>
                          <th scope="col" class="num" i18n>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (row of p.rows; track row.line) {
                          <tr [class.duplicate]="row.duplicate">
                            <td>{{ formatDate(row.bookedAt) }}</td>
                            <td>
                              {{ row.description }}
                              @if (row.duplicate) {
                                <span class="badge" i18n>already imported</span>
                              }
                              @if (row.returned) {
                                <span class="badge" i18n>↩ returned</span>
                              } @else if (row.isTransfer) {
                                <span class="badge" i18n>own transfer</span>
                              }
                              @if (row.match) {
                                <span class="match"
                                  >↔ {{ sourceLabels[row.match.source] }} ·
                                  {{ formatDate(row.match.bookedAt) }} ·
                                  {{ row.match.description }}</span
                                >
                              } @else if (row.match === null) {
                                <span class="match missing" i18n
                                  >No payment found yet: import the statement it
                                  was paid from or into.</span
                                >
                              }
                            </td>
                            <td>
                              {{ categories[row.category].icon }}
                              {{ categoryLabels[row.category] }}
                            </td>
                            <td class="num">
                              {{ row.amountUahMinor | money }}
                              @if (row.amount.currency !== 'UAH') {
                                <span class="original">{{
                                  row.amount.amountMinor
                                    | money: row.amount.currency
                                }}</span>
                              }
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </details>
              }
            }
          </li>
        }
      </ul>

      @if (items().length > 1) {
        <p class="note" i18n>
          The same operation in two files (one Wise statement exported twice, a
          conversion seen from both currencies) is imported once.
        </p>
      }

      <div class="actions">
        <button
          type="button"
          (click)="importAll()"
          [disabled]="toImport().length === 0 || reading() || importing()"
        >
          @if (importing()) {
            <ng-container i18n>Importing…</ng-container>
          } @else {
            @let counts = importCounts();
            <ng-container i18n
              >Import
              {counts.rows, plural,
                one {1 new row}
                other {{{ counts.rows }} new rows}

              }{counts.files, plural,
                =1 {}
                other {&ngsp;from {{ counts.files }} files}
              }</ng-container
            >
          }
        </button>
        <button
          type="button"
          class="secondary"
          (click)="reset()"
          [disabled]="importing()"
        >
          @if (summary()) {
            <ng-container i18n>Clear</ng-container>
          } @else {
            <ng-container i18n>Cancel</ng-container>
          }
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h1 {
      margin: 0;
    }
    h2 {
      margin: 0;
      font-size: 1.1rem;
    }
    .note {
      margin: 0;
      color: var(--muted);
      max-width: 40rem;
    }
    .card {
      display: grid;
      gap: 0.75rem;
      padding: 1rem;
      border: 1px solid var(--line);
      border-radius: 0.75rem;
      background: var(--surface);
    }
    .drop {
      gap: 0.4rem;
      border-style: dashed;
      cursor: pointer;
    }
    .drop.over {
      border-color: var(--accent);
    }
    .drop span {
      font-weight: 600;
    }
    .drop small,
    .muted,
    .source {
      color: var(--muted);
    }
    .files {
      display: grid;
      gap: 0.75rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .file-head {
      display: flex;
      justify-content: space-between;
      align-items: start;
      gap: 0.5rem;
    }
    .name {
      overflow-wrap: anywhere;
    }
    .source {
      margin-left: 0.5rem;
      font-size: 0.85rem;
    }
    button.small {
      padding: 0.3rem 0.6rem;
      font-size: 0.85rem;
    }
    .zone {
      max-width: 22rem;
    }
    .done {
      color: var(--positive);
      font-weight: 600;
    }
    summary {
      cursor: pointer;
      color: var(--muted);
    }
    .field {
      display: grid;
      gap: 0.25rem;
      font-size: 0.85rem;
      color: var(--muted);
    }
    select,
    input {
      font: inherit;
      color: var(--ink);
    }
    button,
    .actions a {
      padding: 0.55rem 0.9rem;
      border: 0;
      border-radius: 0.5rem;
      background: var(--accent);
      color: #fff;
      font: inherit;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    button.secondary {
      background: transparent;
      color: var(--ink);
      border: 1px solid var(--line);
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .headline {
      margin: 0;
      font-weight: 600;
    }
    .counts,
    .card p {
      margin: 0;
    }
    .errors {
      margin: 0;
      padding-left: 1.2rem;
      color: var(--negative);
    }
    .error {
      margin: 0;
      color: var(--negative);
    }
    .table-wrap {
      overflow-x: auto;
      max-height: 60vh;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9rem;
    }
    th {
      text-align: left;
      color: var(--muted);
      font-weight: 600;
      position: sticky;
      top: 0;
      background: var(--surface);
    }
    th,
    td {
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .match {
      display: block;
      font-size: 0.75rem;
      color: var(--muted);
    }
    .match.missing {
      font-style: italic;
    }
    .original {
      display: block;
      font-size: 0.75rem;
      color: var(--muted);
    }
    .duplicate {
      opacity: 0.5;
    }
    .badge {
      margin-left: 0.4rem;
      font-size: 0.7rem;
      padding: 0.05rem 0.4rem;
      border: 1px solid var(--line);
      border-radius: 1rem;
    }
  `,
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
