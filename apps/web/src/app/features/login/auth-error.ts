import { ApiError } from '../../core/http/api-error.interceptor';

/** The message to show for a failed sign-in or sign-up. */
export function authErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.status === 401)
    return $localize`Wrong email or password.`;
  if (e instanceof ApiError && e.status === 429)
    return $localize`Too many attempts. Wait a minute and try again.`;
  return e instanceof ApiError ? e.message : $localize`Something went wrong.`;
}
