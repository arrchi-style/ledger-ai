import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Pages that need a signed-in user. This is UX, not security: anyone can edit the JS.
 * The API's JwtAuthGuard is what actually protects the data.
 */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isAuthenticated() ||
  inject(Router).createUrlTree(['/login'], {
    queryParams: { returnUrl: state.url },
  });

/** Pages that change data (Import): the demo is read-only, so it goes back to the feed. */
export const notDemoGuard: CanActivateFn = () =>
  !inject(AuthService).isDemo() ||
  inject(Router).createUrlTree(['/transactions']);

/** The login page itself: already signed in → go to the app. */
export const guestGuard: CanActivateFn = () =>
  !inject(AuthService).isAuthenticated() ||
  inject(Router).createUrlTree(['/transactions']);
