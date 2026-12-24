import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { FeedTransaction, Wallet } from '@ledger-ai/shared/models';
import { TransactionEditor } from './transaction-editor';
import type { TransactionEdit } from '../transactions.store';

const transaction: FeedTransaction = {
  id: 'a',
  source: 'monobank',
  bookedAt: '2026-11-15T12:00:00.000Z',
  description: 'To my jar',
  amount: { amountMinor: -10_000, currency: 'UAH' },
  amountUahMinor: -10_000,
  category: 'transfers',
  isTransfer: false,
  mcc: 4829,
  display: { amountMinor: -10_000, currency: 'UAH' },
};

@Component({
  imports: [TransactionEditor],
  template: `<la-transaction-editor
    [transaction]="transaction()"
    [sameCount]="3"
    [wallets]="wallets()"
    (saved)="saved.set($event)"
    (cancelled)="cancelled.set(true)"
    (deleted)="deleted.set(true)"
  />`,
})
class Host {
  readonly transaction = signal(transaction);
  readonly wallets = signal<readonly Wallet[]>([]);
  readonly saved = signal<TransactionEdit | null>(null);
  readonly cancelled = signal(false);
  readonly deleted = signal(false);
}

describe('TransactionEditor', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let el: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  /** Fails the test with a clear message instead of a non-null assertion. */
  function must<T>(value: T | null | undefined, what: string): T {
    if (value == null) throw new Error(`${what} not found`);
    return value;
  }
  const checkbox = (text: string) =>
    must(
      [...el.querySelectorAll('label')]
        .find((l) => l.textContent?.includes(text))
        ?.querySelector('input'),
      text,
    );
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    );
  const save = () =>
    must(
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Save',
      ),
      'Save',
    );
  const click = async (control: HTMLElement) => {
    control.click();
    await fixture.whenStable();
  };

  it('starts from the row, focused on the category, with Save disabled until something changes', () => {
    expect(el.querySelector('select')?.value).toBe('transfers');
    expect(document.activeElement).toBe(el.querySelector('select'));
    expect(save().disabled).toBe(true);
    expect(el.textContent).toContain('Apply to all 3 with this description');
  });

  it('sends only what changed for a single row', async () => {
    await click(checkbox('Own transfer'));
    await click(save());
    expect(host.saved()).toEqual({
      transaction,
      change: { isTransfer: true },
      applyToAll: false,
    });
  });

  it('records both fields in a rule', async () => {
    await click(checkbox('Own transfer'));
    await click(checkbox('Apply to all'));
    await click(save());
    expect(host.saved()).toEqual({
      transaction,
      change: { category: 'transfers', isTransfer: true },
      applyToAll: true,
    });
  });

  describe('wallet', () => {
    const black: Wallet = {
      id: 'black',
      source: 'monobank',
      currency: 'UAH',
      name: 'Mono Black',
    };
    const white: Wallet = { ...black, id: 'white', name: 'Mono White' };
    const walletSelect = () =>
      must(
        [...el.querySelectorAll('label')]
          .find((l) => l.textContent?.includes('Wallet'))
          ?.querySelector('select'),
        'wallet select',
      );
    const pick = async (value: string) => {
      const select = walletSelect();
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };

    beforeEach(async () => {
      host.wallets.set([black, white]);
      host.transaction.set({ ...transaction, walletId: 'black' });
      await fixture.whenStable();
    });

    it('is not asked when the bank has no wallet', async () => {
      host.wallets.set([]);
      await fixture.whenStable();
      expect(el.textContent).not.toContain('Wallet');
    });

    it('moves the row to another wallet, or out of any', async () => {
      expect(walletSelect().value).toBe('black');
      await pick('white');
      await click(save());
      expect(host.saved()?.change).toEqual({ walletId: 'white' });
      await pick('');
      await click(save());
      expect(host.saved()?.change).toEqual({ walletId: null });
    });

    it('says a rule leaves the wallet to this row', async () => {
      await pick('white');
      await click(checkbox('Apply to all'));
      expect(el.textContent).toContain(
        'The wallet changes for this transaction only.',
      );
      await click(save());
      expect(host.saved()).toMatchObject({
        change: { category: 'transfers', isTransfer: false, walletId: 'white' },
        applyToAll: true,
      });
    });
  });

  it('cancels on Escape', () => {
    must(el.querySelector('form'), 'form').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(host.cancelled()).toBe(true);
  });

  it('offers no delete for a bank row: the next import would bring it back', () => {
    expect(button('Delete')).toBeUndefined();
  });

  it('deletes a cash row only after asking once more in place', async () => {
    host.transaction.set({ ...transaction, source: 'cash', mcc: null });
    await fixture.whenStable();
    await click(must(button('Delete'), 'Delete'));
    expect(host.deleted()).toBe(false);
    expect(el.textContent).toContain('Delete this entry?');

    await click(must(button('No'), 'No'));
    expect(button('Yes, delete')).toBeUndefined();

    await click(must(button('Delete'), 'Delete'));
    await click(must(button('Yes, delete'), 'Yes, delete'));
    expect(host.deleted()).toBe(true);
  });
});
