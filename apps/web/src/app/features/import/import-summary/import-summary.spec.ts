import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ImportRunSummary } from '../import-file';
import { ImportSummary } from './import-summary';

const empty: ImportRunSummary = {
  files: 1,
  inserted: 0,
  orders: 0,
  duplicates: 0,
  linked: 0,
  transfers: 0,
  moved: 0,
  failed: 0,
};

describe('ImportSummary', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({ providers: [provideRouter([])] }),
  );

  async function render(changes: Partial<ImportRunSummary>) {
    const fixture = TestBed.createComponent(ImportSummary);
    fixture.componentRef.setInput('summary', { ...empty, ...changes });
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      (host.querySelector(selector)?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return { fixture, host, text };
  }

  it('is a status message', async () => {
    const { host } = await render({ inserted: 1 });
    expect(host.getAttribute('role')).toBe('status');
  });

  it('counts rows, P2P orders or both, and the files they came from', async () => {
    expect((await render({ inserted: 1 })).text('.headline')).toBe(
      'Imported 1 row.',
    );
    expect((await render({ inserted: 3, files: 2 })).text('.headline')).toBe(
      'Imported 3 rows from 2 files.',
    );
    expect((await render({ orders: 2 })).text('.headline')).toBe(
      'Imported 2 P2P orders.',
    );
    expect((await render({ inserted: 1, orders: 1 })).text('.headline')).toBe(
      'Imported 1 row and 1 P2P order.',
    );
  });

  it('adds a line only for what happened', async () => {
    const quiet = await render({ inserted: 1 });
    expect(quiet.host.querySelectorAll('p')).toHaveLength(1);

    const busy = await render({
      inserted: 4,
      duplicates: 2,
      linked: 1,
      transfers: 2,
      failed: 1,
    });
    const lines = [...busy.host.querySelectorAll('p')].map((p) =>
      (p.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(lines).toContain('Already imported, skipped: 2.');
    expect(lines.some((l) => l.startsWith('Matched 1 P2P trade'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Found 2 transfers'))).toBe(true);
    expect(busy.text('.error')).toBe(
      '1 file failed: see below, then try again.',
    );
  });

  it('links to the transactions and reports "Import more files"', async () => {
    const { fixture, host } = await render({ inserted: 1 });
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/transactions');
    let asked = 0;
    fixture.componentInstance.importMore.subscribe(() => asked++);
    host.querySelector('button')?.click();
    expect(asked).toBe(1);
  });
});
