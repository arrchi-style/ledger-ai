import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { fakeMatchMedia, stubDialog, swipe } from '../../../../testing/dialog';
import { NavDrawer } from './nav-drawer';

@Component({ template: '' })
class Elsewhere {}

@Component({
  imports: [NavDrawer],
  template: `
    <button id="opener" type="button" (click)="open.set(true)">Menu</button>
    <la-nav-drawer
      dialogId="drawer"
      label="Menu"
      closeAtMedia="(min-width: 900px)"
      [fallbackFocus]="fallback"
      [(open)]="open"
    >
      <span drawerTitle>Title</span>
      <a id="inside" href="#inside">Inside</a>
    </la-nav-drawer>
  `,
})
class Host {
  readonly open = signal(false);
  readonly fallback = { focus: vi.fn() };
}

describe('NavDrawer', () => {
  const media = fakeMatchMedia();
  const originalMatchMedia = globalThis.matchMedia;
  /** A route whose component loads only when the test says so: a slow lazy chunk. */
  let finishLoading: () => void = () => undefined;

  beforeAll(() => stubDialog());

  beforeEach(() => {
    media.install();
    document.body.style.overflow = '';
    const slow = new Promise<typeof Elsewhere>((resolve) => {
      finishLoading = () => resolve(Elsewhere);
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'elsewhere', component: Elsewhere },
          { path: 'slow', loadComponent: () => slow },
        ]),
      ],
    });
  });

  afterEach(() => {
    globalThis.matchMedia = originalMatchMedia;
    document.body.style.overflow = '';
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    // in the document, as in the app: showModal() refuses a detached dialog
    document.body.appendChild(fixture.nativeElement);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const dialog = host.querySelector('dialog') as HTMLDialogElement;
    const opener = host.querySelector('#opener') as HTMLButtonElement;
    const open = async () => {
      opener.focus();
      opener.click();
      await fixture.whenStable();
    };
    return {
      fixture,
      host,
      dialog,
      opener,
      open,
      state: fixture.componentInstance,
    };
  }

  it('names the dialog and gives it the id the opener points to', async () => {
    const { dialog } = await render();
    expect(dialog.id).toBe('drawer');
    expect(dialog.getAttribute('aria-label')).toBe('Menu');
    expect(dialog.open).toBe(false);
  });

  it('opens as a modal dialog and locks the page scroll, restoring it as it was on close', async () => {
    document.body.style.overflow = 'scroll';
    const { dialog, host, open, state, fixture } = await render();
    await open();
    expect(dialog.open).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    (host.querySelector('button.close') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(dialog.open).toBe(false);
    expect(document.body.style.overflow).toBe('scroll');
  });

  it('follows a swipe to the right and closes when it goes far enough', async () => {
    const { dialog, open, state, fixture } = await render();
    await open();
    const panel = dialog.querySelector('.panel') as HTMLElement;

    // a short, slow drag: the panel follows, then slides back and stays open
    const pull = (x: number) =>
      panel.dispatchEvent(
        Object.defineProperties(
          new MouseEvent('pointermove', { clientX: x, clientY: 0 }),
          {
            pointerId: { value: 1 },
            pointerType: { value: 'touch' },
            timeStamp: { value: 2000 },
          },
        ),
      );
    panel.dispatchEvent(
      Object.defineProperties(
        new MouseEvent('pointerdown', { clientX: 0, clientY: 0 }),
        {
          pointerId: { value: 1 },
          pointerType: { value: 'touch' },
          isPrimary: { value: true },
          timeStamp: { value: 1000 },
        },
      ),
    );
    pull(30);
    await fixture.whenStable();
    expect(dialog.style.getPropertyValue('translate')).toBe('30px 0');
    expect(dialog.classList).toContain('dragging');
    swipe(panel, [0, 20, 40], { stepMs: 200 });
    await fixture.whenStable();
    expect(dialog.style.getPropertyValue('translate')).toBe('');
    expect(dialog.classList).not.toContain('dragging');
    expect(state.open()).toBe(true);

    swipe(panel, [0, 60, 120], { stepMs: 200 });
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(dialog.open).toBe(false);
  });

  describe('a tap on the backdrop (iPhone Safari sends no click for it)', () => {
    const originalFromPoint = document.elementFromPoint;
    afterEach(() => {
      document.elementFromPoint = originalFromPoint;
    });

    /** A finger pressed on `down` and lifted over `under`; returns whether the click was stopped. */
    function tap(
      dialog: HTMLDialogElement,
      down: Element,
      under: Element | null,
    ) {
      document.elementFromPoint = () => under;
      down.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      const end = new Event('touchend', { bubbles: true, cancelable: true });
      Object.defineProperty(end, 'changedTouches', {
        value: [{ clientX: 10, clientY: 10 }],
      });
      down.dispatchEvent(end);
      return end.defaultPrevented;
    }

    it('closes, and stops the click that would land on the page beneath', async () => {
      const { dialog, open, state, fixture } = await render();
      await open();
      expect(tap(dialog, dialog, dialog)).toBe(true);
      await fixture.whenStable();
      expect(state.open()).toBe(false);
    });

    it('stays open for a tap in the panel, or a press on the backdrop lifted over the panel', async () => {
      const { dialog, open, state, fixture } = await render();
      await open();
      const panel = dialog.querySelector('.panel') as HTMLElement;
      expect(tap(dialog, panel, panel)).toBe(false);
      expect(tap(dialog, dialog, panel)).toBe(false);
      await fixture.whenStable();
      expect(state.open()).toBe(true);
    });
  });

  it('writes false back however the dialog closes (Esc, the browser, close())', async () => {
    const { dialog, open, state, fixture } = await render();
    await open();
    dialog.close(); // what Esc ends in
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(document.body.style.overflow).toBe('');

    // and opens again afterwards: the two stay in step
    await open();
    expect(dialog.open).toBe(true);
    expect(state.open()).toBe(true);
  });

  it('closes when the parent sets open to false', async () => {
    const { dialog, open, state, fixture } = await render();
    await open();
    state.open.set(false);
    await fixture.whenStable();
    expect(dialog.open).toBe(false);
  });

  it('closes on a backdrop click, not on a click inside the panel', async () => {
    const { dialog, host, open, state, fixture } = await render();
    await open();

    const inside = host.querySelector('#inside') as HTMLElement;
    inside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    inside.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(state.open()).toBe(true);

    // pressed inside, released on the backdrop: the click lands on the dialog, still no close
    inside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(state.open()).toBe(true);

    dialog.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(dialog.open).toBe(false);
  });

  it('closes when a navigation starts', async () => {
    const { dialog, open, state, fixture } = await render();
    await open();
    await TestBed.inject(Router).navigateByUrl('/elsewhere');
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(dialog.open).toBe(false);
  });

  it('stays open when a navigation that started before it ends', async () => {
    const { dialog, opener, state, fixture } = await render();
    // the first navigation of the app, its route still loading on a slow phone
    const loading = TestBed.inject(Router).navigateByUrl('/slow');
    // opened meanwhile; not whenStable(): that would wait for the navigation too
    opener.click();
    fixture.detectChanges();
    expect(dialog.open).toBe(true);
    finishLoading();
    expect(await loading).toBe(true);
    await fixture.whenStable();
    expect(state.open()).toBe(true);
    expect(dialog.open).toBe(true);
  });

  it('closes when the screen reaches the desktop breakpoint', async () => {
    const { dialog, open, state, fixture } = await render();
    await open();
    media.change(false);
    await fixture.whenStable();
    expect(state.open()).toBe(true);

    media.change(true);
    await fixture.whenStable();
    expect(state.open()).toBe(false);
    expect(dialog.open).toBe(false);
  });

  it('gives the focus back to the opener', async () => {
    const { opener, open, fixture, host, state } = await render();
    await open();
    (host.querySelector('#inside') as HTMLElement).focus();
    (host.querySelector('button.close') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(opener);
    expect(state.fallback.focus).not.toHaveBeenCalled();
  });

  it('gives the focus to the fallback when the opener is hidden by then', async () => {
    const { opener, open, fixture, state } = await render();
    await open();
    // above the breakpoint the menu button is display: none
    opener.checkVisibility = () => false;
    media.change(true);
    await fixture.whenStable();
    expect(state.fallback.focus).toHaveBeenCalledTimes(1);
  });

  it('stays closed and says so when the dialog cannot open', async () => {
    const { dialog, open, state } = await render();
    dialog.showModal = () => {
      throw new DOMException('Cannot open', 'InvalidStateError');
    };
    await open();
    expect(state.open()).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });

  it('unlocks the page when it is removed while open', async () => {
    const { open, fixture } = await render();
    await open();
    expect(document.body.style.overflow).toBe('hidden');
    fixture.destroy();
    expect(document.body.style.overflow).toBe('');
  });

  it('stops listening to the media query when removed', async () => {
    const { fixture } = await render();
    expect(media.listeners()).toBe(1);
    fixture.destroy();
    expect(media.listeners()).toBe(0);
  });
});
