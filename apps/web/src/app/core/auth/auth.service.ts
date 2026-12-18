import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { map, Observable, tap } from 'rxjs';

const STORAGE_KEY = 'la.accessToken';

/** `exp` from a JWT payload, in ms. Reading only: the signature is the server's job. */
export function tokenExpiresAt(token: string): number | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload)) as { exp?: unknown };
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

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

  private readonly accessToken = signal<string | null>(this.restore());
  readonly token = this.accessToken.asReadonly();
  readonly isAuthenticated = computed(() => this.accessToken() !== null);

  login(email: string, password: string): Observable<void> {
    return this.http
      .post<{ accessToken: string }>('/api/auth/login', { email, password })
      .pipe(
        tap(({ accessToken }) => this.store(accessToken)),
        map(() => undefined),
      );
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
