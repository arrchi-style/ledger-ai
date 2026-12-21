import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

/**
 * New versions of the installed app (PWA).
 *
 * The service worker serves the app shell from its cache and downloads a new build in the
 * background. When that build is ready this offers a reload instead of swapping the code under
 * an open page. An app on the home screen stays open for days, so it also checks again every
 * time it comes back to the foreground.
 *
 * Without a service worker (dev server, tests, an old browser) it stays idle.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private readonly updates = inject(SwUpdate);
  private readonly document = inject(DOCUMENT);

  private readonly ready = signal(false);
  /** A newer version is downloaded and starts on the next load. */
  readonly updateReady = this.ready.asReadonly();

  constructor() {
    if (!this.updates.isEnabled) return;

    this.updates.versionUpdates
      .pipe(
        filter((event) => event.type === 'VERSION_READY'),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.ready.set(true));

    // The cached files no longer match the server (e.g. the browser evicted some): only a full
    // load from the network repairs that.
    this.updates.unrecoverable
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.reload());

    this.document.addEventListener('visibilitychange', () => {
      if (this.document.visibilityState === 'visible') {
        this.updates.checkForUpdate().catch(() => undefined); // offline: try next time
      }
    });
  }

  reload(): void {
    this.document.location.reload();
  }
}
