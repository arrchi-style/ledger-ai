import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CATEGORIES,
  IMPORT_SOURCES,
  MAX_IMPORT_BYTES,
  SOURCES,
  SOURCES_WITH_TIME_ZONE,
  UTC_OFFSET_MINUTES,
  type ImportOptions,
  type ImportPreview,
  type ImportResult,
  type ImportSource,
} from '@ledger-ai/shared/models';
import { ImportsApi } from '../../core/data/imports-api';
import { ApiError } from '../../core/http/api-error.interceptor';
import { MoneyPipe } from '../../shared/money.pipe';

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
 * The page is a small state machine. A discriminated union keeps impossible states out:
 * there is no "done" without a result, and no preview without a file.
 */
type Step =
  | { readonly kind: 'select' }
  | { readonly kind: 'previewing' }
  | { readonly kind: 'preview'; readonly preview: ImportPreview }
  | { readonly kind: 'importing'; readonly preview: ImportPreview }
  | { readonly kind: 'done'; readonly result: ImportResult };

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

@Component({
  selector: 'la-import-page',
  imports: [MoneyPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Import a statement</h1>
    <p class="note">
      The file is read in memory on the server and never stored. Rows that are
      already imported are skipped, so importing the same file twice is safe.
    </p>

    @switch (step().kind) {
      @case ('done') {
        @if (result(); as r) {
          <div class="card" role="status">
            <p class="headline">
              Imported {{ r.inserted }} {{ r.inserted === 1 ? 'row' : 'rows' }}.
            </p>
            @if (r.duplicates > 0) {
              <p>{{ r.duplicates }} already imported, skipped.</p>
            }
            @if (r.errors.length > 0) {
              <p>{{ r.errors.length }} lines could not be read.</p>
            }
            <div class="actions">
              <a routerLink="/transactions">View transactions</a>
              <button type="button" class="secondary" (click)="reset()">
                Import another file
              </button>
            </div>
          </div>
        }
      }
      @default {
        <form
          class="card picker"
          (submit)="$event.preventDefault(); showPreview()"
        >
          <label class="field">
            <span>Bank</span>
            <select
              [value]="source()"
              (change)="source.set($any($event.target).value)"
              [disabled]="busy()"
            >
              @for (id of sources; track id) {
                <option [value]="id">{{ sourceInfo[id].label }}</option>
              }
            </select>
          </label>
          @if (needsTimeZone()) {
            <label class="field">
              <span>Statement time zone</span>
              <select
                (change)="utcOffset.set(+$any($event.target).value)"
                [disabled]="busy()"
                aria-describedby="time-zone-hint"
              >
                @for (m of offsetChoices; track m) {
                  <!-- [selected] per option: a [value] on the select runs before @for adds the options. -->
                  <option [value]="m" [selected]="m === utcOffset()">
                    {{ offsetLabel(m) }}
                  </option>
                }
              </select>
              <small id="time-zone-hint"
                >As chosen when exporting. Binance suggests this device's
                zone.</small
              >
            </label>
          }
          <label class="field">
            <span>Statement (CSV)</span>
            <input
              #fileInput
              type="file"
              accept=".csv,text/csv"
              (change)="pick($any($event.target).files)"
              [disabled]="busy()"
            />
          </label>
          <button type="submit" [disabled]="!file() || busy()">
            {{ step().kind === 'previewing' ? 'Reading…' : 'Preview' }}
          </button>
        </form>
      }
    }

    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }

    @if (preview(); as p) {
      <section class="card" aria-labelledby="preview-title">
        <h2 id="preview-title">Preview</h2>
        <p class="counts">
          <strong>{{ p.newCount }} new</strong> · {{ p.duplicateCount }} already
          imported · {{ p.errors.length }}
          {{ p.errors.length === 1 ? 'error' : 'errors' }}
        </p>

        @if (p.errors.length > 0) {
          <ul class="errors">
            @for (e of p.errors; track e.line) {
              <li>Line {{ e.line }}: {{ e.reason }}</li>
            }
          </ul>
        }

        @if (p.rows.length > 0) {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Category</th>
                  <th scope="col" class="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                @for (row of p.rows; track row.line) {
                  <tr [class.duplicate]="row.duplicate">
                    <td>{{ formatDate(row.bookedAt) }}</td>
                    <td>
                      {{ row.description }}
                      @if (row.duplicate) {
                        <span class="badge">already imported</span>
                      }
                      @if (row.isTransfer) {
                        <span class="badge">own transfer</span>
                      }
                    </td>
                    <td>
                      {{ categories[row.category].icon }}
                      {{ categories[row.category].label }}
                    </td>
                    <td class="num">
                      {{ row.amountUahMinor | money }}
                      @if (row.amount.currency !== 'UAH') {
                        <span class="original">{{
                          row.amount.amountMinor | money: row.amount.currency
                        }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }

        <div class="actions">
          <button
            type="button"
            (click)="commit()"
            [disabled]="p.newCount === 0 || step().kind === 'importing'"
          >
            {{ step().kind === 'importing' ? 'Importing…' : importLabel() }}
          </button>
          <button
            type="button"
            class="secondary"
            (click)="reset()"
            [disabled]="step().kind === 'importing'"
          >
            Cancel
          </button>
        </div>
      </section>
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
    .picker {
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      align-items: end;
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

  protected readonly sources = IMPORT_SOURCES;
  protected readonly sourceInfo = SOURCES;
  protected readonly categories = CATEGORIES;

  protected readonly source = signal<ImportSource>('monobank');
  /** Binance's default at export is the device's zone: the same one the browser reports. */
  private readonly deviceOffset = -new Date().getTimezoneOffset();
  protected readonly utcOffset = signal(this.deviceOffset);
  protected readonly offsetChoices = offsetChoices(this.deviceOffset);
  protected readonly offsetLabel = offsetLabel;
  protected readonly needsTimeZone = computed(() =>
    SOURCES_WITH_TIME_ZONE.includes(this.source()),
  );
  /** Sent only where the statement needs it, so other banks are unaffected. */
  private readonly options = computed<ImportOptions>(() =>
    this.needsTimeZone() ? { utcOffsetMinutes: this.utcOffset() } : {},
  );
  protected readonly file = signal<File | null>(null);
  protected readonly step = signal<Step>({ kind: 'select' });
  protected readonly error = signal<string | null>(null);

  protected readonly busy = computed(() =>
    ['previewing', 'importing'].includes(this.step().kind),
  );
  protected readonly preview = computed(() => {
    const step = this.step();
    return step.kind === 'preview' || step.kind === 'importing'
      ? step.preview
      : null;
  });
  protected readonly result = computed(() => {
    const step = this.step();
    return step.kind === 'done' ? step.result : null;
  });
  protected readonly importLabel = computed(() => {
    const n = this.preview()?.newCount ?? 0;
    return `Import ${n} new ${n === 1 ? 'row' : 'rows'}`;
  });

  protected pick(files: FileList | null): void {
    const file = files?.item(0) ?? null;
    this.step.set({ kind: 'select' });
    this.error.set(null);
    // Checked here too, so a wrong file fails at once instead of after the upload.
    if (file && file.size > MAX_IMPORT_BYTES) {
      this.file.set(null);
      this.error.set('The file is larger than 2 MB. Is it really a statement?');
      return;
    }
    this.file.set(file);
  }

  protected showPreview(): void {
    const file = this.file();
    if (!file) return;
    this.step.set({ kind: 'previewing' });
    this.error.set(null);
    this.api.preview(this.source(), file, this.options()).subscribe({
      next: (preview) => this.step.set({ kind: 'preview', preview }),
      error: (e: unknown) => this.fail(e),
    });
  }

  protected commit(): void {
    const file = this.file();
    const preview = this.preview();
    if (!file || !preview) return;
    this.step.set({ kind: 'importing', preview });
    this.error.set(null);
    this.api.commit(this.source(), file, this.options()).subscribe({
      next: (result) => this.step.set({ kind: 'done', result }),
      // Back to the preview: the commit is idempotent, so trying again is safe.
      error: (e: unknown) => {
        this.step.set({ kind: 'preview', preview });
        this.error.set(messageOf(e));
      },
    });
  }

  protected reset(): void {
    // The input keeps showing the old file name unless it is cleared too.
    const input = this.fileInput()?.nativeElement;
    if (input) input.value = '';
    this.file.set(null);
    this.error.set(null);
    this.step.set({ kind: 'select' });
  }

  protected formatDate(iso: string): string {
    return dateTime.format(new Date(iso));
  }

  private fail(e: unknown): void {
    this.step.set({ kind: 'select' });
    this.error.set(messageOf(e));
  }
}

function messageOf(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Something went wrong.';
}
