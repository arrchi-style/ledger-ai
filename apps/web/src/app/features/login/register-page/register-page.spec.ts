import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { apiErrorInterceptor } from '../../../core/http/api-error.interceptor';
import type { TurnstileApi } from '../turnstile/turnstile-loader';
import { RegisterPage } from './register-page';

describe('RegisterPage', () => {
  let backend: HttpTestingController;
  let el: HTMLElement;
  let whenStable: () => Promise<unknown>;

  /** Opens the page; it asks GET /api/auth/config first. */
  async function open(config: object = { registration: 'open' }) {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(RegisterPage);
    el = fixture.nativeElement;
    whenStable = () => fixture.whenStable();
    backend.expectOne('/api/auth/config').flush(config);
    await whenStable();
  }

  beforeEach(() => open());

  afterEach(() => backend.verify());

  async function fill(email: string, password: string, confirm = password) {
    for (const [name, value] of [
      ['email', email],
      ['password', password],
      ['confirm', confirm],
    ]) {
      const input = el.querySelector(
        `input[formcontrolname=${name}]`,
      ) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    (el.querySelector('button[type=submit]') as HTMLButtonElement).click();
    await whenStable();
  }

  const alert = () => el.querySelector('[role=alert]')?.textContent ?? '';

  it('checks length and the repeated password before calling the API', async () => {
    await fill('me@example.com', 'short');
    expect(alert()).toContain('at least 10 characters');
    await fill('me@example.com', 'long enough pw', 'long enough pW');
    expect(alert()).toContain('do not match');
    backend.expectNone('/api/auth/register');
  });

  it('sends the form, signs no one in, and asks to check the inbox with a way to resend', async () => {
    await fill('me@example.com', 'long enough pw');
    const req = backend.expectOne('/api/auth/register');
    expect(req.request.body).toEqual({
      email: 'me@example.com',
      password: 'long enough pw',
      locale: 'en',
    });
    req.flush(
      { status: 'verification-sent' },
      { status: 202, statusText: 'Accepted' },
    );
    await whenStable();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    expect(el.querySelector('h1')?.textContent).toContain('Check your email');
    expect(el.textContent).toContain('me@example.com');

    const resend = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send the link again'),
    ) as HTMLButtonElement;
    resend.click();
    const again = backend.expectOne('/api/auth/resend-verification');
    expect(again.request.body).toEqual({
      email: 'me@example.com',
      locale: 'en',
    });
    again.flush(null, { status: 204, statusText: 'No Content' });
    await whenStable();
    expect(
      el.querySelector('[role=status]:last-of-type')?.textContent,
    ).toContain('Sent.');
  });

  it('shows why the API refused, e.g. registration closed', async () => {
    await fill('stranger@example.com', 'long enough pw');
    backend
      .expectOne('/api/auth/register')
      .flush(
        { message: 'Sign-up is closed for now. Try the demo instead.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await whenStable();
    expect(alert()).toContain('closed for now');
  });

  it('says so when the email could not be sent', async () => {
    await fill('me@example.com', 'long enough pw');
    backend
      .expectOne('/api/auth/register')
      .flush({ message: 'x' }, { status: 503, statusText: 'Unavailable' });
    await whenStable();
    expect(alert()).toContain('Could not send the email');
  });
  describe('with a CAPTCHA', () => {
    type RenderOptions = Parameters<TurnstileApi['render']>[1];
    let rendered: RenderOptions | undefined;
    let resets: number;
    const win = window as Window & { turnstile?: TurnstileApi };

    beforeEach(async () => {
      TestBed.resetTestingModule();
      backend.verify();
      rendered = undefined;
      resets = 0;
      // Stands in for Cloudflare's script, so no network and no real widget.
      win.turnstile = {
        render: (_box, options) => {
          rendered = options;
          return 'widget-1';
        },
        reset: () => resets++,
        remove: () => undefined,
      };
      await open({ registration: 'open', captchaSiteKey: 'site-key' });
    });

    afterEach(() => delete win.turnstile);

    it('renders the widget in the app language and waits for its token', async () => {
      expect(rendered).toMatchObject({ sitekey: 'site-key', language: 'en' });
      await fill('me@example.com', 'long enough pw');
      expect(alert()).toContain('robot check');
      backend.expectNone('/api/auth/register');
    });

    it('sends the token with the form', async () => {
      rendered?.callback('tok-1');
      await fill('me@example.com', 'long enough pw');
      const req = backend.expectOne('/api/auth/register');
      expect(req.request.body).toMatchObject({ captchaToken: 'tok-1' });
      req.flush({ status: 'verification-sent' });
      await whenStable();
      expect(el.querySelector('h1')?.textContent).toContain('Check your email');
    });

    it('asks for a new check after a refusal: a token works once', async () => {
      rendered?.callback('tok-1');
      await fill('me@example.com', 'long enough pw');
      backend
        .expectOne('/api/auth/register')
        .flush(
          { code: 'captcha-failed', message: 'x' },
          { status: 400, statusText: 'Bad Request' },
        );
      await whenStable();
      expect(alert()).toContain('robot check did not pass');
      expect(resets).toBe(1);

      await fill('me@example.com', 'long enough pw');
      expect(alert()).toContain('Wait for the robot check');
      backend.expectNone('/api/auth/register');
    });
  });
});
