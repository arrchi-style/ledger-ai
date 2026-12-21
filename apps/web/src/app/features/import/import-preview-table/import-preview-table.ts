import { Component, input } from '@angular/core';
import { CATEGORIES, type ImportPreviewRow } from '@ledger-ai/shared/models';
import { intlLocale } from '../../../shared/intl-locale';
import { CATEGORY_LABELS, SOURCE_LABELS } from '../../../shared/labels';
import { MoneyPipe } from '../../../shared/money.pipe';

/** The rows a file would add, folded away until asked for: what the server read, row by row. */
@Component({
  selector: 'la-import-preview-table',
  templateUrl: './import-preview-table.html',
  styleUrl: './import-preview-table.scss',
  imports: [MoneyPipe],
})
export class ImportPreviewTable {
  readonly rows = input.required<readonly ImportPreviewRow[]>();

  protected readonly sourceLabels = SOURCE_LABELS;
  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  private readonly dateTime = new Intl.DateTimeFormat(intlLocale(), {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  protected formatDate(iso: string): string {
    return this.dateTime.format(new Date(iso));
  }
}
