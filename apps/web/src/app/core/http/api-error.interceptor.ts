import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, retry, throwError, timer } from 'rxjs';

/** An HTTP failure turned into something the UI can show as is. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly url: string | null,
    /** A machine-readable reason some endpoints add (`email-not-verified`), for the UI to act on. */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Only idempotent requests are retried: repeating a POST could create a duplicate. */
const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const MAX_RETRIES = 2;
const BASE_DELAY_MS = 500;

/** Attempt 1 waits 500 ms, attempt 2 waits 1000 ms. */
export function backoffMs(attempt: number): number {
  return BASE_DELAY_MS * 2 ** (attempt - 1);
}

/** No connection (status 0) or a server failure: worth trying again. A 4xx will fail the same way. */
function isTransient(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    (error.status === 0 || error.status >= 500)
  );
}

/** NestJS sends { message: string | string[] }; ValidationPipe sends a list. */
function serverMessage(error: HttpErrorResponse): string | null {
  const message: unknown = error.error?.message;
  if (Array.isArray(message)) return message.join('. ');
  return typeof message === 'string' ? message : null;
}

function serverCode(error: HttpErrorResponse): string | null {
  const code: unknown = error.error?.code;
  return typeof code === 'string' ? code : null;
}

function messageFor(error: HttpErrorResponse): string {
  if (error.status === 0)
    return $localize`No connection to the server. Check your internet and try again.`;
  if (error.status === 401)
    return $localize`Your session has expired. Please sign in again.`;
  // A 403 from this API says why ("The demo is read-only", "Sign-up is closed for now"):
  // keep that reason, fall back to a generic text only when there is none.
  if (error.status === 403)
    return serverMessage(error) ?? $localize`You do not have access to this.`;
  if (error.status === 404) return $localize`Not found.`;
  if (error.status >= 500)
    return $localize`The server is having trouble. Please try again later.`;
  return serverMessage(error) ?? $localize`Something went wrong.`;
}

/**
 * Retries transient failures of idempotent requests with exponential backoff,
 * then converts any HttpErrorResponse into an ApiError.
 * Callers still decide what to show: the interceptor never swallows an error.
 */
export const apiErrorInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(
    retry({
      count: RETRYABLE_METHODS.has(req.method) ? MAX_RETRIES : 0,
      delay: (error, attempt) =>
        isTransient(error)
          ? timer(backoffMs(attempt))
          : throwError(() => error),
    }),
    catchError((error: unknown) =>
      throwError(() =>
        error instanceof HttpErrorResponse
          ? new ApiError(
              error.status,
              messageFor(error),
              error.url,
              serverCode(error),
            )
          : error,
      ),
    ),
  );
