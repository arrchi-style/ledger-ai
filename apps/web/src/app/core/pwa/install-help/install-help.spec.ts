import { TestBed } from '@angular/core/testing';
import { stubDialog } from '../../../../testing/dialog';
import { InstallHelp } from './install-help';

describe('InstallHelp', () => {
  beforeAll(() => stubDialog());

  it('opens a titled dialog with the two steps', async () => {
    const fixture = TestBed.createComponent(InstallHelp);
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector(
      'dialog',
    ) as HTMLDialogElement;
    expect(dialog.open).toBe(false);

    fixture.componentInstance.open();
    fixture.componentInstance.open(); // a second tap does not throw
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe('install-help-title');
    expect(dialog.querySelectorAll('li')).toHaveLength(2);
    expect(dialog.textContent).toContain('Add to Home Screen');
    fixture.nativeElement.remove();
  });
});
