import { TestBed } from '@angular/core/testing';
import type { TransactionFilter } from '@ledger-ai/shared/models';
import { FilterBar, modeOf } from './filter-bar';

describe('modeOf', () => {
  afterEach(() => vi.useRealTimers());

  it('names the preset a period is', () => {
    vi.useFakeTimers({ now: new Date('2026-06-15T12:00:00Z') });
    expect(modeOf(null)).toBe('all');
    expect(modeOf({ from: '2026-11', to: '2026-11' })).toBe('month');
    expect(modeOf({ from: '2025-01', to: '2025-12' })).toBe('year');
    expect(modeOf({ from: '2025-07', to: '2026-06' })).toBe('last12');
    expect(modeOf({ from: '2025-11', to: '2026-02' })).toBe('custom');
  });

  it('calls the last 12 months a year in December, when they are one', () => {
    vi.useFakeTimers({ now: new Date('2026-12-19T12:00:00Z') });
    expect(modeOf({ from: '2026-01', to: '2026-12' })).toBe('year');
  });
});

describe('FilterBar period', () => {
  const emitted: Partial<TransactionFilter>[] = [];

  async function render(period: TransactionFilter['period']) {
    emitted.length = 0;
    const fixture = TestBed.createComponent(FilterBar);
    fixture.componentRef.setInput('filter', {
      period,
      sources: [],
      category: 'all',
      query: '',
    });
    fixture.componentRef.setInput('months', ['2026-02', '2026-01', '2025-12']);
    fixture.componentInstance.filterChange.subscribe((f) => emitted.push(f));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function pick(host: HTMLElement, label: string, value: string): void {
    const field = [...host.querySelectorAll('label')].find(
      (l) => l.querySelector('span')?.textContent?.trim() === label,
    );
    const select = field?.querySelector('select');
    if (!select) throw new Error(`no ${label} select`);
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  it('turns a month into its year, and the year into a period', async () => {
    const host = await render({ from: '2026-02', to: '2026-02' });
    pick(host, 'Period', 'year');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2026-01', to: '2026-12' },
    });
  });

  it('keeps a custom range the right way round', async () => {
    const host = await render({ from: '2026-01', to: '2026-02' });
    pick(host, 'From', '2025-12');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2025-12', to: '2026-02' },
    });
    pick(host, 'To', '2025-12');
    expect(emitted.at(-1)).toEqual({
      period: { from: '2025-12', to: '2025-12' },
    });
  });

  it('drops the period for all time', async () => {
    const host = await render({ from: '2026-02', to: '2026-02' });
    pick(host, 'Period', 'all');
    expect(emitted.at(-1)).toEqual({ period: null });
  });
});
