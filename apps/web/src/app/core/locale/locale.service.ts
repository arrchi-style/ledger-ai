import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { Locale } from '@ledger-ai/shared/models';
import { catchError, filter, of, take } from 'rxjs';
import { currentLocale, pathIn, rememberLocale } from './locale';

/** Moves between the language bundles and remembers the choice on this device and the account. */
@Injectable({ providedIn: 'root' })
export class LocaleService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly location = inject(DOCUMENT).location;

  /** Null when the app runs without localization: there is no other bundle to go to. */
  readonly current = currentLocale();

  /** The current page in the other language's bundle, for the switch's href. */
  hrefIn(locale: Locale): string {
    return pathIn(locale, this.location.pathname + this.location.search);
  }

  /**
   * Opens the current page in `locale`. Saved for the account too (not for the demo, which is
   * read-only), so a sign-in on another device opens in it; a failed save does not block the move.
   */
  switchTo(locale: Locale, saveForAccount: boolean): void {
    rememberLocale(locale);
    const go = () => this.location.assign(this.hrefIn(locale));
    if (!saveForAccount) return go();
    this.http
      .patch('/api/auth/me', { locale })
      .pipe(catchError(() => of(null)))
      .subscribe({ complete: go });
  }

  /**
   * After a sign-in whose account has a language other than this bundle's: remember it and, once
   * the sign-in has navigated to its page, open that page in the account's language.
   */
  followAccount(locale: Locale | null): void {
    if (!locale || !this.current || locale === this.current) return;
    rememberLocale(locale);
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => this.location.assign(pathIn(locale, this.router.url)));
  }
}
