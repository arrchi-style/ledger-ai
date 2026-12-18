import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { ApiError } from '../http/api-error.interceptor';
import { AuthService } from './auth.service';

const LOGIN_URL = '/api/auth/login';

function statusOf(error: unknown): number | undefined {
  return error instanceof ApiError || error instanceof HttpErrorResponse
    ? error.status
    : undefined;
}

/**
 * Adds `Authorization: Bearer <token>` to our own API calls (never to third-party URLs:
 * the token must not leak to other hosts). A 401 from the API means the session is over.
 *
 * Registered BEFORE apiErrorInterceptor: requests pass through it first, responses last,
 * so by then an HttpErrorResponse may already be an ApiError. Both carry `status`.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const isOwnApi = req.url.startsWith('/api/') && req.url !== LOGIN_URL;
  const token = auth.token();

  const request =
    isOwnApi && token
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : req;

  return next(request).pipe(
    catchError((error: unknown) => {
      // A 401 on login is just a wrong password: the login page shows it.
      if (isOwnApi && statusOf(error) === 401) auth.sessionExpired();
      return throwError(() => error);
    }),
  );
};
