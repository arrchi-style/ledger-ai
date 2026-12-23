import { TestBed } from '@angular/core/testing';
import type { MonthKey, TransactionFilter } from '@ledger-ai/shared/models';
import { FilterBar, modeOf } from './filter-bar';

describe('modeOf', () => {
  it('names the preset a period is', () => {
    expect(modeOf(null)).toBe('all');
    expect(modeOf({ from: '2026-11', to: '2026-11' })).toBe('month');
    expect(modeOf({ from: '2025-01', to: '2025-12' })).toBe('year');
    expect(modeOf({ from: '2025-11', to: '2026-02' })).toBe('custom');
  });

  it('calls twelve months that are not a calendar year a custom range', () => {
    expect(modeOf({ from: '2025-07', to: '2026-06' })).toBe('custom');
  });
});

describe('FilterBar period', () => {
  const emitted: Partial<TransactionFilter>[] = [];
  // Newest first, with no data in November 2025 or January 2026.
  const MONTHS: MonthKey[] = ['2026-02', '2025-12', '2025-10', '2024-12'];

  async function render(period: TransactionFilter['period']) {
    emitted.length = 0;
    const fixture = TestBed.createComponent(FilterBar);
    fixture.componentRef.setInput('filter', {
      period,
      sources: [],
      category: 'all',
      query: '',
    });
    fixture.componentRef.setInput('months', MONTHS);
    fixture.componentInstance.filterChange.subscribe((f) => emitted.push(f));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  /** A select by its visible label, or by its aria-label. */
  function select(host: HTMLElement, name: string): HTMLSelectElement {
    const labelled = host.querySelector<HTMLSelectElement>(
      `select[aria-label="${name}"]`,
    );
    const field = [...host.querySelectorAll('label')].find(
      (l) => l.querySelector('span')?.textContent?.trim() === name,
    );
    const found = labelled ?? field?.querySelector('select');
    if (!found) throw new Error(`no ${name} select`);
    return found;
  }

  function pick(host: HTMLElement, name: string, value: string): void {
    const el = select(host, name);
    el.value = value;
    el.dispatchEvent(new Event('change'));
  }

  function button(host: HTMLElement, name: string): HTMLButtonElement {
    const found = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${name}"]`,
    );
    if (!found) throw new Error(`no ${name} button`);
    return found;
  }

  const values = (el: HTMLSelectElement) => [...el.options].map((o) => o.value);

  it('has no last 12 months preset', async () => {
    const host = await render({ from: '2026-02', to: '2026-02' });
    expect(values(select(host, 'Period'))).toEqual([
      'month',
      'year',
      'custom',
      'all',
    ]);
  });

  it('offers only the months with data in the chosen year', async () => {
    const host = await render({ from: '2025-12', to: '2025-12' });
    expect(values(select(host, 'Year'))).toEqual(['2026', '2025', '2024']);
    expect(values(select(host, 'Month'))).toEqual(['2025-10', '2025-12']);
  });

  it('keeps the month when the year changes, if it has data there', async () => {
    const host = await render({ from: '2025-12', to: '2025-12' });
    pick(host, 'Year', '2024');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2024-12', to: '2024-12' },
    });
  });

  it('falls back to the latest month of the new year', async () => {
    const host = await render({ from: '2025-10', to: '2025-10' });
    pick(host, 'Year', '2026');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2026-02', to: '2026-02' },
    });
  });

  it('steps over empty months', async () => {
    const host = await render({ from: '2025-12', to: '2025-12' });
    button(host, 'Next month').click();
    expect(emitted.at(-1)).toEqual({
      period: { from: '2026-02', to: '2026-02' },
    });
    button(host, 'Previous month').click();
    expect(emitted.at(-1)).toEqual({
      period: { from: '2025-10', to: '2025-10' },
    });
  });

  it('cannot step past the newest or oldest month', async () => {
    let host = await render({ from: '2026-02', to: '2026-02' });
    expect(button(host, 'Next month').disabled).toBe(true);
    expect(button(host, 'Previous month').disabled).toBe(false);
    host = await render({ from: '2024-12', to: '2024-12' });
    expect(button(host, 'Previous month').disabled).toBe(true);
  });

  it('steps through years with data', async () => {
    const host = await render({ from: '2025-01', to: '2025-12' });
    button(host, 'Previous year').click();
    expect(emitted.at(-1)).toEqual({
      period: { from: '2024-01', to: '2024-12' },
    });
    button(host, 'Next year').click();
    expect(emitted.at(-1)).toEqual({
      period: { from: '2026-01', to: '2026-12' },
    });
  });

  it('turns a month into its year, and the year into a period', async () => {
    const host = await render({ from: '2026-02', to: '2026-02' });
    pick(host, 'Period', 'year');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2026-01', to: '2026-12' },
    });
  });

  it('turns a year into its latest month with data', async () => {
    const host = await render({ from: '2025-01', to: '2025-12' });
    pick(host, 'Period', 'month');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2025-12', to: '2025-12' },
    });
  });

  it('keeps a custom range the right way round', async () => {
    const host = await render({ from: '2025-12', to: '2026-02' });
    pick(host, 'From month', '2025-10');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2025-10', to: '2026-02' },
    });
    pick(host, 'To year', '2024');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2024-12', to: '2024-12' },
    });
  });

  it('moves the start of a range to another year', async () => {
    const host = await render({ from: '2025-12', to: '2026-02' });
    pick(host, 'From year', '2024');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2024-12', to: '2026-02' },
    });
  });

  it('drops the period for all time', async () => {
    const host = await render({ from: '2026-02', to: '2026-02' });
    pick(host, 'Period', 'all');
    expect(emitted.at(-1)).toEqual({ period: null });
  });
});
