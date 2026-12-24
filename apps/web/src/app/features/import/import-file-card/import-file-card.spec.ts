import { TestBed } from '@angular/core/testing';
import type { ImportPreview } from '@ledger-ai/shared/models';
import type { FileItem, FileState } from '../import-file';
import { ImportFileCard } from './import-file-card';

const preview = (source: ImportPreview['source']): ImportPreview => ({
  source,
  rows: [],
  errors: [{ line: 4, code: 'invalid-date', reason: 'invalid date' }],
  newCount: 2,
  duplicateCount: 1,
});

describe('ImportFileCard', () => {
  async function render(state: FileState, importing = false) {
    const item: FileItem = {
      id: 7,
      file: new File(['csv'], 'wise-usd.csv'),
      utcOffset: 480,
      state,
      walletId: null,
      walletChosen: false,
    };
    const fixture = TestBed.createComponent(ImportFileCard);
    fixture.componentRef.setInput('item', item);
    fixture.componentRef.setInput('importing', importing);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      (host.querySelector(selector)?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return { fixture, host, text };
  }

  it('says the file is being read', async () => {
    const { host, text } = await render({ kind: 'reading' });
    expect(text('.name')).toBe('wise-usd.csv');
    expect(text('.muted')).toBe('Reading…');
    expect(host.querySelector('.counts')).toBeNull();
  });

  it('tells a file that waits its turn from the one being worked on', async () => {
    const queued = await render({ kind: 'queued' });
    expect(queued.text('.muted')).toBe('Waiting…');
    expect(queued.host.querySelector('la-spinner')).toBeNull();

    const importing = await render(
      { kind: 'importing', preview: preview('wise') },
      true,
    );
    expect(importing.text('.busy')).toBe('Importing…');
    expect(importing.host.querySelector('la-spinner')).not.toBeNull();
  });

  it('shows why a file could not be read, as an alert', async () => {
    const { host } = await render({ kind: 'unreadable', message: 'Not a CSV' });
    const alert = host.querySelector('[role=alert]');
    expect(alert?.textContent?.trim()).toBe('Not a CSV');
  });

  it('shows what the server recognized, the counts and the line errors', async () => {
    const { host, text } = await render({
      kind: 'ready',
      preview: preview('wise'),
    });
    expect(text('.source')).toBe('Wise statement');
    expect(text('.counts')).toBe('New: 2 · already imported: 1 · errors: 1');
    expect(text('.errors')).toBe('Line 4: invalid date');
    expect(host.querySelector('la-import-preview-table')).toBeNull(); // no rows
  });

  it('reports Remove, labelled with the file name, and blocks it during an import', async () => {
    const { fixture, host } = await render({ kind: 'reading' });
    const button = host.querySelector('button') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Remove wise-usd.csv');
    let removed = 0;
    fixture.componentInstance.remove.subscribe(() => removed++);
    button.click();
    expect(removed).toBe(1);

    const busy = await render({ kind: 'reading' }, true);
    expect(busy.host.querySelector('button')?.disabled).toBe(true);
  });

  it('offers no Remove once imported, and shows what the import did', async () => {
    // No space before "·": the same as before the split (whitespace between the messages is dropped).
    const { host, text } = await render({
      kind: 'imported',
      preview: preview('wise'),
      result: { inserted: 2, duplicates: 1, errors: [], transfers: 1 },
    });
    expect(host.querySelector('button')).toBeNull();
    expect(text('.done')).toBe(
      '✓ Imported 2 rows· already there, skipped: 1· own transfers found: 1',
    );
  });

  it('counts saved orders for a P2P order history', async () => {
    const { text } = await render({
      kind: 'imported',
      preview: preview('binance-p2p'),
      result: { inserted: 1, duplicates: 0, errors: [], linked: 1 },
    });
    expect(text('.done')).toBe('✓ Saved 1 order· P2P trades matched: 1');
  });

  it('shows the error of a failed import', async () => {
    const { host } = await render({
      kind: 'ready',
      preview: preview('wise'),
      error: 'Offline',
    });
    expect(host.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Offline',
    );
  });

  it('asks the time zone of a Wise statement and reports the choice in minutes', async () => {
    const { fixture, host } = await render({
      kind: 'ready',
      preview: preview('wise'),
    });
    const select = host.querySelector('select') as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent?.trim()).toBe('UTC+8');
    expect(select.getAttribute('aria-describedby')).toBe('zone-hint-7');
    expect(host.querySelector('#zone-hint-7')).not.toBeNull();

    const picked: number[] = [];
    fixture.componentInstance.timeZoneChange.subscribe((m) => picked.push(m));
    select.value = '-300';
    select.dispatchEvent(new Event('change'));
    expect(picked).toEqual([-300]);
  });

  it('does not ask the time zone of a Monobank statement, and locks it while importing', async () => {
    const mono = await render({ kind: 'ready', preview: preview('monobank') });
    expect(mono.host.querySelector('select')).toBeNull();

    const importing = await render({
      kind: 'importing',
      preview: preview('wise'),
    });
    expect(importing.host.querySelector('select')?.disabled).toBe(true);
  });
});
