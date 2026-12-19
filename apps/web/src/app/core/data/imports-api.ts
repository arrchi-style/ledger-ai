import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  ImportOptions,
  ImportPreview,
  ImportResult,
  ImportFormat,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/**
 * Statement import endpoints. Both take the file as multipart/form-data: the browser sets
 * the Content-Type with its boundary when the body is FormData, so it must not be set here.
 */
@Injectable({ providedIn: 'root' })
export class ImportsApi {
  private readonly http = inject(HttpClient);

  /**
   * What the import would do; the server writes nothing. No source: the server recognizes the
   * bank from the file and says which in `preview.source`.
   */
  preview(file: File, options: ImportOptions = {}): Observable<ImportPreview> {
    return this.http.post<ImportPreview>(
      '/api/imports/preview',
      form(undefined, file, options),
    );
  }

  /**
   * Insert the new rows, as the format the preview recognized. Idempotent on the server, so a
   * retry cannot duplicate them.
   */
  commit(
    source: ImportFormat,
    file: File,
    options: ImportOptions = {},
  ): Observable<ImportResult> {
    return this.http.post<ImportResult>(
      '/api/imports',
      form(source, file, options),
    );
  }
}

function form(
  source: ImportFormat | undefined,
  file: File,
  { utcOffsetMinutes }: ImportOptions,
): FormData {
  const body = new FormData();
  if (source) body.append('source', source);
  if (utcOffsetMinutes !== undefined)
    body.append('utcOffsetMinutes', String(utcOffsetMinutes));
  body.append('file', file, file.name);
  return body;
}
