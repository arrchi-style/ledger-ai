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
import { tokenFromFragment, VerifyEmailPage } from './verify-email-page';

describe('tokenFromFragment', () => {
  it('reads token=… from the fragment', () => {
    expect(tokenFromFragment('token=abc.def-ghi')).toBe('abc.def-ghi');
  });

  it.each([null, '', 'token=', 'other=1'])('is null for %s', (fragment) => {
    expect(tokenFromFragment(fragment)).toBeNull();
  });
});

describe('VerifyEmailPage', () => {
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
    const fixture = TestBed.createComponent(VerifyEmailPage);
    await fixture.whenStable();
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      navigate,
      replaceState,
    };
  }

  afterEach(() => backend.verify());

  it('confirms the email, signs in, opens Import, and takes the token out of the address bar', async () => {
    const { fixture, navigate, replaceState } =
      await render('token=link-token');

    expect(replaceState).toHaveBeenCalledWith('/verify-email');
    const req = backend.expectOne('/api/auth/verify-email');
    expect(req.request.body).toEqual({ token: 'link-token' });
    req.flush({ accessToken: fakeJwt() });
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/import');
  });

  it('explains an expired link and offers a new one', async () => {
    const { fixture, el, navigate } = await render('token=old');
    backend
      .expectOne('/api/auth/verify-email')
      .flush(
        { code: 'invalid-verification-link', message: 'expired' },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'invalid or has expired',
    );
    expect(
      el.querySelector('la-resend-verification input[type=email]'),
    ).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not call the API without a token', async () => {
    const { el } = await render(null);
    backend.expectNone('/api/auth/verify-email');
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'invalid or has expired',
    );
  });
});
