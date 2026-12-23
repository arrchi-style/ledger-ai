import type { ImportLineError } from '@ledger-ai/shared/models';
import { importLineErrorText } from '../../../core/http/api-error-text';
import { intlLocale } from '../../../shared/intl-locale';
import { Component, computed, input, output } from '@angular/core';
import { FORMAT_LABELS } from '../../../shared/labels';
import { Spinner } from '../../../shared/spinner/spinner';
import {
  importErrorOf,
  needsTimeZone,
  previewOf,
  resultOf,
  unreadableMessageOf,
  type FileItem,
} from '../import-file';
import { ImportPreviewTable } from '../import-preview-table/import-preview-table';
import {
  deviceUtcOffset,
  utcOffsetChoices,
  utcOffsetLabel,
} from '../utc-offset';

/**
 * One picked file as the page lists it: what the server read, what an import did, and the two
 * things the user can change here (remove it, correct its time zone). It only shows the state the
 * page gives it and reports those two choices; reading and importing stay with the page.
 */
@Component({
  selector: 'la-import-file-card',
  templateUrl: './import-file-card.html',
  styleUrl: './import-file-card.scss',
  imports: [ImportPreviewTable, Spinner],
})
export class ImportFileCard {
  readonly item = input.required<FileItem>();
  /** An import is running: nothing can be removed or changed meanwhile. */
  readonly importing = input(false);
  readonly remove = output<void>();
  /** The statement's offset from UTC in minutes, as the user picked it. */
  readonly timeZoneChange = output<number>();

  protected readonly formatLabels = FORMAT_LABELS;
  protected readonly offsetChoices = utcOffsetChoices(deviceUtcOffset());
  protected readonly offsetLabel = utcOffsetLabel;
  private readonly locale = intlLocale();
  protected lineErrorText(e: ImportLineError): string {
    return importLineErrorText(e, this.locale);
  }

  protected readonly preview = computed(() => previewOf(this.item()));
  protected readonly result = computed(() => resultOf(this.item()));
  protected readonly importError = computed(() => importErrorOf(this.item()));
  protected readonly unreadableMessage = computed(() =>
    unreadableMessageOf(this.item()),
  );
  protected readonly needsTimeZone = computed(() => needsTimeZone(this.item()));
  protected readonly removeLabel = computed(
    () => $localize`Remove ${this.item().file.name}:fileName:`,
  );

  protected chooseTimeZone(value: string): void {
    this.timeZoneChange.emit(+value);
  }
}
