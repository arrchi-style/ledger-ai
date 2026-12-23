import { HttpClient } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { DEFAULT_TIME_ZONE, isTimeZone } from '@ledger-ai/shared/models';
import { catchError, map, Observable, of, tap } from 'rxjs';

/** This device's IANA zone ('Asia/Makassar'), or UTC if the browser does not say a known one. */
export function browserTimeZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
}

/**
 * Where the user's months begin. The account's zone once it has one; before that (and for the
 * demo, which cannot save anything) this device's. The feed, the summary and the period picker
 * send it with every request, so the server cuts months at midnight there.
 */
@Service()
export class TimeZoneService {
  private readonly http = inject(HttpClient);
  private readonly zone = signal(browserTimeZone());
  /** The browser's zone was sent to an account that had none: once per page load is enough. */
  private savedBrowserZone = false;

  readonly current = this.zone.asReadonly();

  /**
   * After each new access token. An account without a zone gets this device's, saved in the
   * background (a failure only means the next sign-in tries again).
   */
  followAccount(accountZone: unknown, canSave: boolean): void {
    if (isTimeZone(accountZone)) {
      this.zone.set(accountZone);
      return;
    }
    this.zone.set(browserTimeZone());
    if (!canSave || this.savedBrowserZone) return;
    this.savedBrowserZone = true;
    this.save(browserTimeZone())
      .pipe(catchError(() => of(undefined)))
      .subscribe();
  }

  /** Saves a zone picked on the account page; the app uses it as soon as the server agrees. */
  save(zone: string): Observable<void> {
    return this.http.patch('/api/auth/me', { timeZone: zone }).pipe(
      tap(() => this.zone.set(zone)),
      map(() => undefined),
    );
  }
}
