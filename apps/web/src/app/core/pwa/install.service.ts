import {
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  signal,
  Service,
} from '@angular/core';

/** Chromium's event that lets a page offer the install itself (not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * How this browser can put the app on the home screen, for an "Install app" button:
 * - `prompt`: Chrome, Edge, Android: the browser's own install dialog, opened from the button;
 * - `manual`: iPhone and iPad Safari, which has no such dialog: Share → Add to Home Screen;
 * - null: nothing to offer (installed and opened from the home screen, installed already, or a
 *   browser that cannot install, like Firefox on a desktop).
 */
export type InstallWay = 'prompt' | 'manual';

@Service()
export class InstallService {
  private readonly window = inject(DOCUMENT).defaultView;

  /** The browser's install dialog, kept until the button asks for it; it opens once. */
  private readonly deferred = signal<BeforeInstallPromptEvent | null>(null);
  private readonly installed = signal(this.runsInstalled());

  readonly way = computed<InstallWay | null>(() => {
    if (this.installed()) return null;
    if (this.deferred()) return 'prompt';
    return this.isIosSafari() ? 'manual' : null;
  });

  constructor() {
    const win = this.window;
    if (!win) return;
    const offered = (e: Event) => {
      e.preventDefault(); // no mini-infobar: the button offers it
      this.deferred.set(e as BeforeInstallPromptEvent);
    };
    const done = () => {
      this.installed.set(true);
      this.deferred.set(null);
    };
    win.addEventListener('beforeinstallprompt', offered);
    win.addEventListener('appinstalled', done);
    inject(DestroyRef).onDestroy(() => {
      win.removeEventListener('beforeinstallprompt', offered);
      win.removeEventListener('appinstalled', done);
    });
  }

  /** Opens the browser's install dialog. Declined, the button goes until the browser offers again. */
  async install(): Promise<void> {
    const event = this.deferred();
    if (!event) return;
    this.deferred.set(null);
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') this.installed.set(true);
  }

  /** Opened from the home screen: already the installed app. */
  private runsInstalled(): boolean {
    const win = this.window;
    if (!win) return false;
    const nav = win.navigator as Navigator & { standalone?: boolean };
    return (
      nav.standalone === true ||
      win.matchMedia?.('(display-mode: standalone)').matches === true
    );
  }

  /** Only iOS Safari has navigator.standalone (false in a tab, true from the home screen). */
  private isIosSafari(): boolean {
    const nav = this.window?.navigator as
      (Navigator & { standalone?: boolean }) | undefined;
    return nav?.standalone === false;
  }
}
