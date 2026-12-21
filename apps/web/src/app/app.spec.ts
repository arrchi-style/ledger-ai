import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { App } from './app';
import { AuthService } from './core/auth/auth.service';
import { fakeMatchMedia, stubDialog, swipe } from '../testing/dialog';
import { fakeJwt } from '../testing/fake-jwt';

describe('App', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  /** Signs in the way a provider sign-in does: the token goes to memory only. */
  const signIn = (token = fakeJwt()) =>
    TestBed.inject(AuthService).acceptToken(token);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    }).compileComponents();
  });

  it('offers no menu to a guest', async () => {
    stubDialog();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button.menu')).toBeNull();
    expect(el.querySelector('dialog')).toBeNull();
  });

  describe('signed in', () => {
    beforeEach(() => signIn()); // the nav is shown

    it('renders the brand and main navigation', async () => {
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('.brand')?.textContent).toContain('Ledger');
      expect(element.querySelector('nav')?.textContent).toContain(
        'Transactions',
      );
      expect(element.querySelector('nav')?.textContent).toContain('Sign out');
    });

    it('shows the email when there is no name', async () => {
      signIn(fakeJwt(900, { email: 'ann@example.com' }));
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const user = (fixture.nativeElement as HTMLElement).querySelector(
        '.user',
      );
      expect(user?.textContent?.trim()).toBe('ann@example.com');
      expect(user?.getAttribute('title')).toBe('ann@example.com');
    });

    it('shows the name from a sign-in provider, with the email in the tooltip', async () => {
      signIn(fakeJwt(900, { email: 'ann@example.com', name: 'Ann Smith' }));
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const user = (fixture.nativeElement as HTMLElement).querySelector(
        '.user',
      );
      expect(user?.textContent?.trim()).toBe('Ann Smith');
      expect(user?.getAttribute('title')).toBe('ann@example.com');
    });

    it('shows no address for the demo account', async () => {
      signIn(fakeJwt(900, { email: 'demo@example.com', demo: true }));
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.user'),
      ).toBeNull();
    });

    describe('menu on a phone', () => {
      beforeAll(() => stubDialog());

      async function render() {
        const fixture = TestBed.createComponent(App);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        const menu = el.querySelector<HTMLButtonElement>('button.menu');
        return { fixture, el, menu };
      }

      it('is offered to a signed-in user, pointing at the drawer', async () => {
        const { el, menu } = await render();
        expect(menu?.getAttribute('aria-label')).toBe('Menu');
        expect(menu?.getAttribute('aria-controls')).toBe('main-menu');
        expect(menu?.getAttribute('aria-expanded')).toBe('false');
        expect(el.querySelector('dialog#main-menu')).not.toBeNull();
        // closed, the drawer builds no second navigation
        expect(el.querySelectorAll('nav')).toHaveLength(1);
      });

      it('opens the drawer with the navigation and reports it expanded', async () => {
        const { fixture, el, menu } = await render();
        menu?.click();
        await fixture.whenStable();
        const dialog = el.querySelector('dialog') as HTMLDialogElement;
        expect(dialog.open).toBe(true);
        expect(menu?.getAttribute('aria-expanded')).toBe('true');
        expect(
          dialog.querySelector('la-main-nav.drawer nav')?.textContent,
        ).toContain('Rules');

        dialog.close(); // Esc, or any other way the browser closes it
        await fixture.whenStable();
        expect(menu?.getAttribute('aria-expanded')).toBe('false');
        expect(dialog.querySelector('la-main-nav')).toBeNull();
      });

      it('opens with a swipe to the left along the header, and closes with one to the right', async () => {
        const { fixture, el, menu } = await render();
        swipe(el.querySelector('header') as HTMLElement, [300, 250, 200]);
        await fixture.whenStable();
        const dialog = el.querySelector('dialog') as HTMLDialogElement;
        expect(dialog.open).toBe(true);
        expect(menu?.getAttribute('aria-expanded')).toBe('true');

        swipe(dialog.querySelector('.panel') as HTMLElement, [100, 150, 200]);
        await fixture.whenStable();
        expect(dialog.open).toBe(false);
      });

      it('does not open with a swipe on a wide screen, where the header holds the navigation', async () => {
        const media = fakeMatchMedia();
        const original = globalThis.matchMedia;
        media.install();
        media.change(true);
        try {
          const { fixture, el } = await render();
          swipe(el.querySelector('header') as HTMLElement, [300, 200]);
          await fixture.whenStable();
          expect((el.querySelector('dialog') as HTMLDialogElement).open).toBe(
            false,
          );
        } finally {
          globalThis.matchMedia = original;
        }
      });
    });
  });
});
