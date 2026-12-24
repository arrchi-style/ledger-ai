import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { NewCashTransaction } from '@ledger-ai/shared/models';
import { CashForm } from './cash-form';

@Component({
  imports: [CashForm],
  template: `<la-cash-form
    today="2026-12-24"
    timeZone="Europe/Kyiv"
    [error]="error()"
    (submitted)="submitted.set($event)"
    (cancelled)="cancelled.set(true)"
  />`,
})
class Host {
  readonly error = signal<string | null>(null);
  readonly submitted = signal<NewCashTransaction | null>(null);
  readonly cancelled = signal(false);
}

describe('CashForm', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let el: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  function field<T extends HTMLElement>(label: string): T {
    const found = [...el.querySelectorAll('label')]
      .find((l) => l.textContent?.trim().startsWith(label))
      ?.querySelector('input, select');
    if (!found) throw new Error(`${label} not found`);
    return found as T;
  }
  async function set(label: string, value: string) {
    const control = field<HTMLInputElement | HTMLSelectElement>(label);
    control.value = value;
    control.dispatchEvent(
      new Event(control.tagName === 'SELECT' ? 'change' : 'input'),
    );
    await fixture.whenStable();
  }
  async function add() {
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  it('starts on today, focused on the amount', () => {
    expect(field<HTMLInputElement>('Day').value).toBe('2026-12-24');
    expect(document.activeElement).toBe(field('Amount'));
  });

  it('sends money out as a negative amount at noon of the day in the zone', async () => {
    await set('Amount', '250,50');
    await set('Currency', 'USD');
    await set('Day', '2026-12-20');
    await set('Description', '  Market  ');
    await set('Category', 'groceries');
    await add();
    expect(host.submitted()).toEqual({
      bookedAt: '2026-12-20T10:00:00.000Z',
      description: 'Market',
      amount: { amountMinor: -25050, currency: 'USD' },
      category: 'groceries',
    });
  });

  it('sends money in as positive, in the income category', async () => {
    field<HTMLInputElement>('Received').click();
    await fixture.whenStable();
    expect(field<HTMLSelectElement>('Category').value).toBe('income');
    await set('Amount', '1000');
    await set('Description', 'Gift');
    await add();
    expect(host.submitted()).toMatchObject({
      amount: { amountMinor: 100000, currency: 'UAH' },
      category: 'income',
    });
  });

  it('says what is wrong instead of sending', async () => {
    await set('Amount', '12.345');
    await set('Description', 'Market');
    await add();
    expect(host.submitted()).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'at most two decimals',
    );

    await set('Amount', '12');
    await set('Day', '2026-12-25');
    await add();
    expect(host.submitted()).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'today or earlier',
    );
  });

  it("shows the server's reason, and cancels on Escape", async () => {
    host.error.set(
      'There is no NBU exchange rate for this currency and date yet.',
    );
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('NBU');
    el.querySelector('form')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape' }),
    );
    expect(host.cancelled()).toBe(true);
  });
});
