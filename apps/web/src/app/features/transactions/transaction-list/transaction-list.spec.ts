import { TestBed } from '@angular/core/testing';
import type { FeedTransaction } from '@ledger-ai/shared/models';
import { TransactionList } from './transaction-list';

const row = (overrides: Partial<FeedTransaction>): FeedTransaction => ({
  id: 't1',
  source: 'wise',
  bookedAt: '2026-11-22T12:13:48.000Z',
  description: 'Sent money to Shop',
  amount: { amountMinor: -84_245_800, currency: 'IDR' },
  amountUahMinor: -210_600,
  category: 'groceries',
  isTransfer: false,
  mcc: null,
  display: { amountMinor: -210_600, currency: 'UAH' },
  ...overrides,
});

describe('TransactionList row labels', () => {
  async function render(transactions: FeedTransaction[]) {
    const fixture = TestBed.createComponent(TransactionList);
    fixture.componentRef.setInput('days', [
      { day: '2026-11-22', transactions },
    ]);
    await fixture.whenStable();
    const items = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('li'),
    ];
    return items.map((li) => ({
      meta: li.querySelector('.meta')?.textContent?.replace(/\s+/g, ' ').trim(),
      shown: li.querySelector('.shown')?.textContent?.trim(),
      original: li.querySelector('.original')?.textContent?.trim() ?? null,
      returned: li.classList.contains('is-returned'),
    }));
  }

  it('calls a payment that came back returned, not an own transfer', async () => {
    const rows = await render([
      row({ id: 'out', isTransfer: true, returned: true }),
      row({ id: 'move', isTransfer: true, category: 'transfers' }),
      row({ id: 'paid' }),
    ]);
    expect(rows.map(({ meta, returned }) => ({ meta, returned }))).toEqual([
      { meta: 'Wise · Groceries · ↩ returned', returned: true },
      { meta: 'Wise · Transfers · own transfer', returned: false },
      { meta: 'Wise · Groceries', returned: false },
    ]);
  });

  it('shows the amount in the display currency, the original charge as a tooltip', async () => {
    const [idr, usd] = await render([
      row({ id: 'idr', display: { amountMinor: -5_076, currency: 'USD' } }),
      row({
        id: 'usd',
        amount: { amountMinor: -500, currency: 'USD' },
        display: { amountMinor: -500, currency: 'USD' },
      }),
    ]);
    expect(idr.shown).toBe('-$50.76');
    expect(idr.original).toContain('IDR');
    // Already in dollars: nothing else to show.
    expect(usd).toMatchObject({ shown: '-$5.00', original: null });
  });
});
