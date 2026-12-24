import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MonthKey, MonthlyBudget } from '@ledger-ai/shared/models';
import { BudgetCard } from './budget-card';

@Component({
  imports: [BudgetCard],
  template: `<la-budget-card
    [month]="month()"
    [spentMinor]="spent()"
    [budgetMinor]="budgetMinor()"
    currency="UAH"
    [budget]="budget()"
    [narrowed]="narrowed()"
    timeZone="UTC"
    [editable]="editable()"
    (saved)="saved.set($event)"
    (removed)="removed.set($event)"
  />`,
})
class Host {
  readonly month = signal<MonthKey>('2026-10');
  readonly spent = signal(15_000_00);
  readonly budgetMinor = signal<number | null>(20_000_00);
  readonly budget = signal<MonthlyBudget | null>({
    fromMonth: '2026-09',
    amountMinor: 20_000_00,
    currency: 'UAH',
  });
  readonly narrowed = signal(false);
  readonly editable = signal(true);
  readonly saved = signal<MonthlyBudget | null>(null);
  readonly removed = signal<MonthKey | null>(null);
}

describe('BudgetCard', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let el: HTMLElement;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T10:00:00Z'));
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  afterEach(() => vi.useRealTimers());

  const text = () => el.textContent?.replace(/\s+/g, ' ') ?? '';
  const status = () =>
    el.querySelector('[role="status"]')?.textContent?.trim() ?? '';
  const button = (label: string) => {
    const found = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.trim().startsWith(label),
    );
    if (!found) throw new Error(`${label} not found`);
    return found;
  };

  function field<T extends HTMLElement>(selector: string): T {
    const found = el.querySelector<T>(selector);
    if (!found) throw new Error(`${selector} not found`);
    return found;
  }

  async function update(change: () => void): Promise<void> {
    change();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('shows what is left of the budget and no warning within it', () => {
    expect(text()).toContain('left');
    expect(status()).toBe('');
  });

  it('warns when the month is over budget, with the amount over', async () => {
    await update(() => host.spent.set(25_000_00));
    expect(text()).toContain('over budget');
    expect(status()).toContain('Over the budget for this month.');
  });

  it('warns in the current month when the pace ends it over budget', async () => {
    // 24 Dec: 23 of 31 days passed, 18 000 spent → about 24 260 by the end of the month.
    await update(() => {
      host.month.set('2026-12');
      host.spent.set(18_000_00);
    });
    expect(status()).toContain('At this pace the month ends at');
  });

  it('does not compare a filtered sum with the budget', async () => {
    await update(() => host.narrowed.set(true));
    expect(text()).toContain('The budget is for all spending');
    expect(text()).not.toContain('left');
  });

  it('says where an inherited budget was set', () => {
    expect(text()).toContain('from September 2026 on');
  });

  it('saves a budget from the month shown on, in the chosen currency', async () => {
    await update(() => button('Change').click());
    const amount = field<HTMLInputElement>('input');
    expect(amount.value).toBe('20000');
    amount.value = '700,50';
    amount.dispatchEvent(new Event('input'));
    const currency = field<HTMLSelectElement>('select');
    currency.value = 'USD';
    currency.dispatchEvent(new Event('change'));
    await update(() => button('Save from').click());
    expect(host.saved()).toEqual({
      fromMonth: '2026-10',
      amountMinor: 700_50,
      currency: 'USD',
    });
  });

  it('refuses an amount it cannot read', async () => {
    await update(() => button('Change').click());
    const amount = field<HTMLInputElement>('input');
    amount.value = '-5';
    amount.dispatchEvent(new Event('input'));
    await update(() => button('Save from').click());
    expect(host.saved()).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Enter an amount above zero',
    );
  });

  it('removes the budget by the month it was set from', async () => {
    await update(() => button('Change').click());
    await update(() => button('Remove the budget').click());
    expect(host.removed()).toBe('2026-09');
  });

  it('offers no editing in the read-only demo', async () => {
    await update(() => host.editable.set(false));
    expect(el.querySelectorAll('button')).toHaveLength(0);
  });

  it('invites to set one when there is none', async () => {
    await update(() => {
      host.budget.set(null);
      host.budgetMinor.set(null);
    });
    expect(text()).toContain('No budget for October 2026.');
    expect(button('Set a budget')).toBeTruthy();
  });
});
