import type { ImportPreview, ImportResult } from '@ledger-ai/shared/models';
import {
  fileKey,
  importErrorOf,
  needsTimeZone,
  previewOf,
  resultOf,
  unreadableMessageOf,
  type FileItem,
  type FileState,
} from './import-file';

const preview = (source: ImportPreview['source']): ImportPreview => ({
  source,
  rows: [],
  errors: [],
  newCount: 1,
  duplicateCount: 0,
});
const result: ImportResult = { inserted: 1, duplicates: 0, errors: [] };
const item = (state: FileState): FileItem => ({
  id: 1,
  file: new File(['csv'], 'a.csv'),
  utcOffset: 480,
  state,
});

describe('fileKey', () => {
  it('is the same for the same file picked twice and differs for another', () => {
    const a = new File(['csv'], 'a.csv', { lastModified: 1 });
    expect(fileKey(a)).toBe(
      fileKey(new File(['csv'], 'a.csv', { lastModified: 1 })),
    );
    expect(fileKey(a)).not.toBe(
      fileKey(new File(['csv'], 'a.csv', { lastModified: 2 })),
    );
  });
});

describe('file state readers', () => {
  it('give nothing while the file is being read', () => {
    const reading = item({ kind: 'reading' });
    expect(previewOf(reading)).toBeNull();
    expect(resultOf(reading)).toBeNull();
    expect(importErrorOf(reading)).toBeNull();
    expect(unreadableMessageOf(reading)).toBeNull();
    expect(needsTimeZone(reading)).toBe(false);
  });

  it('give the reason a file could not be read', () => {
    const unreadable = item({ kind: 'unreadable', message: 'Not a CSV' });
    expect(unreadableMessageOf(unreadable)).toBe('Not a CSV');
    expect(previewOf(unreadable)).toBeNull();
  });

  it('give the preview from every state that has one', () => {
    const p = preview('wise');
    expect(previewOf(item({ kind: 'ready', preview: p }))).toBe(p);
    expect(previewOf(item({ kind: 'importing', preview: p }))).toBe(p);
    expect(previewOf(item({ kind: 'imported', preview: p, result }))).toBe(p);
  });

  it('give the result only once imported, and the error only of a failed import', () => {
    const p = preview('wise');
    expect(resultOf(item({ kind: 'imported', preview: p, result }))).toBe(
      result,
    );
    expect(resultOf(item({ kind: 'ready', preview: p }))).toBeNull();
    expect(importErrorOf(item({ kind: 'ready', preview: p }))).toBeNull();
    expect(
      importErrorOf(item({ kind: 'ready', preview: p, error: 'Offline' })),
    ).toBe('Offline');
  });

  it('ask for a time zone only for statements that give local times', () => {
    const ready = (source: ImportPreview['source']) =>
      item({ kind: 'ready', preview: preview(source) });
    expect(needsTimeZone(ready('wise'))).toBe(true);
    expect(needsTimeZone(ready('binance'))).toBe(true);
    expect(needsTimeZone(ready('binance-p2p'))).toBe(true);
    expect(needsTimeZone(ready('monobank'))).toBe(false);
  });
});
