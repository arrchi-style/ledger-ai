import type { CookieOptions } from 'express';
import { GLOBAL_PREFIX } from '../../configure-app';
import { SESSION_IDLE_MS } from './sessions/sessions.service';

/** One cookie from a raw Cookie header. Express has no parser installed, and two cookies need none. */
export function readCookie(
  header: string | undefined,
  name: string,
): string | null {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return null;
}

/** The refresh token. JS cannot read it (httpOnly), so an XSS cannot carry the session away. */
export const REFRESH_COOKIE = 'la_refresh';

/** What clearCookie needs too: the same attributes, without the lifetime. */
export function clearRefreshCookieOptions(appUrl: string): CookieOptions {
  return {
    httpOnly: true,
    // The web app and the API share one origin: no other site's page ever needs to send it.
    sameSite: 'strict',
    secure: appUrl.startsWith('https://'),
    // Only the refresh and sign-out calls carry it, not every API request.
    path: `/${GLOBAL_PREFIX}/auth`,
  };
}

export function refreshCookieOptions(appUrl: string): CookieOptions {
  return { ...clearRefreshCookieOptions(appUrl), maxAge: SESSION_IDLE_MS };
}
