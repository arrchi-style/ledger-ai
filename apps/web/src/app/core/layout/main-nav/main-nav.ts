import { Component, ElementRef, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import type { Locale } from '@ledger-ai/shared/models';
import { AuthService } from '../../auth/auth.service';
import { LocaleService } from '../../locale/locale.service';
import { InstallHelp } from '../../pwa/install-help/install-help';
import { InstallService } from '../../pwa/install.service';
import type { FocusTarget } from '../nav-drawer/nav-drawer';

/** The language to offer: the one this page is not in. None without localization. */
function otherLocale(current: Locale | null) {
  if (!current) return null;
  return current === 'uk'
    ? ({ id: 'en', name: 'English' } as const)
    : ({ id: 'uk', name: 'Українська' } as const);
}

/**
 * The app's navigation: sections, who is signed in, sign out, the language switch and, where the
 * browser can, "Install app". One
 * component for both places it is shown: a row in the header (`bar`) and a column in the mobile
 * drawer (`drawer`), so the two never drift apart. The demo account sees no Import or Rules.
 */
@Component({
  selector: 'la-main-nav',
  templateUrl: './main-nav.html',
  styleUrl: './main-nav.scss',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, InstallHelp],
  host: { '[class.drawer]': "layout() === 'drawer'" },
})
export class MainNav implements FocusTarget {
  readonly layout = input<'bar' | 'drawer'>('bar');

  protected readonly auth = inject(AuthService);
  protected readonly locale = inject(LocaleService);
  protected readonly installer = inject(InstallService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly other = otherLocale(this.locale.current);

  protected switchTo(locale: Locale): void {
    this.locale.switchTo(
      locale,
      this.auth.isAuthenticated() && !this.auth.isDemo(),
    );
  }

  /** Focuses the current section's link, else the first control: where a keyboard user was. */
  focus(): void {
    const host = this.host.nativeElement;
    const target =
      host.querySelector<HTMLElement>('a.active') ??
      host.querySelector<HTMLElement>('a, button');
    target?.focus();
  }
}
