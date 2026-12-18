import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  ImportPreview,
  ImportResult,
  ImportSource,
} from '@ledger-ai/shared/models';
import { Observable } from 'rxjs';

/**
 * Statement import endpoints. Both take the file as multipart/form-data: the browser sets
 * the Content-Type with its boundary when the body is FormData, so it must not be set here.
 */
@Injectable({ providedIn: 'root' })
export class ImportsApi {
  private readonly http = inject(HttpClient);

  /** What the import would do; the server writes nothing. */
  preview(source: ImportSource, file: File): Observable<ImportPreview> {
    return this.http.post<ImportPreview>(
      '/api/imports/preview',
      form(source, file),
    );
  }

  /** Insert the new rows. Idempotent on the server, so a retry cannot duplicate them. */
  commit(source: ImportSource, file: File): Observable<ImportResult> {
    return this.http.post<ImportResult>('/api/imports', form(source, file));
  }
}

function form(source: ImportSource, file: File): FormData {
  const body = new FormData();
  body.append('source', source);
  body.append('file', file, file.name);
  return body;
}
