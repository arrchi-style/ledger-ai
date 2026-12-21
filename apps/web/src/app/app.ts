import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';
import { MainNav } from './core/layout/main-nav/main-nav';
import { NavDrawer } from './core/layout/nav-drawer/nav-drawer';
import { AppUpdateService } from './core/pwa/app-update.service';
import { Swipe } from './shared/swipe';

/**
 * From this width the header holds the whole navigation; below it the navigation moves into the
 * drawer. The same value is the media query in app.scss.
 */
const DESKTOP_MEDIA = '(min-width: 900px)';

@Component({
  selector: 'la-root',
  imports: [RouterOutlet, RouterLink, MainNav, NavDrawer, Swipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly update = inject(AppUpdateService);

  protected readonly desktopMedia = DESKTOP_MEDIA;
  /** The mobile navigation drawer; it writes false back however it is closed. */
  protected readonly menuOpen = signal(false);

  protected openMenu(): void {
    this.menuOpen.set(true);
  }

  /** Only where the menu button is: on a wide screen the navigation is already in the header. */
  protected swipeOpenMenu(): void {
    if (!globalThis.matchMedia?.(DESKTOP_MEDIA).matches) this.openMenu();
  }
}
