import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import {
  isApiErrorCode,
  type ApiErrorCode,
  type ApiErrorParams,
} from '@ledger-ai/shared/models';
import { catchError, retry, throwError, timer } from 'rxjs';
import { intlLocale } from '../../shared/intl-locale';
import { apiErrorText } from './api-error-text';

/** An HTTP failure turned into something the UI can show as is. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly url: string | null,
    /** Why it failed, when the API says (`email-not-verified`): for the UI to act on. */
    readonly code: ApiErrorCode | null = null,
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

/** A code this build knows; a newer API's unknown code is ignored and its message is shown. */
function serverCode(error: HttpErrorResponse): ApiErrorCode | null {
  const code: unknown = error.error?.code;
  return isApiErrorCode(code) ? code : null;
}

function serverParams(error: HttpErrorResponse): ApiErrorParams {
  const params: unknown = error.error?.params;
  return typeof params === 'object' && params !== null
    ? (params as ApiErrorParams)
    : {};
}

function messageFor(error: HttpErrorResponse, locale: string): string {
  // The API's reason, in the app's language. Before the status: a 503 with a code
  // (the robot check is down) says more than "the server is having trouble".
  const code = serverCode(error);
  if (code) return apiErrorText(code, serverParams(error), locale);
  if (error.status === 0)
    return $localize`No connection to the server. Check your internet and try again.`;
  if (error.status === 401)
    return $localize`Your session has expired. Please sign in again.`;
  // A 403 without a code: keep the server's reason if it gives one.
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
export const apiErrorInterceptor: HttpInterceptorFn = (req, next) => {
  const locale = intlLocale(); // here, in the injection context
  return next(req).pipe(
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
              messageFor(error, locale),
              error.url,
              serverCode(error),
            )
          : error,
      ),
    ),
  );
};
