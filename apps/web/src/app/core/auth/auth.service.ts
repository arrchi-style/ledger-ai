import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { isLocale, type Locale } from '@ledger-ai/shared/models';
import { map, Observable, tap } from 'rxjs';
import { LocaleService } from '../locale/locale.service';

const STORAGE_KEY = 'la.accessToken';

/** The claims the API puts in its tokens. */
interface Claims {
  readonly exp?: unknown;
  readonly email?: unknown;
  readonly demo?: unknown;
  /** The language saved for the account, when one is. */
  readonly locale?: unknown;
  /** The name a sign-in provider gave, when one did. */
  readonly name?: unknown;
}

/** A JWT's payload. Reading only: checking the signature is the server's job. */
function claimsOf(token: string): Claims | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)) as Claims;
  } catch {
    return null;
  }
}

/** `exp` from a JWT payload, in ms. */
export function tokenExpiresAt(token: string): number | null {
  const exp = claimsOf(token)?.exp;
  return typeof exp === 'number' ? exp * 1000 : null;
}

/** What the sign-in page should offer (GET /api/auth/config). */
export interface AuthConfig {
  readonly registration: 'open' | 'closed';
  /** Sign-in providers this deploy offers (Google, GitHub, LinkedIn), in button order. */
  readonly oauthProviders?: readonly OAuthProviderName[];
}

export type OAuthProviderName = 'google' | 'github' | 'linkedin';

type TokenResponse = { accessToken: string };

function isUsable(token: string | null): token is string {
  const expiresAt = token && tokenExpiresAt(token);
  return !!expiresAt && expiresAt > Date.now();
}

/**
 * Holds the API access token (a short-lived JWT, 15 min).
 *
 * Stored in sessionStorage so a page reload keeps you signed in; it is gone when the tab closes.
 * Trade-off: any script on the page (XSS) could read it. The planned production setup keeps the
 * access token in memory only and a refresh token in an httpOnly cookie that JS cannot read.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);

  private readonly accessToken = signal<string | null>(this.restore());
  readonly token = this.accessToken.asReadonly();
  readonly isAuthenticated = computed(() => this.accessToken() !== null);
  private readonly claims = computed(() => {
    const token = this.accessToken();
    return token ? claimsOf(token) : null;
  });
  /** The read-only showcase account: the UI hides what the API would refuse anyway. */
  readonly isDemo = computed(() => this.claims()?.demo === true);
  readonly email = computed(() => {
    const email = this.claims()?.email;
    return typeof email === 'string' ? email : null;
  });
  /** Who is signed in, as the header shows it: the provider's name, else the email. */
  readonly displayName = computed(() => {
    const name = this.claims()?.name;
    return typeof name === 'string' && name ? name : this.email();
  });

  config(): Observable<AuthConfig> {
    return this.http.get<AuthConfig>('/api/auth/config');
  }

  login(email: string, password: string): Observable<void> {
    return this.signIn(
      this.http.post<TokenResponse>('/api/auth/login', { email, password }),
    );
  }

  /** Signs no one in: the API mails a confirmation link (the answer is the same for any email). */
  register(email: string, password: string): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/register', {
        email,
        password,
        locale: this.mailLocale(),
      })
      .pipe(map(() => undefined));
  }

  /** The token from the link in the confirmation mail; signs in once the email is confirmed. */
  verifyEmail(token: string): Observable<void> {
    return this.signIn(
      this.http.post<TokenResponse>('/api/auth/verify-email', { token }),
    );
  }

  resendVerification(email: string): Observable<void> {
    return this.http
      .post<void>('/api/auth/resend-verification', {
        email,
        locale: this.mailLocale(),
      })
      .pipe(map(() => undefined));
  }

  /** Where a provider sign-in starts: a full page redirect through the API, not an XHR. */
  providerStartUrl(provider: OAuthProviderName): string {
    return `/api/auth/${provider}/start?locale=${this.mailLocale()}`;
  }

  /** The token a provider sign-in brought back to /login/callback. */
  acceptToken(accessToken: string): void {
    this.applyToken(accessToken);
  }

  loginDemo(): Observable<void> {
    return this.signIn(this.http.post<TokenResponse>('/api/auth/demo', {}));
  }

  logout(): void {
    this.store(null);
    void this.router.navigate(['/login']);
  }

  /** The API rejected the token (expired or revoked): sign in again, then come back here. */
  sessionExpired(): void {
    if (!this.accessToken()) return; // several parallel 401s: redirect once
    this.store(null);
    void this.router.navigate(['/login'], {
      queryParams: { returnUrl: this.router.url, expired: true },
    });
  }

  /** Mails go out in the language of this page, so the link opens the same bundle. */
  private mailLocale(): Locale {
    return this.locale.current ?? 'en';
  }

  private signIn(request: Observable<TokenResponse>): Observable<void> {
    return request.pipe(
      tap(({ accessToken }) => this.applyToken(accessToken)),
      map(() => undefined),
    );
  }

  private applyToken(accessToken: string): void {
    this.store(accessToken);
    const locale = claimsOf(accessToken)?.locale;
    this.locale.followAccount(isLocale(locale) ? locale : null);
  }

  private restore(): string | null {
    const token = sessionStorage.getItem(STORAGE_KEY);
    if (isUsable(token)) return token;
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }

  private store(token: string | null): void {
    if (token) sessionStorage.setItem(STORAGE_KEY, token);
    else sessionStorage.removeItem(STORAGE_KEY);
    this.accessToken.set(token);
  }
}
