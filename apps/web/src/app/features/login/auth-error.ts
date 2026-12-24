import { ApiError } from '../../core/http/api-error.interceptor';

/**
 * The message to show for a failed sign-in or sign-up. A failure with a code already carries
 * its text (see apiErrorText); these are the ones the status alone explains here.
 */
export function authErrorMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return $localize`Something went wrong.`;
  if (e.code) return e.message;
  if (e.status === 503)
    return $localize`Could not send the email. Please try again in a few minutes.`;
  if (e.status === 401) return $localize`Wrong email or password.`;
  if (e.status === 429)
    return $localize`Too many attempts. Wait a minute and try again.`;
  return e.message;
}
