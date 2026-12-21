import { provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../../testing/fake-jwt';
import { AuthService } from '../../auth/auth.service';
import { LocaleService } from '../../locale/locale.service';
import { MainNav } from './main-nav';

@Component({ template: '' })
class Page {}

describe('MainNav', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  function setUp(claims: Record<string, unknown> | null, locale?: object) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideRouter(
          ['transactions', 'import', 'rules'].map((path) => ({
            path,
            component: Page,
          })),
        ),
        ...(locale
          ? [
              {
                provide: LocaleService,
                useValue: { followAccount: () => undefined, ...locale },
              },
            ]
          : []),
      ],
    });
    // Signed in the way a provider sign-in does: the token goes to memory only.
    if (claims) TestBed.inject(AuthService).acceptToken(fakeJwt(900, claims));
  }

  async function render(layout: 'bar' | 'drawer' = 'bar') {
    const fixture = TestBed.createComponent(MainNav);
    fixture.componentRef.setInput('layout', layout);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const links = () =>
      [...host.querySelectorAll('nav a:not(.lang)')].map((a) =>
        a.textContent?.trim(),
      );
    return { fixture, host, links };
  }

  describe('in the header row', () => {
    it('shows the sections, who is signed in and Sign out', async () => {
      setUp({ email: 'ann@example.com', name: 'Ann Lee' });
      const { host, links } = await render();
      expect(host.querySelector('nav')?.getAttribute('aria-label')).toBe(
        'Main',
      );
      expect(links()).toEqual(['Transactions', 'Import', 'Rules', 'Account']);
      const user = host.querySelector('.user');
      expect(user?.textContent?.trim()).toBe('Ann Lee');
      expect(user?.getAttribute('title')).toBe('ann@example.com');
      expect(host.querySelector('nav button')?.textContent?.trim()).toBe(
        'Sign out',
      );
      expect(host.classList).not.toContain('drawer');
    });

    it('gives the demo account Transactions only, and no name', async () => {
      setUp({ email: 'demo@example.com', demo: true });
      const { host, links } = await render();
      expect(links()).toEqual(['Transactions']);
      expect(host.querySelector('.user')).toBeNull();
      expect(host.querySelector('nav button')?.textContent?.trim()).toBe(
        'Sign out',
      );
    });

    it('shows no navigation to a guest', async () => {
      setUp(null);
      const { host } = await render();
      expect(host.querySelector('nav')).toBeNull();
    });
  });

  describe('in the drawer', () => {
    it('writes the email out under the name', async () => {
      setUp({ email: 'ann@example.com', name: 'Ann Lee' });
      const { host, links } = await render('drawer');
      expect(host.classList).toContain('drawer');
      expect(links()).toEqual(['Transactions', 'Import', 'Rules', 'Account']);
      expect(host.querySelector('.user .name')?.textContent?.trim()).toBe(
        'Ann Lee',
      );
      expect(host.querySelector('.user .email')?.textContent?.trim()).toBe(
        'ann@example.com',
      );
    });

    it('does not repeat the email when it is the name', async () => {
      setUp({ email: 'ann@example.com' });
      const { host } = await render('drawer');
      expect(host.querySelector('.user .name')?.textContent?.trim()).toBe(
        'ann@example.com',
      );
      expect(host.querySelector('.user .email')).toBeNull();
    });

    it('keeps the demo restrictions', async () => {
      setUp({ email: 'demo@example.com', demo: true });
      const { host, links } = await render('drawer');
      expect(links()).toEqual(['Transactions']);
      expect(host.querySelector('.user')).toBeNull();
    });
  });

  it('signs out', async () => {
    setUp({ email: 'ann@example.com' });
    const logout = vi
      .spyOn(TestBed.inject(AuthService), 'logout')
      .mockImplementation(() => undefined);
    const { host } = await render('drawer');
    (host.querySelector('.account button') as HTMLButtonElement).click();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('offers the other language, named in itself, and saves it for the account', async () => {
    const switchTo = vi.fn();
    setUp(
      { email: 'ann@example.com' },
      {
        current: 'uk',
        hrefIn: (l: string) => `/${l}/transactions`,
        switchTo,
      },
    );
    const { host } = await render();
    const lang = host.querySelector('a.lang') as HTMLAnchorElement;
    expect(lang.textContent?.trim()).toBe('English');
    expect(lang.getAttribute('lang')).toBe('en');
    expect(lang.getAttribute('href')).toBe('/en/transactions');
    lang.click();
    expect(switchTo).toHaveBeenCalledWith('en', true);
  });

  it('offers no language switch without localization', async () => {
    setUp(
      { email: 'ann@example.com' },
      { current: null, hrefIn: () => '', switchTo: vi.fn() },
    );
    const { host } = await render();
    expect(host.querySelector('a.lang')).toBeNull();
  });

  it('focuses the current section, else the first link', async () => {
    setUp({ email: 'ann@example.com' });
    const { host, fixture } = await render();
    document.body.appendChild(host);
    fixture.componentInstance.focus();
    expect(document.activeElement?.textContent?.trim()).toBe('Transactions');

    await TestBed.inject(Router).navigateByUrl('/rules');
    await fixture.whenStable();
    fixture.componentInstance.focus();
    expect(document.activeElement?.textContent?.trim()).toBe('Rules');
  });
});
