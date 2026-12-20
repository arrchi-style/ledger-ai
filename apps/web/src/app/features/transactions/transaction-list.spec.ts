import { TestBed } from '@angular/core/testing';
import type { Transaction } from '@ledger-ai/shared/models';
import { TransactionList } from './transaction-list';

const row = (overrides: Partial<Transaction>): Transaction => ({
  id: 't1',
  source: 'wise',
  bookedAt: '2026-11-22T12:13:48.000Z',
  description: 'Sent money to Shop',
  amount: { amountMinor: -84_245_800, currency: 'IDR' },
  amountUahMinor: -210_600,
  category: 'groceries',
  isTransfer: false,
  mcc: null,
  ...overrides,
});

describe('TransactionList row labels', () => {
  async function render(transactions: Transaction[]) {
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
      returned: li.classList.contains('is-returned'),
    }));
  }

  it('calls a payment that came back returned, not an own transfer', async () => {
    const rows = await render([
      row({ id: 'out', isTransfer: true, returned: true }),
      row({ id: 'move', isTransfer: true, category: 'transfers' }),
      row({ id: 'paid' }),
    ]);
    expect(rows).toEqual([
      { meta: 'Wise · Groceries · ↩ returned', returned: true },
      { meta: 'Wise · Transfers · own transfer', returned: false },
      { meta: 'Wise · Groceries', returned: false },
    ]);
  });
});
