import { TestBed } from '@angular/core/testing';
import type { ImportPreviewRow } from '@ledger-ai/shared/models';
import { ImportPreviewTable } from './import-preview-table';

const row = (changes: Partial<ImportPreviewRow>): ImportPreviewRow => ({
  line: 2,
  bookedAt: '2026-11-14T17:42:10.000Z',
  description: 'Warung Makan Sari',
  amount: { amountMinor: -5_500, currency: 'UAH' },
  amountUahMinor: -5_500,
  category: 'restaurants',
  isTransfer: false,
  returned: false,
  duplicate: false,
  ...changes,
});

describe('ImportPreviewTable', () => {
  async function render(rows: readonly ImportPreviewRow[]) {
    const fixture = TestBed.createComponent(ImportPreviewTable);
    fixture.componentRef.setInput('rows', rows);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }
  const text = (node: Element | null | undefined) =>
    (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('folds the rows away behind a count', async () => {
    const host = await render([row({ line: 2 }), row({ line: 3 })]);
    expect(host.querySelector('details')?.open).toBe(false);
    expect(text(host.querySelector('summary'))).toBe('Show 2 rows');
    expect(host.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(
      [...host.querySelectorAll('th')].map((th) => th.getAttribute('scope')),
    ).toEqual(['col', 'col', 'col', 'col']);
  });

  it('marks duplicates, returns and own transfers', async () => {
    const host = await render([
      row({ line: 2, duplicate: true }),
      row({ line: 3, returned: true }),
      row({ line: 4, isTransfer: true }),
    ]);
    const rows = host.querySelectorAll('tbody tr');
    expect(rows[0].classList).toContain('duplicate');
    expect(text(rows[0].querySelector('.badge'))).toBe('already imported');
    expect(text(rows[1].querySelector('.badge'))).toBe('↩ returned');
    expect(text(rows[2].querySelector('.badge'))).toBe('own transfer');
  });

  it('shows the payment a P2P trade was matched with, or that none is found yet', async () => {
    const host = await render([
      row({
        line: 2,
        match: {
          source: 'wise',
          bookedAt: '2026-11-14T18:00:00.000Z',
          description: 'From Ann',
        },
      }),
      row({ line: 3, match: null }),
      row({ line: 4 }), // a statement row: no match field at all
    ]);
    const rows = host.querySelectorAll('tbody tr');
    expect(text(rows[0].querySelector('.match'))).toContain('Wise');
    expect(text(rows[0].querySelector('.match'))).toContain('From Ann');
    expect(rows[1].querySelector('.match.missing')).not.toBeNull();
    expect(rows[2].querySelector('.match')).toBeNull();
  });

  it('shows the original amount only for another currency', async () => {
    const host = await render([
      row({
        line: 2,
        amount: { amountMinor: -16_500_000, currency: 'IDR' },
        amountUahMinor: -41_250,
      }),
      row({ line: 3 }),
    ]);
    const rows = host.querySelectorAll('tbody tr');
    expect(text(rows[0].querySelector('.original'))).toContain('IDR');
    expect(rows[1].querySelector('.original')).toBeNull();
  });
});
