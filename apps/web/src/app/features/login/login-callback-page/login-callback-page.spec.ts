import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../../testing/fake-jwt';
import { AuthService } from '../../../core/auth/auth.service';
import { LoginCallbackPage, providerErrorMessage } from './login-callback-page';

describe('LoginCallbackPage', () => {
  async function render(fragment: string | null) {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { fragment } } },
      ],
    });
    const replaceState = vi.spyOn(TestBed.inject(Location), 'replaceState');
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginCallbackPage);
    await fixture.whenStable();
    return {
      el: fixture.nativeElement as HTMLElement,
      navigate,
      replaceState,
    };
  }

  it('signs in with the token from the fragment, hides it, and opens the feed', async () => {
    const { navigate, replaceState } = await render(`token=${fakeJwt()}`);
    expect(replaceState).toHaveBeenCalledWith('/login/callback');
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/transactions');
  });

  it('explains a failure and links back to sign in', async () => {
    const { el, navigate } = await render('error=email-not-verified');
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'not verified with this provider',
    );
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    ['cancelled', 'cancelled'],
    ['state', 'another tab'],
    ['forbidden', 'sign-up is closed'],
    [null, 'did not work'],
    ['unknown', 'did not work'],
  ])('has a message for %s', (code, text) => {
    expect(providerErrorMessage(code)).toContain(text);
  });
});
