import { TestBed } from '@angular/core/testing';
import { BusyIndicator } from './busy-indicator';

describe('BusyIndicator', () => {
  it('is a live region that stays in place and shows the label only while busy', async () => {
    const fixture = TestBed.createComponent(BusyIndicator);
    const host = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('label', null);
    await fixture.whenStable();
    expect(host.getAttribute('role')).toBe('status');
    expect(host.textContent?.trim()).toBe('');
    expect(host.querySelector('la-spinner')).toBeNull();

    fixture.componentRef.setInput('label', 'Updating…');
    await fixture.whenStable();
    expect(host.textContent?.trim()).toBe('Updating…');
    expect(host.querySelector('la-spinner')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });
});
