import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../../testing/fake-jwt';
import { AuthService } from '../../../core/auth/auth.service';
import { apiErrorInterceptor } from '../../../core/http/api-error.interceptor';
import { ResetPasswordPage } from './reset-password-page';

describe('ResetPasswordPage', () => {
  let backend: HttpTestingController;

  async function render(fragment: string | null) {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { fragment } } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    const replaceState = vi.spyOn(TestBed.inject(Location), 'replaceState');
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(ResetPasswordPage);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;

    async function fill(password: string, confirm = password) {
      for (const [name, value] of [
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
      await fixture.whenStable();
    }
    const alert = () => el.querySelector('[role=alert]')?.textContent ?? '';
    return { fixture, el, fill, alert, navigate, replaceState };
  }

  afterEach(() => backend.verify());

  it('sets the new password, signs in, and takes the token out of the address bar', async () => {
    const { fixture, fill, navigate, replaceState } =
      await render('token=reset-token');
    expect(replaceState).toHaveBeenCalledWith('/reset-password');

    await fill('a brand new password');
    const req = backend.expectOne('/api/auth/reset-password');
    expect(req.request.body).toEqual({
      token: 'reset-token',
      password: 'a brand new password',
    });
    req.flush({ accessToken: fakeJwt() });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/transactions');
  });

  it('checks length and the repeated password before calling the API', async () => {
    const { fill, alert } = await render('token=t');
    await fill('short');
    expect(alert()).toContain('at least 10 characters');
    await fill('long enough pw', 'long enough pW');
    expect(alert()).toContain('do not match');
    backend.expectNone('/api/auth/reset-password');
  });

  it('explains a spent or expired link', async () => {
    const { fixture, fill, alert } = await render('token=old');
    await fill('long enough pw');
    backend
      .expectOne('/api/auth/reset-password')
      .flush(
        { code: 'invalid-reset-link', message: 'x' },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();
    expect(alert()).toContain('already used');
  });

  it('offers a new link when opened without a token', async () => {
    const { el } = await render(null);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('a[href="/forgot-password"]')).not.toBeNull();
  });
});
