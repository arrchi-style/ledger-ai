import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, signal, Service } from '@angular/core';
import { Router } from '@angular/router';
import { isLocale, type Locale } from '@ledger-ai/shared/models';
import {
  catchError,
  finalize,
  firstValueFrom,
  map,
  Observable,
  of,
  shareReplay,
  tap,
} from 'rxjs';
import { ApiError } from '../http/api-error.interceptor';
import { LocaleService } from '../locale/locale.service';
import { TimeZoneService } from '../time-zone/time-zone.service';

/**
 * Set while this browser has a session cookie (which JS cannot see), so a visitor who never
 * signed in does not cost a refresh request on every page load. Holds no secret.
 */
const SESSION_HINT_KEY = 'la.session';
/**
 * The demo has no session (anyone may open it, so the server keeps none): its read-only token
 * stays in sessionStorage, so a reload inside the tab keeps the demo open until it expires.
 */
const DEMO_TOKEN_KEY = 'la.demoToken';

/** The claims the API puts in its tokens. */
interface Claims {
  readonly exp?: unknown;
  readonly email?: unknown;
  readonly demo?: unknown;
  /** The language saved for the account, when one is. */
  readonly locale?: unknown;
  readonly tz?: unknown;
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

/** What the sign-in page should offer (GET /api/auth/config). */
export interface AuthConfig {
  readonly registration: 'open' | 'closed';
  /** Sign-in providers this deploy offers (Google, GitHub, LinkedIn), in button order. */
  readonly oauthProviders?: readonly OAuthProviderName[];
  /** Cloudflare Turnstile site key when sign-up needs a CAPTCHA token; null or absent: none. */
  readonly captchaSiteKey?: string | null;
}

/** GET /api/auth/account: what deleting the account asks for. */
export interface AccountInfo {
  readonly email: string;
  readonly hasPassword: boolean;
  /** Google, GitHub or LinkedIn is linked: the email confirms too. */
  readonly hasProvider: boolean;
}

export type OAuthProviderName = 'google' | 'github' | 'linkedin';

type TokenResponse = { accessToken: string };

function isUnexpired(token: string | null): token is string {
  const exp = token ? claimsOf(token)?.exp : undefined;
  return typeof exp === 'number' && exp * 1000 > Date.now();
}

function restoreDemo(): string | null {
  const token = sessionStorage.getItem(DEMO_TOKEN_KEY);
  if (isUnexpired(token)) return token;
  sessionStorage.removeItem(DEMO_TOKEN_KEY);
  return null;
}

/**
 * Holds the API access token (a short-lived JWT, 15 min) in memory only, so a script injected
 * into the page has no stored token to read. What keeps a device signed in is the refresh token
 * in an httpOnly cookie: on start (a reload, or the installed app reopened on an iPhone, which
 * clears sessionStorage) and whenever the API answers 401, POST /api/auth/refresh trades it for
 * a new access token. The demo is the exception: see DEMO_TOKEN_KEY.
 */
@Service()
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly locale = inject(LocaleService);
  private readonly timeZone = inject(TimeZoneService);

  private readonly accessToken = signal<string | null>(restoreDemo());
  /** The refresh in flight: parallel 401s and the app start share one request. */
  private refreshing: Observable<string | null> | null = null;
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
  register(
    email: string,
    password: string,
    captchaToken?: string,
  ): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/register', {
        email,
        password,
        locale: this.mailLocale(),
        ...(captchaToken ? { captchaToken } : {}),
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

  /** Mails a reset link if the email has an account; the answer is the same either way. */
  forgotPassword(email: string, captchaToken?: string): Observable<void> {
    return this.http
      .post<void>('/api/auth/forgot-password', {
        email,
        locale: this.mailLocale(),
        ...(captchaToken ? { captchaToken } : {}),
      })
      .pipe(map(() => undefined));
  }

  /** The token from the reset mail and the new password; signs in. */
  resetPassword(token: string, password: string): Observable<void> {
    return this.signIn(
      this.http.post<TokenResponse>('/api/auth/reset-password', {
        token,
        password,
      }),
    );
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

  /**
   * Run once before the first route: signs this device back in from its session cookie. Never
   * fails: without a session the app simply starts signed out.
   */
  async restoreSession(): Promise<void> {
    if (localStorage.getItem(SESSION_HINT_KEY))
      await firstValueFrom(this.refresh());
  }

  /**
   * A new access token from the session cookie, or null. Only a 401 means the session is over;
   * offline or a server error leaves it for the next try (the app may simply be offline).
   */
  refresh(): Observable<string | null> {
    this.refreshing ??= this.http
      .post<TokenResponse>('/api/auth/refresh', {})
      .pipe(
        map(({ accessToken }) => {
          this.applyToken(accessToken);
          return accessToken;
        }),
        catchError((error: unknown) => {
          const status =
            error instanceof ApiError || error instanceof HttpErrorResponse
              ? error.status
              : undefined;
          if (status === 401) localStorage.removeItem(SESSION_HINT_KEY);
          return of(null);
        }),
        finalize(() => (this.refreshing = null)),
        shareReplay(1),
      );
    return this.refreshing;
  }

  /** The account page: which proof deleting the account asks for. */
  account(): Observable<AccountInfo> {
    return this.http.get<AccountInfo>('/api/auth/account');
  }

  /**
   * Erases the account and all its data on the server (it also clears the session cookie), then
   * forgets the token here and opens the sign-in page saying so.
   */
  deleteAccount(confirm: {
    password?: string;
    email?: string;
  }): Observable<void> {
    return this.http.delete<void>('/api/auth/me', { body: confirm }).pipe(
      tap(() => {
        localStorage.removeItem(SESSION_HINT_KEY);
        this.clear();
        void this.router.navigate(['/login'], {
          queryParams: { deleted: true },
        });
      }),
    );
  }

  logout(): void {
    // Ends this device's session on the server and clears the cookie; nothing to wait for.
    this.http
      .post<void>('/api/auth/logout', {})
      .subscribe({ error: () => undefined });
    localStorage.removeItem(SESSION_HINT_KEY);
    this.clear();
    void this.router.navigate(['/login']);
  }

  /** The session is over (the refresh was refused too): sign in again, then come back here. */
  sessionExpired(): void {
    if (!this.accessToken()) return; // several parallel 401s: redirect once
    this.clear();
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
    this.accessToken.set(accessToken);
    if (claimsOf(accessToken)?.demo === true) {
      sessionStorage.setItem(DEMO_TOKEN_KEY, accessToken);
      localStorage.removeItem(SESSION_HINT_KEY);
    } else {
      sessionStorage.removeItem(DEMO_TOKEN_KEY);
      localStorage.setItem(SESSION_HINT_KEY, '1');
    }
    const claims = claimsOf(accessToken);
    const locale = claims?.locale;
    this.locale.followAccount(isLocale(locale) ? locale : null);
    this.timeZone.followAccount(claims?.tz, claims?.demo !== true);
  }

  private clear(): void {
    sessionStorage.removeItem(DEMO_TOKEN_KEY);
    this.accessToken.set(null);
  }
}
