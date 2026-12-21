import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ImportRunSummary } from '../import-file';

/** What the last "Import" run did, with the ways on: see the transactions or start over. */
@Component({
  selector: 'la-import-summary',
  templateUrl: './import-summary.html',
  styleUrl: './import-summary.scss',
  imports: [RouterLink],
  host: { role: 'status' },
})
export class ImportSummary {
  readonly summary = input.required<ImportRunSummary>();
  /** "Import more files": the page clears the list. */
  readonly importMore = output<void>();
}
