import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../testing/fake-jwt';
import { AuthService } from '../../core/auth/auth.service';
import { apiErrorInterceptor } from '../../core/http/api-error.interceptor';
import { LoginPage, safeReturnUrl } from './login-page';

describe('safeReturnUrl', () => {
  it('keeps a path inside the app', () => {
    expect(safeReturnUrl('/transactions?month=2026-11')).toBe(
      '/transactions?month=2026-11',
    );
  });

  it.each([
    undefined,
    '',
    'https://evil.example',
    '//evil.example',
    'javascript:alert(1)',
  ])('falls back to /transactions for %s (no open redirect)', (url) => {
    expect(safeReturnUrl(url)).toBe('/transactions');
  });
});

describe('LoginPage', () => {
  let backend: HttpTestingController;

  async function render(config: object) {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LoginPage);
    await fixture.whenStable();
    backend.expectOne('/api/auth/config').flush(config);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  afterEach(() => backend.verify());

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement;

  it('signs into the demo with one click and opens the feed', async () => {
    const { fixture, el } = await render({
      googleClientId: null,
      registration: 'closed',
    });
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);

    button(el, 'Try the demo').click();
    backend
      .expectOne((r) => r.url === '/api/auth/demo' && r.method === 'POST')
      .flush({ accessToken: fakeJwt(900, { demo: true }) });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).isDemo()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/transactions');
  });

  it('shows Google and sign-up only when the API offers them', async () => {
    const closed = await render({
      googleClientId: null,
      registration: 'closed',
    });
    expect(closed.el.querySelector('la-google-sign-in')).toBeNull();
    expect(closed.el.querySelector('a[href="/register"]')).toBeNull();
    TestBed.resetTestingModule();

    const open = await render({
      googleClientId: 'id.apps.googleusercontent.com',
      registration: 'open',
    });
    expect(open.el.querySelector('la-google-sign-in')).not.toBeNull();
    expect(open.el.querySelector('a[href="/register"]')).not.toBeNull();
  });

  it('explains a rate limit instead of a generic error', async () => {
    const { fixture, el } = await render({
      googleClientId: null,
      registration: 'closed',
    });
    const set = (name: string, value: string) => {
      const input = el.querySelector(
        `input[formcontrolname=${name}]`,
      ) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('email', 'me@example.com');
    set('password', 'whatever');
    button(el, 'Sign in').click();
    backend
      .expectOne('/api/auth/login')
      .flush(
        { message: 'Too Many Requests' },
        { status: 429, statusText: 'Too Many' },
      );
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'Too many attempts',
    );
  });

  it('offers a new confirmation link when the password matched but the email is not confirmed', async () => {
    const { fixture, el } = await render({
      googleClientId: null,
      registration: 'open',
    });
    for (const [name, value] of [
      ['email', 'me@example.com'],
      ['password', 'long enough pw'],
    ]) {
      const input = el.querySelector(
        `input[formcontrolname=${name}]`,
      ) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    button(el, 'Sign in').click();
    backend
      .expectOne('/api/auth/login')
      .flush(
        { code: 'email-not-verified', message: 'Confirm your email first' },
        { status: 403, statusText: 'Forbidden' },
      );
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'Confirm your email first',
    );
    button(el, 'Send the link again').click();
    expect(
      backend.expectOne('/api/auth/resend-verification').request.body,
    ).toEqual({ email: 'me@example.com', locale: 'en' });
  });

  it('offers the redirect providers the API lists, as links through the API', async () => {
    const none = await render({ googleClientId: null, registration: 'open' });
    expect(none.el.querySelector('a[href^="/api/auth/"]')).toBeNull();
    TestBed.resetTestingModule();

    const { el } = await render({
      googleClientId: null,
      registration: 'open',
      oauthProviders: ['github', 'linkedin'],
    });
    const links = [
      ...el.querySelectorAll<HTMLAnchorElement>('a[href^="/api/auth/"]'),
    ].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Continue with GitHub', '/api/auth/github/start?locale=en'],
      ['Continue with LinkedIn', '/api/auth/linkedin/start?locale=en'],
    ]);
    expect(el.textContent).toContain('or');
  });
});
