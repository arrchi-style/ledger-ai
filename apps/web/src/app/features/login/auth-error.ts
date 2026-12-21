import { ApiError } from '../../core/http/api-error.interceptor';

/** The message to show for a failed sign-in or sign-up. */
export function authErrorMessage(e: unknown): string {
  if (e instanceof ApiError && e.code === 'email-not-verified')
    return $localize`Confirm your email first: open the link we sent you.`;
  if (e instanceof ApiError && e.code === 'invalid-verification-link')
    return $localize`This confirmation link is invalid or has expired. Ask for a new one below.`;
  if (e instanceof ApiError && e.status === 503)
    return $localize`Could not send the email. Please try again in a few minutes.`;
  if (e instanceof ApiError && e.status === 401)
    return $localize`Wrong email or password.`;
  if (e instanceof ApiError && e.status === 429)
    return $localize`Too many attempts. Wait a minute and try again.`;
  return e instanceof ApiError ? e.message : $localize`Something went wrong.`;
}
