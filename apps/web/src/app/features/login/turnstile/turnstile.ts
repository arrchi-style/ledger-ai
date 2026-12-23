import {
  Component,
  ElementRef,
  inject,
  input,
  LOCALE_ID,
  OnDestroy,
  output,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';
import { TurnstileLoader, type TurnstileApi } from './turnstile-loader';

/**
 * Cloudflare Turnstile: usually no puzzle, it decides in the background and gives a token the API
 * checks with Cloudflare. A token is single-use, so the form calls reset() after each attempt.
 */
@Component({
  selector: 'la-turnstile',
  template: `
    <div #box class="box"></div>
    @if (failed()) {
      <p class="error" role="alert" i18n>
        Could not load the robot check. Turn off a blocker for this site or
        reload the page.
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .box:empty {
      display: none;
    }
  `,
})
export class Turnstile implements OnDestroy {
  private readonly loader = inject(TurnstileLoader);
  private readonly locale = inject(LOCALE_ID);
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');

  readonly siteKey = input.required<string>();
  /** A fresh token, or null once it expired or the check failed. */
  readonly token = output<string | null>();

  protected readonly failed = signal(false);
  private api?: TurnstileApi;
  private widgetId?: string;
  private destroyed = false;

  constructor() {
    afterNextRender(() => void this.start());
  }

  private async start(): Promise<void> {
    try {
      this.api = await this.loader.load();
    } catch {
      this.failed.set(true);
      return;
    }
    if (this.destroyed) return;
    this.widgetId = this.api.render(this.box().nativeElement, {
      sitekey: this.siteKey(),
      callback: (token) => this.token.emit(token),
      'expired-callback': () => this.token.emit(null),
      'error-callback': () => this.token.emit(null),
      // The app's language, not the browser's: the Ukrainian app gets a Ukrainian widget.
      language: this.locale.startsWith('uk') ? 'uk' : 'en',
      theme: 'auto',
    });
  }

  /** A new check after the token was used: the API accepts each token once. */
  reset(): void {
    this.token.emit(null);
    if (this.api && this.widgetId !== undefined) this.api.reset(this.widgetId);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.api && this.widgetId !== undefined) this.api.remove(this.widgetId);
  }
}
