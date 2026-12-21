import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { ApiError } from '../http/api-error.interceptor';
import { AuthService } from './auth.service';

/**
 * Calls that carry no bearer token and whose 401 means something of their own: a wrong
 * password, or no session to refresh.
 */
const WITHOUT_TOKEN = new Set([
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

function statusOf(error: unknown): number | undefined {
  return error instanceof ApiError || error instanceof HttpErrorResponse
    ? error.status
    : undefined;
}

const withToken = (req: HttpRequest<unknown>, token: string | null) =>
  token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/**
 * Adds `Authorization: Bearer <token>` to our own API calls (never to third-party URLs:
 * the token must not leak to other hosts). A 401 means the access token ran out: one refresh
 * from the session cookie, then the request again; only if that fails is the session over.
 *
 * Registered BEFORE apiErrorInterceptor: requests pass through it first, responses last,
 * so by then an HttpErrorResponse may already be an ApiError. Both carry `status`.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  if (!req.url.startsWith('/api/') || WITHOUT_TOKEN.has(req.url))
    return next(req);

  const ended = (error: unknown) => {
    if (statusOf(error) === 401) auth.sessionExpired();
    return throwError(() => error);
  };

  return next(withToken(req, auth.token())).pipe(
    catchError((error: unknown) => {
      if (statusOf(error) !== 401) return throwError(() => error);
      return auth
        .refresh()
        .pipe(
          switchMap((token) =>
            token
              ? next(withToken(req, token)).pipe(catchError(ended))
              : ended(error),
          ),
        );
    }),
  );
};
