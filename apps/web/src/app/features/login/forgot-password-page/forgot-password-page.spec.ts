import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { apiErrorInterceptor } from '../../../core/http/api-error.interceptor';
import type { TurnstileApi } from '../turnstile/turnstile-loader';
import { ForgotPasswordPage } from './forgot-password-page';

describe('ForgotPasswordPage', () => {
  let backend: HttpTestingController;
  let el: HTMLElement;
  let whenStable: () => Promise<unknown>;
  const win = window as Window & { turnstile?: TurnstileApi };

  async function open(config: object = { registration: 'open' }) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ForgotPasswordPage);
    el = fixture.nativeElement;
    whenStable = () => fixture.whenStable();
    backend.expectOne('/api/auth/config').flush(config);
    await whenStable();
  }

  async function send(email: string) {
    const input = el.querySelector('input[type=email]') as HTMLInputElement;
    input.value = email;
    input.dispatchEvent(new Event('input'));
    (el.querySelector('button[type=submit]') as HTMLButtonElement).click();
    await whenStable();
  }

  afterEach(() => {
    backend.verify();
    delete win.turnstile;
  });

  it('asks for a link and says it was sent if the account exists', async () => {
    await open();
    await send(' me@example.com ');
    const req = backend.expectOne('/api/auth/forgot-password');
    expect(req.request.body).toEqual({ email: 'me@example.com', locale: 'en' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await whenStable();
    expect(el.querySelector('[role=status]')?.textContent).toContain(
      'If me@example.com has an account',
    );
  });

  it('checks the email before calling the API', async () => {
    await open();
    await send('not an email');
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'valid email',
    );
    backend.expectNone('/api/auth/forgot-password');
  });

  it('sends the CAPTCHA token when the deploy has one', async () => {
    let callback: ((token: string) => void) | undefined;
    win.turnstile = {
      render: (_box, options) => {
        callback = options.callback;
        return 'w';
      },
      reset: () => undefined,
      remove: () => undefined,
    };
    await open({ registration: 'open', captchaSiteKey: 'site-key' });
    callback?.('tok-1');
    await send('me@example.com');
    const req = backend.expectOne('/api/auth/forgot-password');
    expect(req.request.body).toMatchObject({ captchaToken: 'tok-1' });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });
});
