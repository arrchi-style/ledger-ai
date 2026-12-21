import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';
import { AppUpdateService } from './core/pwa/app-update.service';
import { LocaleService } from './core/locale/locale.service';

@Component({
  selector: 'la-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly locale = inject(LocaleService);
  protected readonly update = inject(AppUpdateService);

  /** The language to offer: the one this page is not in. None without localization. */
  protected readonly other = () => {
    const current = this.locale.current;
    if (!current) return null;
    return current === 'uk'
      ? ({ id: 'en', name: 'English' } as const)
      : ({ id: 'uk', name: 'Українська' } as const);
  };

  protected switchTo(locale: 'en' | 'uk'): void {
    this.locale.switchTo(
      locale,
      this.auth.isAuthenticated() && !this.auth.isDemo(),
    );
  }
}
