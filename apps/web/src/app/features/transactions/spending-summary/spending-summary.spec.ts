import { TestBed } from '@angular/core/testing';
import type { CategoryId } from '@ledger-ai/shared/models';
import { SpendingSummary } from './spending-summary';

describe('SpendingSummary category rows', () => {
  const emitted: (CategoryId | 'all')[] = [];

  async function render(active: CategoryId | 'all') {
    emitted.length = 0;
    const fixture = TestBed.createComponent(SpendingSummary);
    fixture.componentRef.setInput('totalUahMinor', 30000);
    fixture.componentRef.setInput('byCategory', [
      { category: 'groceries', totalUahMinor: 20000, share: 2 / 3 },
      { category: 'transport', totalUahMinor: 10000, share: 1 / 3 },
    ]);
    fixture.componentRef.setInput('activeCategory', active);
    fixture.componentInstance.categoryToggle.subscribe((c) => emitted.push(c));
    await fixture.whenStable();
    const buttons = [
      ...(
        fixture.nativeElement as HTMLElement
      ).querySelectorAll<HTMLButtonElement>('button.row'),
    ];
    return { buttons };
  }

  it('filters by the clicked category', async () => {
    const { buttons } = await render('all');
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
    ]);

    buttons[1].click();

    expect(emitted).toEqual(['transport']);
  });

  it('shows the active category as pressed and clears it on a second click', async () => {
    const { buttons } = await render('groceries');
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');

    buttons[0].click();

    expect(emitted).toEqual(['all']);
  });
});
